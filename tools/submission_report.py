"""Generate the assessment test summary from genuine, fully reviewed exports.

No inferred or placeholder ground truth. Use one pair of exported JSON files per
video. Match only by direction and time, so crowded simultaneous events still
require human review.
"""
import argparse
import json
from pathlib import Path
try:
    from .evaluate_tracks import validate_pair,score_events
except ImportError:
    from evaluate_tracks import validate_pair,score_events


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def summarize(folder,notes=None):
    truths=sorted(folder.glob("*.ground-truth.json"))
    rows=[]
    for truthpath in truths:
        prefix=truthpath.name.removesuffix(".ground-truth.json")
        trackpath=folder/(prefix+".tracks.json")
        if not trackpath.is_file():
            print(f"Missing matching tracking export for {truthpath.name}; skipping.")
            continue
        truth,tracks=read_json(truthpath),read_json(trackpath)
        validate_pair(truth,tracks)
        events=tracks["events"]
        score=score_events(truth["events"],events,.6)
        actual=tracks["counts"]
        if actual["in"]!=score["actual_in"] or actual["out"]!=score["actual_out"]:
            raise ValueError(f"Count totals and event list differ for {prefix}.")
        if not (isinstance(tracks["model"],str) and tracks["model"]):
            raise ValueError(f"Missing model for {prefix}.")
        row={"clip":prefix,"duration":truth["duration"],"model":tracks["model"],
             "confidence":tracks.get("confidence"),"track_activation":tracks.get("track_activation"),
             "focus_region":tracks.get("focus_region"),"boundary":truth["boundary"],
             "profile":tracks.get("counter_profile"),"anchor":tracks.get("anchor_mode"),
             "band":tracks["analysis_line"]["band"],"hardware":tracks.get("hardware",{}),
             "processing_seconds":tracks["statistics"].get("processing_seconds"),
             "processing_fps":tracks["statistics"].get("processing_fps"),**score}
        rows.append(row)
    if len(rows)<2:raise ValueError("Need at least TWO completed ground-truth + tracking JSON pairs. No report written.")
    # User-provided notes are optional, but observed failure explanations must be
    # reviewed and completed manually before the final assessment submission.
    notes=notes or {}
    return rows,notes


def format_report(rows,notes):
    text=["# FlowTrackAI – Test Summary","",
          "Manual ground truth was recorded using the application with predicted tracks hidden. The same finite boundary and entry direction were used for each completed analysis.",
          "Each crossing event is matched once to a human label in the same direction within ±0.6 seconds. Matches are time-based, not identity-based; review close simultaneous events.",
          "", "| Clip | Expected IN | Actual IN | Expected OUT | Actual OUT | Matched | Extra | Missed | F1 | Time (s) |","|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|"]
    for r in rows:
        seconds=r["processing_seconds"]
        text.append(f"| {r['clip']} | {r['expected_in']} | {r['actual_in']} | {r['expected_out']} | {r['actual_out']} | {r['tp']} | {r['fp']} | {r['fn']} | {r['f1']:.3f} | {seconds if seconds is not None else 'Not recorded'} |")
    text.extend(["","## Run settings and observations",""])
    for r in rows:
        text.extend([f"### {r['clip']}",f"- Duration: {r['duration']:.2f} s.",
                     f"- Model: {r['model']}; confidence: {r['confidence']}; track activation: {r['track_activation']}; focus: {r['focus_region']}.",
                     f"- Counter: {r['profile']}; anchor: {r['anchor']}; band: {r['band']} pixels.",
                     f"- Boundary (normalized) and direction: {json.dumps(r['boundary'])}.",
                     f"- Hardware: {json.dumps(r['hardware'])}; throughput: {r['processing_fps']} FPS.",
                     f"- Measured count error: {r['count_error']}; extra events: {r['fp']}; missed events: {r['fn']}.",
                     "- Candidate observation: "+str(notes.get(r["clip"],"REVIEW REQUIRED: inspect and describe extra/missed crossings, tracking ID switches, or occlusions using the private details JSON.")),""])
    text.extend(["## Known limitations","- Distant, occluded and backlit pedestrians can be missed. Lower thresholds can introduce false positives.",
                 "- The focus region adds a detection pass and uses a conservative duplicate heuristic; crowded overlaps can still merge or duplicate.",
                 "- The counter relies on stable tracking IDs and confirmed opposite sides. An ID switch at the boundary can cause a missed crossing; confirmation can delay or miss a very late crossing.",
                 "- These are observed results on the supplied test clips, not a claim of accuracy on all unseen videos.",""])
    return "\n".join(text)


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--folder",type=Path,required=True,help="Folder containing same-name .ground-truth.json and .tracks.json pairs")
    ap.add_argument("--out",type=Path,default=Path("eval/TEST_SUMMARY.md"))
    ap.add_argument("--notes",type=Path,help="Optional JSON mapping clip names to your real observations")
    a=ap.parse_args()
    rows,notes=summarize(a.folder,read_json(a.notes) if a.notes else None)
    a.out.parent.mkdir(parents=True,exist_ok=True)
    a.out.write_text(format_report(rows,notes),encoding="utf-8")
    private=Path("outputs/submission_report_details.json")
    private.parent.mkdir(parents=True,exist_ok=True)
    private.write_text(json.dumps(rows,indent=2),encoding="utf-8")
    print(f"Saved {a.out} from {len(rows)} reviewed clips. Review every observation before submission.")
    print(f"Private event details: {private}")


if __name__=="__main__":
    main()
