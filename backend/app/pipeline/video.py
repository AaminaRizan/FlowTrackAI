
from dataclasses import dataclass
from pathlib import Path
from typing import Iterator
import logging
import math

import av
import numpy as np


from .limits import MAX_FILE_SIZE, MAX_DURATION, MAX_WIDTH, MAX_HEIGHT, MAX_FRAMES


logger = logging.getLogger(__name__)


class VideoValidationError(ValueError):
    pass


@dataclass(frozen=True)
class VideoMetadata:
    width: int
    height: int
    fps: float
    duration: float
    total_frames: int
    codec: str

    def to_dict(self):
        return {
            "width": self.width,
            "height": self.height,
            "fps": self.fps,
            "duration": self.duration,
            "total_frames": self.total_frames,
            "codec": self.codec,
        }


@dataclass
class VideoFrame:
    index: int
    timestamp: float
    image: np.ndarray


class VideoReader:

    def __init__(
        self,
        path: str | Path,
        enforce_limits: bool = True
    ):
        self.path = Path(path)
        self.enforce_limits = enforce_limits
        self.metadata = self._inspect()

    def _inspect(self) -> VideoMetadata:

        if not self.path.is_file():
            raise VideoValidationError(
                "Video file does not exist."
            )

        if self.path.suffix.lower() != ".mp4":
            raise VideoValidationError(
                "Only MP4 videos are supported."
            )

        if self.path.stat().st_size == 0:
            raise VideoValidationError(
                "Video file is empty."
            )

        if (
            self.enforce_limits
            and self.path.stat().st_size > MAX_FILE_SIZE
        ):
            raise VideoValidationError(
                f"Video exceeds the {MAX_FILE_SIZE // (1024 * 1024)} MB limit."
            )

        try:
            with av.open(str(self.path)) as container:

                if "mp4" not in container.format.name.split(","):
                    raise VideoValidationError(
                        "Invalid MP4 container."
                    )

                if not container.streams.video:
                    raise VideoValidationError(
                        "No video stream found."
                    )

                stream = container.streams.video[0]

                width = stream.codec_context.width
                height = stream.codec_context.height

                rate = stream.average_rate

                fps = float(rate) if rate else 30.0

                if not math.isfinite(fps) or fps <= 0:
                    fps = 30.0

                if (
                    stream.duration is not None
                    and stream.time_base is not None
                ):
                    duration = float(
                        stream.duration * stream.time_base
                    )

                elif container.duration is not None:
                    duration = float(
                        container.duration / av.time_base
                    )

                else:
                    duration = 0.0

                if not math.isfinite(duration) or duration < 0:
                    duration = 0.0

                total_frames = int(stream.frames or 0)

                if total_frames <= 0 and duration > 0:
                    total_frames = round(duration * fps)

                codec = stream.codec_context.name
                first_frame = next(container.decode(stream), None)
                if first_frame is None:
                    raise VideoValidationError("Video contains no decodable frames.")
                if getattr(first_frame, "rotation", 0) % 360:
                    raise VideoValidationError(
                        "Video contains rotation metadata. Export an upright MP4 first."
                    )

        except VideoValidationError:
            raise

        except Exception as error:
            logger.warning("Cannot read uploaded video: %s", error)
            raise VideoValidationError(
                "This file could not be read as a video. Check that it is an MP4 and that it is not damaged."
            ) from error

        if width <= 0 or height <= 0:
            raise VideoValidationError(
                "Invalid video dimensions."
            )

        if self.enforce_limits:

            if (
                max(width, height) > MAX_WIDTH
                or min(width, height) > MAX_HEIGHT
            ):
                raise VideoValidationError(
                    f"Maximum supported resolution is {MAX_WIDTH}x{MAX_HEIGHT} ({MAX_HEIGHT}p)."
                )

            if MAX_DURATION > 0 and duration > MAX_DURATION + 0.05:
                raise VideoValidationError(
                    f"Video must be {MAX_DURATION:g} seconds or shorter."
                )

            if total_frames > MAX_FRAMES:
                raise VideoValidationError(
                    "Video contains too many frames."
                )

        return VideoMetadata(
            width=width,
            height=height,
            fps=fps,
            duration=duration,
            total_frames=total_frames,
            codec=codec,
        )

    def frames(
        self,
        max_frames: int | None = None
    ) -> Iterator[VideoFrame]:

        if max_frames is not None and max_frames <= 0:
            raise ValueError(
                "max_frames must be positive."
            )

        first_timestamp = None
        previous_timestamp = None
        decoded = 0

        try:
            with av.open(str(self.path)) as container:

                stream = container.streams.video[0]

                for index, frame in enumerate(
                    container.decode(stream)
                ):

                    if (
                        max_frames is not None
                        and index >= max_frames
                    ):
                        break

                    if (
                        self.enforce_limits
                        and index >= MAX_FRAMES
                    ):
                        raise VideoValidationError(
                            "Frame limit exceeded."
                        )

                    if frame.time is not None:
                        raw_timestamp = float(frame.time)
                    else:
                        raw_timestamp = None

                    if (
                        raw_timestamp is not None
                        and math.isfinite(raw_timestamp)
                    ):
                        if first_timestamp is None:
                            first_timestamp = (
                                raw_timestamp
                                - index / self.metadata.fps
                            )

                        timestamp = (
                            raw_timestamp - first_timestamp
                        )

                    elif previous_timestamp is None:
                        timestamp = 0.0

                    else:
                        timestamp = (
                            previous_timestamp
                            + 1.0 / self.metadata.fps
                        )

                    timestamp = max(0.0, timestamp)

                    if (
                        previous_timestamp is not None
                        and timestamp <= previous_timestamp
                    ):
                        timestamp = (
                            previous_timestamp
                            + 1.0 / self.metadata.fps
                        )

                    if self.enforce_limits:

                        if MAX_DURATION > 0 and timestamp > MAX_DURATION + 0.05:
                            raise VideoValidationError(
                                "Video duration limit exceeded."
                            )

                        if (
                            max(frame.width, frame.height)
                            > MAX_WIDTH
                            or min(frame.width, frame.height)
                            > MAX_HEIGHT
                        ):
                            raise VideoValidationError(
                                "Frame resolution limit exceeded."
                            )

                    previous_timestamp = timestamp

                    image = frame.to_ndarray(
                        format="bgr24"
                    )

                    decoded += 1

                    yield VideoFrame(
                        index=index,
                        timestamp=timestamp,
                        image=image,
                    )

                if decoded == 0:
                    raise VideoValidationError(
                        "Video contains no decodable frames."
                    )

        except VideoValidationError:
            raise

        except Exception as error:
            logger.warning("Video decoding failed: %s", error)
            raise VideoValidationError(
                "The video stopped decoding part-way through. The file may be incomplete or damaged; re-export it and try again."
            ) from error
