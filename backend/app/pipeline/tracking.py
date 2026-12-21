
from dataclasses import dataclass
import math

import numpy as np
import supervision as sv

from trackers import ByteTrackTracker


@dataclass(frozen=True)
class TrackerConfig:
    min_consecutive_frames: int = 2
    activation_threshold: float = 0.35
    high_confidence_threshold: float = 0.35
    lost_buffer: int = 45

    def __post_init__(self):
        if not 0 < self.activation_threshold <= 1 or not 0 < self.high_confidence_threshold <= 1:
            raise ValueError("Invalid tracker confidence thresholds.")
        if self.lost_buffer < 1:
            raise ValueError("Lost buffer must be positive.")
        if self.min_consecutive_frames < 1:
            raise ValueError(
                "Minimum consecutive frames must be positive."
            )


@dataclass(frozen=True)
class TrackedPerson:
    track_id: int
    xyxy: tuple[float, float, float, float]
    confidence: float

    @property
    def anchor(self) -> tuple[float, float]:
        x1, y1, x2, y2 = self.xyxy

        return (
            (x1 + x2) / 2.0,
            y2
        )

    @property
    def center(self) -> tuple[float, float]:
        x1, y1, x2, y2 = self.xyxy

        return (
            (x1 + x2) / 2.0,
            (y1 + y2) / 2.0
        )

    def to_dict(self) -> dict:
        return {
            "track_id": self.track_id,
            "xyxy": list(self.xyxy),
            "confidence": self.confidence,
            "anchor": list(self.anchor),
        }


class PersonTracker:

    def __init__(
        self,
        config: TrackerConfig | None = None
    ):
        self.config = config or TrackerConfig()
        self.reset()

    def reset(self):
        self.tracker = ByteTrackTracker(
            minimum_consecutive_frames=self.config.min_consecutive_frames,
            track_activation_threshold=self.config.activation_threshold,
            high_conf_det_threshold=self.config.high_confidence_threshold,
            lost_track_buffer=self.config.lost_buffer
        )

        self.last_timestamp = None

    def update(
        self,
        detections: sv.Detections,
        timestamp: float
    ) -> list[TrackedPerson]:

        timestamp = float(timestamp)

        if not math.isfinite(timestamp):
            raise ValueError("Invalid timestamp.")

        if timestamp < 0:
            raise ValueError(
                "Timestamp cannot be negative."
            )

        if (
            self.last_timestamp is not None
            and timestamp <= self.last_timestamp
        ):
            raise ValueError(
                "Frame timestamps must increase."
            )

        tracked = self.tracker.update(
            detections,
            timestamp=timestamp
        )

        self.last_timestamp = timestamp

        if (
            len(tracked) == 0
            or tracked.tracker_id is None
        ):
            return []

        people = []

        for i in range(len(tracked)):
            track_id = int(tracked.tracker_id[i])

            # Ignore unconfirmed tracks.
            if track_id < 0:
                continue

            box = tracked.xyxy[i]

            if not np.isfinite(box).all():
                continue

            x1, y1, x2, y2 = map(float, box)

            if x2 <= x1 or y2 <= y1:
                continue

            confidence = (
                float(tracked.confidence[i])
                if tracked.confidence is not None
                else 0.0
            )

            people.append(
                TrackedPerson(
                    track_id=track_id,
                    xyxy=(x1, y1, x2, y2),
                    confidence=confidence,
                )
            )

        return people
