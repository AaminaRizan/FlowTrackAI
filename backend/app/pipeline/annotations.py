"""Visual-only instance segmentation and pose overlays.

Model formats: YOLO26n-seg one-to-many [1,116,N] plus mask prototypes,
YOLO26n-pose one-to-many [1,56,N]. Neither model supplies counting anchors.
"""
from pathlib import Path
import numpy as np
import cv2
import openvino as ov

from .detector import preprocess

MODELS_DIR = Path(__file__).resolve().parents[3] / "models"
OPTIONAL_FOLDERS = {
    "mask": "yolo26n-seg_384x640_openvino",
    "pose": "yolo26n-pose_static_openvino",
}


def installed_model(kind: str, root=MODELS_DIR):
    files = sorted((Path(root) / OPTIONAL_FOLDERS[kind]).glob("*.xml"))
    return files[0] if len(files) == 1 and files[0].with_suffix(".bin").is_file() else None


def match_boxes(a, b, minimum=0.5):
    """Greedy one-to-one IoU association; do not assign two people one outline."""
    a = np.asarray(a, dtype=np.float32).reshape(-1, 4)
    b = np.asarray(b, dtype=np.float32).reshape(-1, 4)
    if not len(a) or not len(b):
        return {}
    lo = np.maximum(a[:, None, :2], b[None, :, :2])
    hi = np.minimum(a[:, None, 2:], b[None, :, 2:])
    inter = np.prod(np.maximum(hi - lo, 0), axis=2)
    area = lambda z: np.prod(np.maximum(z[:, 2:] - z[:, :2], 0), axis=1)
    iou = inter / np.maximum(area(a)[:, None] + area(b)[None, :] - inter, 1e-9)
    pairs = sorted(zip(*np.where(iou >= minimum)), key=lambda ij: float(iou[ij]), reverse=True)
    result, used = {}, set()
    for i, j in pairs:
        if i not in result and j not in used:
            result[int(i)] = int(j)
            used.add(j)
    return result


def unmatched_detections(detections, people):
    matched = match_boxes(detections.xyxy, [p.xyxy for p in people], 0.5)
    return [
        {"xyxy": [round(float(x), 1) for x in box], "confidence": round(float(detections.confidence[i]), 3)}
        for i, box in enumerate(detections.xyxy) if i not in matched
    ]


def decode_head(output, info, kind, confidence=.2):
    channels = 116 if kind == "mask" else 56
    p = np.asarray(output)
    if p.ndim != 3 or p.shape[0] != 1 or p.shape[1] != channels:
        raise ValueError(f"Unexpected {kind} output {p.shape}; export with end2end=False.")
    p = p[0].T
    scores = p[:, 4]
    good = np.isfinite(p).all(axis=1) & (scores >= confidence) & (p[:, 2] > 0) & (p[:, 3] > 0)
    if kind == "mask":
        good &= np.argmax(p[:, 4:84], axis=1) == 0
    idx = np.flatnonzero(good)
    if not len(idx):
        return np.empty((0,4)), np.empty((0,4)), p[:0]
    rows = p[idx]
    xywh = rows[:, :4].copy()
    xywh[:, :2] -= xywh[:, 2:] / 2
    keep = np.asarray(cv2.dnn.NMSBoxes(xywh.tolist(), scores[idx].tolist(), confidence, .7), dtype=int).reshape(-1)
    rows = rows[keep]
    box = xywh[keep]
    box[:, 2:] += box[:, :2]
    orig = (box - [info.pad_x, info.pad_y, info.pad_x, info.pad_y]) / info.scale
    orig[:, [0, 2]] = np.clip(orig[:, [0, 2]], 0, info.original_width)
    orig[:, [1, 3]] = np.clip(orig[:, [1, 3]], 0, info.original_height)
    return orig, box, rows


def mask_polygon(row, proto, box, info):
    c, ph, pw = proto.shape
    if c != 32:
        raise ValueError("Unexpected segmentation prototype shape.")
    sx, sy = pw / 640, ph / 384
    x1,y1,x2,y2 = box
    a,b = max(0,int(np.floor(x1*sx))),max(0,int(np.floor(y1*sy)))
    d,e = min(pw,int(np.ceil(x2*sx))),min(ph,int(np.ceil(y2*sy)))
    if d <= a or e <= b:
        return []
    # Logit > 0 corresponds to sigmoid > .5. Upscale before contour tracing.
    logits = (row[84:116] @ proto[:, b:e, a:d].reshape(c,-1)).reshape(e-b,d-a)
    up = 4
    mask = (cv2.resize(logits, ((d-a)*up,(e-b)*up), interpolation=cv2.INTER_LINEAR) > 0).astype(np.uint8)
    contours,_ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return []
    pts = cv2.approxPolyDP(max(contours,key=cv2.contourArea), 2.4, True).reshape(-1,2).astype(np.float32)/up
    if len(pts) < 3:
        return []
    pts[:,0] = np.clip(((pts[:,0]+a)/sx-info.pad_x)/info.scale,0,info.original_width)
    pts[:,1] = np.clip(((pts[:,1]+b)/sy-info.pad_y)/info.scale,0,info.original_height)
    return np.rint(pts).astype(int).ravel().tolist()


def pose_points(row, info):
    kp = row[5:56].reshape(17,3).copy()
    kp[:,0] = (kp[:,0]-info.pad_x)/info.scale
    kp[:,1] = (kp[:,1]-info.pad_y)/info.scale
    return [[round(float(x),1),round(float(y),1),round(float(c),3)]
            if c >= .5 and 0 <= x <= info.original_width and 0 <= y <= info.original_height else None
            for x,y,c in kp]


class VisualAnnotator:
    def __init__(self, kinds):
        self.kinds = kinds
        self.compiled = {}
        core = ov.Core()
        for kind in kinds:
            path = installed_model(kind)
            if path is None:
                raise ValueError(f"Optional {kind} model is not installed. Use tools/export_visual_models.py in Colab.")
            self.compiled[kind] = core.compile_model(str(path), "CPU", {"INFERENCE_NUM_THREADS":2,"PERFORMANCE_HINT":"LATENCY"})

    def annotate(self, image, people):
        if not people or not self.compiled:
            return []
        tensor,info = preprocess(image,384,640)
        result = {}
        for kind, model in self.compiled.items():
            outputs = [np.asarray(x) for x in model(tensor).values()]
            head = next(x for x in outputs if x.ndim == 3)
            boxes,raw,rows = decode_head(head,info,kind)
            matches = match_boxes([p.xyxy for p in people],boxes)
            proto = next((x[0] for x in outputs if x.ndim == 4),None)
            for i,j in matches.items():
                person = people[i]
                value = mask_polygon(rows[j],proto,raw[j],info) if kind == "mask" and proto is not None else pose_points(rows[j],info) if kind == "pose" else []
                if value and (kind != "pose" or any(point is not None for point in value)):
                    result.setdefault(person.track_id,{"track_id":person.track_id})[kind] = value
        return list(result.values())
