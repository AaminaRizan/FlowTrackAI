"""Compare detection coverage and confirmed track coverage, not labeled accuracy."""
import argparse, json, time, statistics
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from backend.app.pipeline.detector import PersonDetector,DetectorConfig
from backend.app.pipeline.tracking import PersonTracker,TrackerConfig
from backend.app.pipeline.video import VideoReader

def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("--start",type=float,default=6)
    ap.add_argument("--frames",type=int,default=60)
    ap.add_argument("--output",default=None)
    args=ap.parse_args()
    rows=[]
    for name, h, w, confidence, activation in [
        ("yolo26n_640",384,640,.25,.7),
        ("yolo26n_640",384,640,.15,.35),
        ("yolo26n_960",544,960,.15,.35),
        ("yolo26s_640",384,640,.15,.35),
    ]:
        det=PersonDetector(DetectorConfig(model_name=name,height=h,width=w,confidence=confidence))
        tracker=PersonTracker(TrackerConfig(activation_threshold=activation,high_confidence_threshold=.6 if activation==.7 else .35,lost_buffer=30 if activation==.7 else 45))
        det.warmup()
        raw=[];tracks=[];ms=[];sample=None
        frames=VideoReader(args.video,enforce_limits=False).frames()
        try:
            for fr in frames:
                if fr.timestamp<args.start:continue
                t=time.perf_counter()
                d=det.detect(fr.image);people=tracker.update(d,fr.timestamp)
                raw.append(len(d));tracks.append(len(people));ms.append((time.perf_counter()-t)*1000)
                if fr.timestamp>=8 and sample is None:
                    sample={"time":round(fr.timestamp,3),"detections":len(d),"tracks":len(people)}
                if len(raw)>=args.frames:break
        finally: frames.close()
        row={"model":name,"detection_confidence":confidence,"activation":activation,"frames":len(raw),"mean_detections":round(statistics.mean(raw),2),"mean_tracks":round(statistics.mean(tracks),2),"median_ms":round(statistics.median(ms),1),"sample":sample}
        print(json.dumps(row),flush=True);rows.append(row)
        del det,tracker
    if args.output:Path(args.output).write_text(json.dumps(rows,indent=2))
if __name__=="__main__":
    main()
