
from dataclasses import dataclass
from pathlib import Path
from typing import Callable
from threading import Event
import time
import base64
import cv2

from .detector import PersonDetector, DetectorConfig
from .tracking import PersonTracker, TrackerConfig
from .counting import CountingLine, BidirectionalCounter, get_policy, DEFAULT_PROFILE, count_frame
from .video import VideoReader
from .annotations import unmatched_detections


class ProcessingCancelled(Exception):
    pass


class ProcessingTimeout(Exception):
    pass


@dataclass(frozen=True)
class ProcessorConfig:
    max_processing_seconds: float = 3600.0
    enforce_video_limits: bool = True
    max_frames: int | None = None
    counter_profile: str = DEFAULT_PROFILE
    anchor_mode: str = "bottom"

    def __post_init__(self):
        get_policy(self.counter_profile)
        if self.anchor_mode not in ("bottom","center"):
            raise ValueError("Unknown anchor mode.")
        if self.max_processing_seconds <= 0:
            raise ValueError(
                "Processing timeout must be positive."
            )

        if self.max_frames is not None:
            if self.max_frames <= 0:
                raise ValueError(
                    "Frame limit must be positive."
                )


class VideoProcessor:

    def __init__(
        self,
        detector: PersonDetector | None = None,
        detector_config: DetectorConfig | None = None,
        tracker_config: TrackerConfig | None = None,
        config: ProcessorConfig | None = None,
        annotator=None,
    ):

        self.config = config or ProcessorConfig()
        self.annotator = annotator

        self.detector = (
            detector
            if detector is not None
            else PersonDetector(detector_config)
        )

        self.tracker_config = (
            tracker_config or TrackerConfig()
        )

    def process(
        self,
        video_path: str | Path,
        line: CountingLine,
        progress_callback: Callable[[dict], None] | None = None,
        cancel_event: Event | None = None,
    ) -> dict:

        started = time.perf_counter()

        reader = VideoReader(
            video_path,
            enforce_limits=self.config.enforce_video_limits,
        )

        metadata = reader.metadata

        # New tracking and counting state for every video.
        tracker = PersonTracker(self.tracker_config)
        counter = BidirectionalCounter(line, policy=get_policy(self.config.counter_profile))

        frame_results = []
        crossing_events = []

        processed_frames = 0
        detection_count = 0

        inference_seconds = 0.0
        tracking_seconds = 0.0
        annotation_seconds = 0.0
        annotation_batch = []
        candidate_count = 0
        focus_added = 0
        focus_matched = 0
        nested_removed = 0

        expected_frames = metadata.total_frames

        if self.config.max_frames is not None:
            expected_frames = (
                min(expected_frames, self.config.max_frames)
                if expected_frames > 0
                else self.config.max_frames
            )

        # 16 genuine stills from frames already decoded for analysis.
        # No second video decoder or additional detector pass is required.
        thumbnail_slots = {}
        if expected_frames > 0:
            for slot in range(16):
                index = min(expected_frames - 1, int((slot + .5) * expected_frames / 16))
                thumbnail_slots.setdefault(index, []).append(slot)

        def check_status():
            if (
                cancel_event is not None
                and cancel_event.is_set()
            ):
                raise ProcessingCancelled(
                    "Video processing was cancelled."
                )

            elapsed = time.perf_counter() - started

            if elapsed > self.config.max_processing_seconds:
                raise ProcessingTimeout(
                    "Video processing exceeded the time limit."
                )

        def notify(data):
            if progress_callback is not None:
                progress_callback(data)

        notify({
            "type": "status",
            "status": "processing",
            "metadata": metadata.to_dict(),
        })

        frames = reader.frames(
            max_frames=self.config.max_frames
        )

        try:
            for frame in frames:

                check_status()

                slots = thumbnail_slots.get(frame.index)
                if slots and progress_callback is not None:
                    ih, iw = frame.image.shape[:2]
                    ratio = min(160 / iw, 90 / ih)
                    small = cv2.resize(frame.image, (max(1,round(iw*ratio)),max(1,round(ih*ratio))))
                    ok, encoded = cv2.imencode(".jpg", small, [cv2.IMWRITE_JPEG_QUALITY, 75])
                    if ok:
                        data = base64.b64encode(encoded.tobytes()).decode("ascii")
                        for slot in slots:
                            notify({"type":"thumbnail","index":slot,"data":data})

                # Stage 1: Detect people.
                inference_start = time.perf_counter()

                detections = self.detector.detect(
                    frame.image
                )

                inference_seconds += (
                    time.perf_counter() - inference_start
                )

                detection_count += len(detections)
                detail = getattr(self.detector,"last_detail",None)
                if detail is not None:
                    focus_added += detail["focus_added"]
                    focus_matched += detail["focus_matched"]
                    nested_removed += detail.get("nested_removed",0)

                check_status()

                # Stage 2: Assign persistent tracking IDs.
                tracking_start = time.perf_counter()

                people = tracker.update(
                    detections,
                    timestamp=frame.timestamp,
                )

                tracking_seconds += (
                    time.perf_counter() - tracking_start
                )

                candidates = unmatched_detections(detections, people)
                candidate_count += len(candidates)
                # Optional overlays are independent; no visual model changes the counter.
                if self.annotator is not None:
                    annotation_start = time.perf_counter()
                    annotations = self.annotator.annotate(frame.image, people)
                    annotation_seconds += time.perf_counter() - annotation_start
                    if annotations:
                        annotation_batch.append({"frame_index": frame.index, "people": annotations})
                    if len(annotation_batch) >= 20:
                        notify({"type": "annotations", "frames": annotation_batch})
                        annotation_batch = []

                # Stages 3-4: use the exact same frame-level function as recount.
                timestamp = round(frame.timestamp, 6)
                counted_people, frame_events = count_frame(
                    counter, [person.to_dict() for person in people],
                    timestamp, self.config.anchor_mode,
                )
                crossing_events.extend(frame_events)
                totals = counter.totals()
                frame_results.append({
                    "frame_index": frame.index,
                    "timestamp": timestamp,
                    "people": counted_people,
                    "candidates": candidates,
                    "detection_summary": {"full":len(detections),"merged":len(detections)} if detail is None else dict(detail),
                    "counts": dict(totals),
                })

                processed_frames += 1

                elapsed = time.perf_counter() - started

                progress = (
                    min(
                        99.0,
                        processed_frames / expected_frames * 100
                    )
                    if expected_frames > 0
                    else None
                )

                if (
                    processed_frames == 1
                    or processed_frames % 5 == 0
                ):
                    notify({
                        "type": "progress",
                        "processed_frames": processed_frames,
                        "total_frames": expected_frames,
                        "progress": progress,
                        "elapsed_seconds": round(elapsed, 2),
                        "counts": totals,
                    })

                check_status()

        finally:
            frames.close()

        elapsed = time.perf_counter() - started

        result = {
            "status": "completed",
            "metadata": metadata.to_dict(),
            "counting_line": {
                "start": list(line.start),
                "end": list(line.end),
                "band": line.band,
                "entry_side": line.entry_side,
            },
            "counter_profile": self.config.counter_profile,
            "anchor_mode": self.config.anchor_mode,
            "counts": counter.totals(),
            "occlusion_resets": counter.occlusion_resets,
            "events": crossing_events,
            "frames": frame_results,
            "statistics": {
                "processed_frames": processed_frames,
                "total_detections": detection_count,
                "unconfirmed_detections": candidate_count,
                "focus_added": focus_added,
                "focus_matched": focus_matched,
                "nested_removed": nested_removed,
                "annotation_seconds": round(annotation_seconds,3),
                "processing_seconds": round(elapsed, 3),
                "inference_seconds": round(
                    inference_seconds, 3
                ),
                "tracking_seconds": round(
                    tracking_seconds, 3
                ),
                "processing_fps": round(
                    processed_frames / elapsed, 2
                ) if elapsed > 0 else 0,
                "average_detections_per_frame": round(
                    detection_count / processed_frames, 2
                ) if processed_frames > 0 else 0,
            },
        }

        notify({
            "type": "progress",
            "progress": 100.0,
            "processed_frames": processed_frames,
            "total_frames": processed_frames,
            "counts": counter.totals(),
            "occlusion_resets": counter.occlusion_resets,
        })

        return result
