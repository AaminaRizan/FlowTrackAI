"""Compare crossing rules on cached tracking data and HUMAN event labels.

No detector import, model execution or video upload. Event matching is
one-to-one by direction and timestamp, not identity; review ambiguous matches.
"""
import argparse
import csv
import json
import math
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend.app.pipeline.counting import POLICIES
from backend.app.pipeline.recount import recount_video


def validate_pair(truth, tracks):
    if truth.get("schema") != "flowtrack-ground-truth-v1" or truth.get("reviewed") is not True:
        raise ValueError("Use an exported, fully reviewed manual validation file.")
    if tracks.get("schema") != "flowtrack-tracks-v1":
        raise ValueError("Use Export tracking JSON from the same clip.")
    if truth["source_name"] != tracks["source_name"]:
        raise ValueError("Different source video filenames.")
    meta = tracks["metadata"]
    if (truth["width"], truth["height"]) != (meta["width"], meta["height"]):
        raise ValueError("Different video dimensions.")
    if abs(truth["duration"] - meta["duration"]) > .1:
        raise ValueError("Different video durations.")
    boundary, actual = truth["boundary"], tracks["analysis_line"]
    if boundary["entry_side"] != actual["entry_side"] or any(
        abs(x-y) > 1e-6 for k in ("start","end") for x,y in zip(boundary[k],actual[k])
    ):
        raise ValueError("Manual ground truth and analysis use different line coordinates or directions.")
    frames = tracks["frames"]
    if not frames or len(frames) < 2:
        raise ValueError("Tracking file has no complete trajectory data.")
    tolerance = max(.15, 2 / max(float(meta.get("fps") or 30),1))
    if frames[0]["timestamp"] > tolerance or frames[-1]["timestamp"] < truth["duration"]-tolerance:
        raise ValueError("Tracking file does not cover the full reviewed clip.")
    for event in truth["events"]:
        t = event["timestamp"]
        if event["direction"] not in ("IN","OUT") or not math.isfinite(t) or not 0 <= t <= truth["duration"]+.05:
            raise ValueError("Invalid ground-truth event.")


def score_events(expected, predicted, tolerance=.6):
    """Greedy chronological one-to-one matching by direction.

    Matching earliest feasible events in sorted time order maximizes the
    number of time-compatible matches. It does not prove identity correctness.
    """
    if not math.isfinite(tolerance) or tolerance <= 0:
        raise ValueError("Tolerance must be positive.")
    matches, missed, extra = [], [], []
    result = {}
    for direction in ("IN","OUT"):
        e=sorted((x for x in expected if x["direction"]==direction), key=lambda q:q["timestamp"])
        p=sorted((x for x in predicted if x["direction"]==direction), key=lambda q:q["timestamp"])
        result["expected_"+direction.lower()] = len(e)
        result["actual_"+direction.lower()] = len(p)
        i=j=0
        while i<len(e) and j<len(p):
            delta = p[j]["timestamp"]-e[i]["timestamp"]
            if abs(delta) <= tolerance+1e-9:
                matches.append({"direction":direction,"expected":e[i]["timestamp"],"predicted":p[j]["timestamp"],"track_id":p[j].get("track_id"),"delta_seconds":round(delta,6)})
                i+=1;j+=1
            elif delta < -tolerance:
                extra.append(p[j]);j+=1
            else:
                missed.append(e[i]);i+=1
        missed.extend(e[i:]);extra.extend(p[j:])
    tp,fp,fn=len(matches),len(extra),len(missed)
    precision=tp/(tp+fp) if tp+fp else (1.0 if not fn else 0.0)
    recall=tp/(tp+fn) if tp+fn else (1.0 if not fp else 0.0)
    f1=2*tp/(2*tp+fp+fn) if 2*tp+fp+fn else 1.0
    result.update(
        tp=tp,fp=fp,fn=fn,precision=round(precision,4),recall=round(recall,4),f1=round(f1,4),
        count_error=abs(result["actual_in"]-result["expected_in"])+abs(result["actual_out"]-result["expected_out"]),
        matches=matches,missed=missed,extra=extra,
    )
    return result


def compare(truth, tracks, profiles, bands, anchors, tolerance):
    validate_pair(truth,tracks)
    boundary=truth["boundary"]
    meta=tracks["metadata"]
    rows=[]
    # Replays require only the original measurement (not previous counter diagnostics).
    frames=[{"frame_index":f["frame_index"],"timestamp":f["timestamp"],"people":[
        {k:p[k] for k in ("track_id","xyxy","confidence","anchor")} for p in f["people"]
    ]} for f in tracks["frames"]]
    for profile in profiles:
        for band in bands:
            for anchor in anchors:
                result=recount_video(frames,meta["width"],meta["height"],*boundary["start"],*boundary["end"],
                                     band=band,entry_side=boundary["entry_side"],counter_profile=profile,anchor_mode=anchor)
                rows.append({"profile":profile,"band_px":band,"anchor":anchor,
                             "model":tracks.get("model","unknown"),"detector_confidence":tracks.get("confidence"),"track_activation":tracks.get("track_activation",.35),"focus_region":json.dumps(tracks.get("focus_region"),separators=(",",":")),
                             **score_events(truth["events"],result["events"],tolerance)})
    return sorted(rows,key=lambda r:(-r["f1"],r["count_error"],r["fp"]+r["fn"]))


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--truth",required=True,type=Path)
    ap.add_argument("--tracks",required=True,type=Path)
    ap.add_argument("--out",type=Path,default=Path("eval/comparison.csv"))
    ap.add_argument("--tolerance",type=float,default=.6)
    ap.add_argument("--profile",nargs="+",choices=list(POLICIES),default=list(POLICIES))
    ap.add_argument("--band",type=float,nargs="+",default=[5,10,20,30])
    ap.add_argument("--anchor",nargs="+",choices=["bottom","center"],default=["bottom","center"])
    a=ap.parse_args()
    truth=json.loads(a.truth.read_text(encoding="utf-8-sig"))
    tracks=json.loads(a.tracks.read_text(encoding="utf-8-sig"))
    rows=compare(truth,tracks,a.profile,a.band,a.anchor,a.tolerance)
    cols=["profile","band_px","anchor","model","detector_confidence","track_activation","focus_region","expected_in","expected_out","actual_in","actual_out","tp","fp","fn","precision","recall","f1","count_error"]
    a.out.parent.mkdir(parents=True,exist_ok=True)
    with a.out.open("w",newline="",encoding="utf-8") as f:
        w=csv.DictWriter(f,fieldnames=cols,extrasaction="ignore");w.writeheader();w.writerows(rows)
    details=a.out.with_suffix(".details.json")
    details.write_text(json.dumps({"source":truth["source_name"],"boundary":truth["boundary"],"tolerance_seconds":a.tolerance,"rows":rows},indent=2),encoding="utf-8")
    print(f"Expected IN={rows[0]['expected_in']} OUT={rows[0]['expected_out']} | {truth['source_name']}")
    print("Rank  profile    band   anchor   actual IN/OUT   TP FP FN     F1")
    for i,r in enumerate(rows[:10],1):
        print(f"{i:>4}  {r['profile']:<9} {r['band_px']:>5g}  {r['anchor']:<6}   {r['actual_in']:>3}/{r['actual_out']:<3}       {r['tp']:>2} {r['fp']:>2} {r['fn']:>2}    {r['f1']:.3f}")
    print("Saved",a.out,details)
    print("A best result on this clip is a tuning result, not unseen-video accuracy. Validate on a separate clip.")


if __name__=="__main__":
    main()
