
from pathlib import Path
from dataclasses import dataclass

import cv2
import numpy as np
import openvino as ov
import supervision as sv


@dataclass(frozen=True)
class DetectorConfig:
    model_name: str = "yolo26n_640"
    height: int = 384
    width: int = 640
    confidence: float = 0.25
    iou_threshold: float = 0.7
    threads: int = 2
    device: str = "CPU"

    def __post_init__(self):
        if self.height <= 0 or self.width <= 0:
            raise ValueError("Invalid input dimensions.")

        if self.height % 32 or self.width % 32:
            raise ValueError("Dimensions must be divisible by 32.")

        if not 0 < self.confidence <= 1:
            raise ValueError("Invalid confidence threshold.")

        if not 0 < self.iou_threshold <= 1:
            raise ValueError("Invalid IoU threshold.")


@dataclass(frozen=True)
class LetterboxInfo:
    scale: float
    pad_x: int
    pad_y: int
    original_width: int
    original_height: int


def letterbox(
    frame: np.ndarray,
    height: int,
    width: int
) -> tuple[np.ndarray, LetterboxInfo]:

    original_height, original_width = frame.shape[:2]

    scale = min(
        width / original_width,
        height / original_height
    )

    resized_width = round(original_width * scale)
    resized_height = round(original_height * scale)

    resized = cv2.resize(
        frame,
        (resized_width, resized_height),
        interpolation=cv2.INTER_LINEAR
    )

    pad_width = width - resized_width
    pad_height = height - resized_height

    left = pad_width // 2
    right = pad_width - left
    top = pad_height // 2
    bottom = pad_height - top

    padded = cv2.copyMakeBorder(
        resized,
        top,
        bottom,
        left,
        right,
        cv2.BORDER_CONSTANT,
        value=(114, 114, 114)
    )

    info = LetterboxInfo(
        scale=scale,
        pad_x=left,
        pad_y=top,
        original_width=original_width,
        original_height=original_height
    )

    return padded, info


def preprocess(
    frame: np.ndarray,
    height: int,
    width: int
) -> tuple[np.ndarray, LetterboxInfo]:

    padded, info = letterbox(
        frame,
        height,
        width
    )

    rgb = cv2.cvtColor(
        padded,
        cv2.COLOR_BGR2RGB
    )

    tensor = rgb.astype(np.float32) / 255.0

    tensor = tensor.transpose(2, 0, 1)

    tensor = np.expand_dims(tensor, axis=0)

    return np.ascontiguousarray(tensor), info


def decode_predictions(
    output: np.ndarray,
    info: LetterboxInfo,
    confidence: float,
    iou_threshold: float
) -> sv.Detections:

    if (
        output.ndim != 3
        or output.shape[0] != 1
        or output.shape[1] != 84
    ):
        raise ValueError(
            f"Unexpected model output: {output.shape}"
        )

    predictions = output[0].T

    class_scores = predictions[:, 4:]

    class_ids = np.argmax(
        class_scores,
        axis=1
    )

    scores = np.max(
        class_scores,
        axis=1
    )

    mask = (
        (class_ids == 0)
        & (scores >= confidence)
        & np.isfinite(predictions).all(axis=1)
    )

    predictions = predictions[mask]
    scores = scores[mask]

    if len(predictions) == 0:
        return sv.Detections.empty()

    boxes = predictions[:, :4].copy()

    # Convert center-x, center-y, width, height
    # into top-left x, top-left y, width, height.
    boxes[:, 0] -= boxes[:, 2] / 2
    boxes[:, 1] -= boxes[:, 3] / 2

    valid = (
        (boxes[:, 2] > 0)
        & (boxes[:, 3] > 0)
    )

    boxes = boxes[valid]
    scores = scores[valid]

    if len(boxes) == 0:
        return sv.Detections.empty()

    indices = cv2.dnn.NMSBoxes(
        boxes.tolist(),
        scores.tolist(),
        confidence,
        iou_threshold
    )

    if len(indices) == 0:
        return sv.Detections.empty()

    indices = np.asarray(indices).reshape(-1)

    boxes = boxes[indices]
    scores = scores[indices]

    # Convert xywh into xyxy.
    boxes[:, 2] += boxes[:, 0]
    boxes[:, 3] += boxes[:, 1]

    # Remove letterbox padding.
    boxes[:, [0, 2]] -= info.pad_x
    boxes[:, [1, 3]] -= info.pad_y

    # Restore original frame coordinates.
    boxes /= info.scale

    boxes[:, [0, 2]] = np.clip(
        boxes[:, [0, 2]],
        0,
        info.original_width
    )

    boxes[:, [1, 3]] = np.clip(
        boxes[:, [1, 3]],
        0,
        info.original_height
    )

    valid = (
        (boxes[:, 2] > boxes[:, 0])
        & (boxes[:, 3] > boxes[:, 1])
    )

    boxes = boxes[valid]
    scores = scores[valid]

    return sv.Detections(
        xyxy=boxes.astype(np.float32),
        confidence=scores.astype(np.float32),
        class_id=np.zeros(
            len(boxes),
            dtype=np.int32
        )
    )


class PersonDetector:

    def __init__(
        self,
        config: DetectorConfig | None = None,
        models_dir: Path | None = None
    ):

        self.config = config or DetectorConfig()

        if models_dir is None:
            models_dir = (
                Path(__file__).resolve().parents[3]
                / "models"
            )

        model_dir = (
            Path(models_dir)
            / self.config.model_name
        )

        xml_files = list(model_dir.glob("*.xml"))

        if len(xml_files) != 1:
            raise FileNotFoundError(
                f"Expected one XML model in {model_dir}"
            )

        xml_path = xml_files[0]

        self.core = ov.Core()

        model = self.core.read_model(
            str(xml_path)
        )

        model.reshape([
            1,
            3,
            self.config.height,
            self.config.width
        ])

        options = {
            "PERFORMANCE_HINT": "LATENCY"
        }

        if self.config.device == "CPU":
            options["INFERENCE_NUM_THREADS"] = (
                self.config.threads
            )

        self.compiled = self.core.compile_model(
            model,
            self.config.device,
            options
        )

        self.output_layer = self.compiled.output(0)

    def detect(
        self,
        frame: np.ndarray
    ) -> sv.Detections:

        if (
            frame is None
            or frame.ndim != 3
            or frame.shape[2] != 3
            or frame.size == 0
        ):
            raise ValueError("Invalid input frame.")

        tensor, info = preprocess(
            frame,
            self.config.height,
            self.config.width
        )

        result = self.compiled([tensor])

        output = result[self.output_layer]

        return decode_predictions(
            output,
            info,
            self.config.confidence,
            self.config.iou_threshold
        )

    def warmup(self):
        frame = np.zeros(
            (
                self.config.height,
                self.config.width,
                3
            ),
            dtype=np.uint8
        )

        self.detect(frame)
