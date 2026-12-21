from dataclasses import dataclass, field
from math import hypot, isfinite
from statistics import median

Point = tuple[float, float]


def _half_plane(distance: float) -> int:
    # A point exactly on the line counts as the +1 half-plane, so every
    # sign change is a single, unambiguous crossing.
    return 1 if distance >= 0 else -1


@dataclass(frozen=True)
class CountingLine:
    start: Point
    end: Point
    band: float = 10.0
    entry_side: int = 1

    def __post_init__(self):
        if not all(isfinite(v) for v in (*self.start, *self.end)):
            raise ValueError("Line coordinates must be finite.")

        if self.start == self.end:
            raise ValueError("Counting line must have a length.")

        if not isfinite(self.band) or self.band <= 0:
            raise ValueError("Band must be positive and finite.")

        if self.entry_side not in (-1, 1):
            raise ValueError("Entry side must be -1 or 1.")

    def signed_distance(self, point: Point) -> float:
        ax, ay = self.start
        bx, by = self.end
        px, py = point

        dx = bx - ax
        dy = by - ay

        return (
            dx * (py - ay) - dy * (px - ax)
        ) / hypot(dx, dy)

    def side(self, point: Point) -> int:
        distance = self.signed_distance(point)

        if distance > self.band:
            return 1

        if distance < -self.band:
            return -1

        return 0

    def crossing_direction(self, previous: Point, current: Point) -> int:
        """+1 if the step passes through the segment towards the +1 side,
        -1 if towards the -1 side, 0 if it does not pass through the segment."""
        d1 = self.signed_distance(previous)
        d2 = self.signed_distance(current)

        s1 = _half_plane(d1)
        s2 = _half_plane(d2)

        if s1 == s2:
            return 0

        ratio = d1 / (d1 - d2)

        x = previous[0] + ratio * (current[0] - previous[0])
        y = previous[1] + ratio * (current[1] - previous[1])

        ax, ay = self.start
        bx, by = self.end

        dx = bx - ax
        dy = by - ay

        projection = (
            (x - ax) * dx + (y - ay) * dy
        ) / (dx * dx + dy * dy)

        if 0 <= projection <= 1:
            return s2

        return 0

    def intersects(self, previous: Point, current: Point) -> bool:
        return self.crossing_direction(previous, current) != 0


@dataclass(frozen=True)
class CountingPolicy:
    """How much evidence is needed before a side is accepted."""
    observations: int = 1
    confirmation_seconds: float = 0.0
    median_window: int = 1
    confirmation_gap: float = 0.25
    occlusion_guard: bool = False

    def __post_init__(self):
        if self.observations < 1 or self.median_window < 1 or self.median_window % 2 == 0:
            raise ValueError("Observations and an odd median window must be positive.")
        if not isfinite(self.confirmation_seconds) or self.confirmation_seconds < 0:
            raise ValueError("Confirmation time must be non-negative and finite.")
        if not isfinite(self.confirmation_gap) or self.confirmation_gap <= 0:
            raise ValueError("Confirmation gap must be positive and finite.")


# Baseline is retained for controlled comparisons, not as the app default.
POLICIES = {
    "baseline": CountingPolicy(1, 0.0, 1),
    "balanced": CountingPolicy(3, 0.06, 3),
    "strict": CountingPolicy(4, 0.12, 5),
    "occlusion": CountingPolicy(3, 0.06, 3, occlusion_guard=True),
}
DEFAULT_PROFILE = "occlusion"

def get_policy(profile: str) -> CountingPolicy:
    try:
        return POLICIES[profile]
    except KeyError as exc:
        raise ValueError("Unknown crossing confirmation profile.") from exc

def anchor_for_box(xyxy, bottom_anchor, mode="bottom") -> Point:
    if mode == "bottom":
        return float(bottom_anchor[0]), float(bottom_anchor[1])
    if mode == "center":
        x1, y1, x2, y2 = xyxy
        return (float(x1)+float(x2))/2, (float(y1)+float(y2))/2
    raise ValueError("Unknown anchor mode.")


