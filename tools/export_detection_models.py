"""Export the three static, raw one-to-many FP32 OpenVINO detector variants.

Run in Colab with ultralytics==8.4.250 and openvino==2026.5.1. This script
documents the intended export configuration; use the existing verified model
files for submission rather than re-exporting on the low-memory laptop.
"""
from pathlib import Path
import argparse
import shutil
import zipfile
from ultralytics import YOLO

CONFIGS=[("yolo26n.pt","yolo26n_640",[384,640]),("yolo26n.pt","yolo26n_960",[544,960]),("yolo26s.pt","yolo26s_640",[384,640])]

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--out",type=Path,default=Path("models"))
    p.add_argument("--zip",type=Path,default=Path("flowtrack_detection_models.zip"))
    args=p.parse_args()
    args.out.mkdir(parents=True,exist_ok=True)
    for weights,name,shape in CONFIGS:
        dest=args.out/name
        if dest.exists():raise FileExistsError(f"Refusing to overwrite {dest}. Choose a fresh --out directory.")
        source=Path(YOLO(weights).export(format="openvino",imgsz=shape,batch=1,half=False,int8=False,dynamic=False,nms=False,end2end=False))
        shutil.move(str(source),str(dest))
        print("Exported",dest)
    with zipfile.ZipFile(args.zip,"w",zipfile.ZIP_DEFLATED) as archive:
        for _,name,_ in CONFIGS:
            for path in (args.out/name).iterdir():
                if path.is_file():archive.write(path,Path("models")/name/path.name)

if __name__=="__main__":main()
