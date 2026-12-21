"""Run in Google Colab, not on the 4 GB laptop.
Exports the same two static model formats used in the optional research.
"""
import argparse
from pathlib import Path
import shutil, zipfile
from ultralytics import YOLO

JOBS = [
    ("yolo26n-seg.pt", "yolo26n-seg_384x640_openvino"),
    ("yolo26n-pose.pt", "yolo26n-pose_static_openvino"),
]
def main(out, archive):
    out=Path(out)
    out.mkdir(parents=True,exist_ok=True)
    for weights,name in JOBS:
        src=Path(YOLO(weights).export(format="openvino",imgsz=[384,640],half=False,int8=False,batch=1,verbose=False))
        dst=out/name
        if dst.exists():shutil.rmtree(dst)
        shutil.move(str(src),dst)
        assert len(list(dst.glob("*.xml")))==1 and len(list(dst.glob("*.bin")))==1
        print("Exported",dst)
    with zipfile.ZipFile(archive,"w",zipfile.ZIP_DEFLATED) as z:
        for _,name in JOBS:
            for f in (out/name).rglob("*"):
                if f.is_file():z.write(f,Path("models")/f.relative_to(out))
    print("Download",archive)

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--out",default="models")
    p.add_argument("--zip",default="flowtrack_visual_models.zip")
    a=p.parse_args()
    main(a.out,a.zip)
