"""Conservative nested-box guard for same-person partial detections.

This is not an identity classifier. In a crowd genuine occlusion can create
nested boxes, so only very similar horizontal position and head height qualify.
"""
import numpy as np
import supervision as sv


def nested_duplicate(a, b):
    # Compare the smaller box to the larger one, independent of score/order.
    a=np.asarray(a,dtype=float);b=np.asarray(b,dtype=float)
    aw,ah=a[2:]-a[:2];bw,bh=b[2:]-b[:2]
    if min(aw,ah,bw,bh)<=0:return False
    if aw*ah>bw*bh:a,b=b,a;aw,ah,bw,bh=bw,bh,aw,ah
    intersection=np.maximum(0,np.minimum(a[2:],b[2:])-np.maximum(a[:2],b[:2]))
    contained=float(np.prod(intersection)/(aw*ah))
    # Partial box of the same visible body: essentially contained, similar
    # horizontal width and top, and not merely a tiny head/limb.
    return (contained>=.97 and aw/bw>=.65 and ah/bh>=.45
            and abs((a[0]+a[2]-b[0]-b[2])/2)<=.22*aw
            and abs(a[1]-b[1])<=.12*ah)


def deduplicate(detections):
    if len(detections)<2:return detections
    boxes=detections.xyxy
    scores=detections.confidence
    area=np.prod(boxes[:,2:]-boxes[:,:2],axis=1)
    order=np.argsort(-area,kind="stable")
    kept=[]
    boosted={}
    for i in order:
        # Preserve larger geometry if there is reasonable evidence for it.
        match=next((j for j in kept if scores[j]>=.25 and scores[i]-scores[j]<=.45 and nested_duplicate(boxes[i],boxes[j])),None)
        if match is None:
            kept.append(i);boosted[i]=float(scores[i])
        else:
            boosted[match]=max(boosted[match],float(scores[i]))
    kept=sorted(kept)
    result=detections[np.asarray(kept,int)]
    result.confidence=np.asarray([boosted[i] for i in kept],np.float32)
    return result
