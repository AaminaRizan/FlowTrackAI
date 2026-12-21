"""Compare real detections on selected frames before running an entire video.

Run locally with exported OpenVINO weights. Produces private JPEG comparisons and
JSON; do not publish reference images. Detection coverage is not counting accuracy.
"""
import argparse
import json
from pathlib import Path
import sys
import time

import cv2
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from backend.app.pipeline.detector import PersonDetector,DetectorConfig
from backend.app.pipeline.focus import FocusRegion,FocusDetector
from backend.app.pipeline.video import VideoReader

MODELS={"yolo26n_640":(384,640),"yolo26n_960":(544,960),"yolo26s_640":(384,640)}


def detections_json(detections):
    return [{"xyxy":[round(float(v),2) for v in box],"confidence":round(float(score),4)} for box,score in zip(detections.xyxy,detections.confidence if detections.confidence is not None else [])]


def panel(image, detections, region, title, activation):
    view=image.copy()
    if region:
        x1,y1,x2,y2=region.pixels(view.shape[1],view.shape[0])
        cv2.rectangle(view,(x1,y1),(x2,y2),(210,210,210),2)
    for box,conf in zip(detections.xyxy,detections.confidence if detections.confidence is not None else []):
        a,b,c,d=map(int,box)
        # White: confidence at/above track activation; orange: weak.
        # This is not a track confirmation or an IN/OUT label.
        color=(245,245,245) if conf>=activation else (40,170,240)
        cv2.rectangle(view,(a,b),(c,d),color,2)
        cv2.putText(view,f"{conf:.2f}",(a,max(14,b-3)),cv2.FONT_HERSHEY_SIMPLEX,.43,color,1,cv2.LINE_AA)
    bar=np.full((36,view.shape[1],3),24,np.uint8)
    cv2.putText(bar,title,(10,23),cv2.FONT_HERSHEY_SIMPLEX,.55,(240,240,240),1,cv2.LINE_AA)
    return np.vstack([bar,view])


def read_samples(path,times):
    targets=sorted(set(times))
    out=[]
    frames=VideoReader(path,enforce_limits=False).frames()
    try:
        for frame in frames:
            while targets and frame.timestamp>=targets[0]:
                out.append((targets.pop(0),frame.timestamp,frame.image.copy()))
            if not targets:break
    finally:frames.close()
    if targets:raise ValueError(f"Video ends before requested timestamp(s): {targets}")
    return out


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("video",type=Path)
    ap.add_argument("--time",nargs="+",type=float,default=[3.98],help="Target seconds (up to 5)")
    ap.add_argument("--region",nargs=4,type=float,required=True,metavar=("X1","Y1","X2","Y2"),help="Normalized focus bounds")
    ap.add_argument("--models",nargs="+",choices=MODELS,default=["yolo26n_640","yolo26n_960","yolo26s_640"])
    ap.add_argument("--confidence",type=float,default=.15)
    ap.add_argument("--activation",type=float,default=.35)
    ap.add_argument("--out",type=Path,default=Path("outputs/recall_probe"))
    a=ap.parse_args()
    if len(a.time)>5 or not all(np.isfinite(t) and t>=0 for t in a.time):
        ap.error("Specify up to five nonnegative finite timestamps.")
    if not .05<=a.confidence<=.5 or not .15<=a.activation<=.7:
        ap.error("Invalid confidence or activation.")
    region=FocusRegion(*a.region)
    a.out.mkdir(parents=True,exist_ok=True)
    samples=read_samples(a.video,a.time)
    rows=[]
    for name in a.models:
        h,w=MODELS[name]
        det=PersonDetector(DetectorConfig(model_name=name,height=h,width=w,confidence=a.confidence))
        det.warmup()
        focus=FocusDetector(det,region)
        for requested,timestamp,frame in samples:
            # Measure both passes as a unit rather than re-run the full frame.
            start=time.perf_counter()
            full,cropped,merged=focus.detect_passes(frame)
            elapsed=time.perf_counter()-start
            # Retain a separately rendered focus-only result to inspect border rejection.
            l=panel(frame,full,region,f"{name} | FULL FRAME | {len(full)} boxes",a.activation)
            r=panel(frame,merged,region,f"{name} | FULL + FOCUS | {len(merged)} boxes",a.activation)
            sheet=np.hstack([l,r])
            fname=f"{name}_{requested:.2f}.jpg"
            if not cv2.imwrite(str(a.out/fname),sheet):raise OSError(f"Could not save {fname}")
            record={"model":name,"requested_seconds":requested,"actual_seconds":timestamp,"total_ms":round(elapsed*1000,2),"confidence":a.confidence,"track_activation_reference":a.activation,"focus_region":region.as_list(),**focus.last_detail,"full_boxes":detections_json(full),"focus_boxes":detections_json(cropped),"merged_boxes":detections_json(merged),"image":fname}
            rows.append(record)
            print(f'{name}: frame {timestamp:.3f}s | full {len(full)}, merged {len(merged)}, extra {focus.last_detail["focus_added"]}, matched {focus.last_detail["focus_matched"]} | {elapsed*1000:.0f} ms (both passes)',flush=True)
        del focus,det
    (a.out/"results.json").write_text(json.dumps(rows,indent=2,allow_nan=False),encoding="utf-8")
    print(f"Saved {len(rows)} comparisons in {a.out}. Inspect for true people and duplicates; more boxes alone is not accuracy.")

if __name__=="__main__":
    main()
