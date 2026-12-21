
from backend.app.pipeline.counting import (
    CountingLine,
    BidirectionalCounter, get_policy, count_frame,
)


def recount_video(
    frames: list,
    width: int,
    height: int,
    x1: float,
    y1: float,
    x2: float,
    y2: float,
    band: float = 10.0,
    entry_side: int = 1,
    counter_profile: str = "baseline",
    anchor_mode: str = "bottom",
) -> dict:

    if width <= 0 or height <= 0:
        raise ValueError("Invalid video dimensions.")

    if not all(
        0 <= value <= 1
        for value in (x1, y1, x2, y2)
    ):
        raise ValueError(
            "Line coordinates must be between 0 and 1."
        )

    line = CountingLine(
        start=(x1 * width, y1 * height),
        end=(x2 * width, y2 * height),
        band=band,
        entry_side=entry_side,
    )

    counter = BidirectionalCounter(line, policy=get_policy(counter_profile))
    if anchor_mode not in ("bottom","center"):
        raise ValueError("Unknown anchor mode.")

    events = []
    updated_frames = []

    previous_timestamp = -1.0

    for frame in frames:

        timestamp = float(frame["timestamp"])

        if timestamp < previous_timestamp:
            raise ValueError(
                "Frames must be in chronological order."
            )

        previous_timestamp = timestamp

        counted_people, frame_events = count_frame(
            counter, frame["people"], timestamp, anchor_mode,
        )
        events.extend(frame_events)
        updated_frames.append({
            **frame,
            "people": counted_people,
            "counts": dict(counter.totals()),
        })

    return {
        "status": "completed",
        "counting_line": {
            "start": list(line.start),
            "end": list(line.end),
            "band": line.band,
            "entry_side": line.entry_side,
        },
        "counter_profile": counter_profile,
        "anchor_mode": anchor_mode,
        "counts": counter.totals(),
        "occlusion_resets": counter.occlusion_resets,
        "events": events,
        "frames": updated_frames,
    }
