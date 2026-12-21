"""Optional second detection pass on a user-selected region.

One compiled detector is reused sequentially. Coordinates returned to ByteTrack
are always in the original frame. No tracking or counting is done in this module.
"""
from dataclasses import dataclass
import math
import numpy as np
import supervision as sv
from .dedup import deduplicate


@dataclass(frozen=True)
class FocusRegion:
    x1: float
    y1: float
    x2: float
    y2: float

    def __post_init__(self):
        if not all(math.isfinite(v) and 0 <= v <= 1 for v in self.as_list()):
            raise ValueError("Focus coordinates must be finite and between 0 and 1.")
        if self.x2-self.x1 < .08 or self.y2-self.y1 < .08:
            raise ValueError("Focus region must cover at least 8% of frame width and height.")
        if (self.x2-self.x1)*(self.y2-self.y1) > .9:
            raise ValueError("Choose a smaller focus region, not the entire frame.")

    def as_list(self):
        return [self.x1,self.y1,self.x2,self.y2]

    def pixels(self, width, height):
        return (max(0,math.floor(self.x1*width)),max(0,math.floor(self.y1*height)),
                min(width,math.ceil(self.x2*width)),min(height,math.ceil(self.y2*height)))


def restore_crop_detections(crop, bounds, width, height, margin=2):
    """Reject partial boxes touching an artificial crop edge; retain real frame edges."""
    x1,y1,x2,y2=bounds
    if not len(crop):
        return sv.Detections.empty()
    boxes=crop.xyxy.copy()
    valid=np.isfinite(boxes).all(axis=1)
    if x1>0: valid &= boxes[:,0]>margin
    if y1>0: valid &= boxes[:,1]>margin
    if x2<width: valid &= boxes[:,2]<(x2-x1)-margin
    if y2<height: valid &= boxes[:,3]<(y2-y1)-margin
    boxes=boxes[valid]+np.array([x1,y1,x1,y1],dtype=np.float32)
    boxes[:,[0,2]]=np.clip(boxes[:,[0,2]],0,width)
    boxes[:,[1,3]]=np.clip(boxes[:,[1,3]],0,height)
    return sv.Detections(xyxy=boxes.astype(np.float32),confidence=crop.confidence[valid].copy(),class_id=np.zeros(len(boxes),dtype=np.int32))


def iou_against(box, boxes):
    if not len(boxes):
        return np.empty(0,dtype=np.float32)
    wh=np.maximum(0,np.minimum(box[2:],boxes[:,2:])-np.maximum(box[:2],boxes[:,:2]))
    intersection=wh[:,0]*wh[:,1]
    area=(box[2]-box[0])*(box[3]-box[1])
    other=(boxes[:,2]-boxes[:,0])*(boxes[:,3]-boxes[:,1])
    return intersection/np.maximum(area+other-intersection,1e-8)


def merge_passes(full, focus, iou_threshold=.55):
    """Cross-pass duplicate suppression only. Preserve global geometry where possible.

    A matching focus box can strengthen confidence but not replace the global
    anchor. New focus-only boxes retain their own coordinates. The threshold is
    a tunable heuristic and cannot perfectly disambiguate heavily overlapping people.
    """
    if not len(focus):
        return full, {"focus_added":0,"focus_matched":0}
    full_boxes=full.xyxy.copy()
    scores=full.confidence.copy() if len(full) else np.empty(0,np.float32)
    added=[]
    matched=0
    for i in np.argsort(-focus.confidence,kind="stable"):
        box=focus.xyxy[i]
        overlaps=iou_against(box,full_boxes)
        if len(overlaps) and overlaps.max()>=iou_threshold:
            j=int(overlaps.argmax())
            scores[j]=max(scores[j],focus.confidence[i])
            matched+=1
        else:
            added.append(int(i))
    boxes=np.concatenate([full_boxes,focus.xyxy[added]],axis=0)
    conf=np.concatenate([scores,focus.confidence[added]],axis=0)
    return sv.Detections(xyxy=boxes.astype(np.float32),confidence=conf.astype(np.float32),class_id=np.zeros(len(boxes),np.int32)), {"focus_added":len(added),"focus_matched":matched}


class FocusDetector:
    def __init__(self, detector, region):
        self.detector=detector
        self.region=region
        self.last_detail=None

    def detect_passes(self, frame):
        height,width=frame.shape[:2]
        bounds=self.region.pixels(width,height)
        x1,y1,x2,y2=bounds
        if x2-x1<32 or y2-y1<32:
            raise ValueError("Focus region is too small for this video.")
        full=self.detector.detect(frame)
        crop=self.detector.detect(frame[y1:y2,x1:x2])
        restored=restore_crop_detections(crop,bounds,width,height)
        merged,stats=merge_passes(full,restored)
        before=len(merged)
        merged=deduplicate(merged)
        self.last_detail={"full":len(full),"focus_raw":len(crop),"focus_usable":len(restored),"merged":len(merged),**stats}
        if before!=len(merged):
            self.last_detail["nested_removed"]=before-len(merged)
        return full,restored,merged

    def detect(self, frame):
        return self.detect_passes(frame)[2]