@dataclass
class TrackState:
    stable_side: int = 0
    last_point: Point | None = None
    last_seen: float = 0.0
    # Signed number of passes through the segment since the last stable side.
    net_crossings: int = 0
    samples: list[Point] = field(default_factory=list)
    pending_side: int = 0
    pending_count: int = 0
    pending_since: float = 0.0
    last_box: tuple[float, float, float, float] | None = None
    last_raw_anchor: Point | None = None

    def clear_pending(self):
        self.pending_side = 0
        self.pending_count = 0
        self.pending_since = 0.0


@dataclass(frozen=True)
class CrossingEvent:
    track_id: int
    direction: str
    timestamp: float


class BidirectionalCounter:
    def __init__(
        self,
        line: CountingLine,
        max_gap: float = 1.0,
        policy: CountingPolicy | None = None,
    ):
        if not isfinite(max_gap) or max_gap <= 0:
            raise ValueError("max_gap must be positive and finite.")

        self.line = line
        self.max_gap = max_gap
        self.policy = policy or POLICIES["baseline"]
        self.reset()

    def reset(self):
        self.in_count = 0
        self.out_count = 0
        self.ignored_updates = 0
        self.occlusion_resets = 0
        self.states: dict[int, TrackState] = {}
        self.events: list[CrossingEvent] = []

    def update_box(
        self, track_id: int, box, point: Point, timestamp: float
    ) -> CrossingEvent | None:
        """Reject a line passage caused predominantly by an abrupt box-height change.

        A person's detected feet can jump when obscured by another person, even
        when the top of the box barely moves. Compare the normal displacement
        of the raw counting anchor to that of the upper-centre. If the excess
        displacement is large, re-establish the side instead of inventing a
        crossing. This guard is symmetric, independent of the IN direction,
        and only runs near the finite counting line. No pose is fabricated.
        """
        if not self.policy.occlusion_guard or track_id < 0:
            return self.update(track_id, point, timestamp)

        xyxy = tuple(float(v) for v in box)
        x1, y1, x2, y2 = xyxy
        if not all(isfinite(v) for v in xyxy) or x2 <= x1 or y2 <= y1:
            raise ValueError("Counting box must be finite and non-empty.")
        if not all(isfinite(v) for v in (*point, timestamp)):
            raise ValueError("Point and timestamp must be finite.")

        state = self.states.get(track_id)
        if state is not None and timestamp <= state.last_seen:
            return self.update(track_id, point, timestamp)
        # Restrict the test to rapid changes; don't infer what happened
        # during a long occlusion or sparse frame sampling.
        if (state is not None and state.last_box is not None and
                state.last_raw_anchor is not None and
                0 < timestamp - state.last_seen <= 0.10 + 1e-9 and
                self.line.crossing_direction(state.last_raw_anchor, point)):
            px1, py1, px2, py2 = state.last_box
            old_upper = ((px1 + px2) / 2, py1)
            new_upper = ((x1 + x2) / 2, y1)
            upper_motion = (self.line.signed_distance(new_upper) -
                            self.line.signed_distance(old_upper))
            anchor_motion = (self.line.signed_distance(point) -
                             self.line.signed_distance(state.last_raw_anchor))
            shape_motion = anchor_motion - upper_motion
            height = min(y2 - y1, py2 - py1)
            # Large, sudden scale discontinuity (>20% of body height, at
            # least 12px) must also dominate upper body displacement.
            if (abs(shape_motion) > max(12.0, 0.20 * height) and
                    abs(shape_motion) > 1.5 * abs(upper_motion)):
                self.states.pop(track_id)
                self.occlusion_resets += 1

        event = self.update(track_id, point, timestamp)
        state = self.states[track_id]
        state.last_box = xyxy
        state.last_raw_anchor = point
        return event

    def update(
        self,
        track_id: int,
        point: Point,
        timestamp: float
    ) -> CrossingEvent | None:

        if not (isfinite(point[0]) and isfinite(point[1]) and isfinite(timestamp)):
            raise ValueError("Point and timestamp must be finite.")

        # Ignore unconfirmed tracking IDs.
        if track_id < 0:
            return None

        state = self.states.get(track_id)

        # One observation per track per moment, in time order.
        if state is not None and timestamp <= state.last_seen:
            self.ignored_updates += 1
            return None

        # Initialise new tracks or reset stale track states.
        if state is None or timestamp - state.last_seen > self.max_gap:
            state = TrackState()
            self.states[track_id] = state

        # Do not let stale samples or a partially supported side survive an
        # observation gap. The geometric path can still bridge a short loss.
        if state.last_point is not None and timestamp - state.last_seen > self.policy.confirmation_gap:
            state.samples.clear()
            state.clear_pending()

        state.samples.append(point)
        if len(state.samples) > self.policy.median_window:
            state.samples.pop(0)
        # Coordinate-wise short median rejects isolated box-bottom jumps.
        # Use the same stabilized anchor for both geometry and side evidence.
        if self.policy.median_window > 1:
            point = (median(p[0] for p in state.samples),
                     median(p[1] for p in state.samples))
        current_side = self.line.side(point)

        if state.last_point is not None:
            state.net_crossings += self.line.crossing_direction(state.last_point, point)
        state.last_point = point
        state.last_seen = timestamp

        if current_side == 0:
            state.clear_pending()
            return None

        # Returning to the confirmed side cancels the attempted crossing.
        if state.stable_side != 0 and current_side == state.stable_side:
            state.net_crossings = 0
            state.clear_pending()
            return None

        # Require independent successive observations beyond the dead band.
        if state.pending_side != current_side:
            state.pending_side = current_side
            state.pending_since = timestamp
            state.pending_count = 1
        else:
            state.pending_count += 1
        if (state.pending_count < self.policy.observations or
            timestamp - state.pending_since + 1e-9 < self.policy.confirmation_seconds):
            return None

        state.clear_pending()
        if state.stable_side == 0:
            state.stable_side = current_side
            state.net_crossings = 0
            return None

        # Confirm a stable side transition even if the path went around the
        # endpoint; only actual net passage through the finite segment counts.
        state.stable_side = current_side
        valid_crossing = state.net_crossings * current_side > 0
        state.net_crossings = 0
        if not valid_crossing:
            return None

        # Determine the direction of the completed crossing.
        if current_side == self.line.entry_side:
            direction = "IN"
            self.in_count += 1
        else:
            direction = "OUT"
            self.out_count += 1

        event = CrossingEvent(
            track_id=track_id,
            direction=direction,
            timestamp=timestamp
        )

        self.events.append(event)
        return event

    def debug(self, track_id: int) -> dict | None:
        state = self.states.get(track_id)
        if state is None or state.last_point is None:
            return None
        return {
            "anchor": list(state.last_point),
            "stable_side": state.stable_side,
            "pending_side": state.pending_side,
            "pending_count": state.pending_count,
            "signed_distance": round(self.line.signed_distance(state.last_point), 3),
        }

    def prune(self, now: float) -> int:
        """Drop states that update() would reset anyway. Never changes counts."""
        stale = [tid for tid, s in self.states.items() if now - s.last_seen > self.max_gap]
        for tid in stale:
            del self.states[tid]
        return len(stale)

    def totals(self) -> dict[str, int]:
        return {
            "in": self.in_count,
            "out": self.out_count
        }


def count_frame(counter: BidirectionalCounter, people: list[dict], timestamp: float,
                anchor_mode: str = "bottom") -> tuple[list[dict], list[dict]]:
    """Shared live/recount step: same raw inputs, rules and timestamp."""
    updated, events = [], []
    for person in people:
        tid = int(person["track_id"])
        point = anchor_for_box(person["xyxy"], person["anchor"], anchor_mode)
        event = counter.update_box(tid, person["xyxy"], point, timestamp)
        if event is not None:
            events.append({"track_id": event.track_id, "direction": event.direction,
                           "timestamp": event.timestamp})
        updated.append({**person, "counting": counter.debug(tid)})
    counter.prune(timestamp)
    return updated, events
