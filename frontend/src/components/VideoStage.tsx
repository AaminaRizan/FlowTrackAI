import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import type { CSSProperties, PointerEvent, KeyboardEvent, RefObject } from 'react'
import type { Frame, Line, Point, Annotation, FocusRegion, Crossing } from '../types'
import { clamp,frameAt,pixelLine,indexCrossings,crossingDirectionAt,indexHeadings } from '../lib/geometry'
import { PALETTE, LABEL_FONT } from '../lib/palette'

type Props={
 url:string;videoRef:RefObject<HTMLVideoElement|null>;line:Line;frames:Frame[];crossings:readonly Crossing[];selected:number|null;
 showBoxes:boolean;showIds:boolean;showAnchors:boolean;showCandidates:boolean;showMasks:boolean;showPose:boolean;overlays:Record<number,Annotation[]>;locked:boolean;
 onReady:(video:HTMLVideoElement)=>void;onError:()=>void;onTime:(time:number)=>void;
 onPlaying:(playing:boolean)=>void;onLine:(line:Line)=>void;onCommit:(line:Line)=>void;onSelect:(id:number|null)=>void;
 focusRegion:FocusRegion|null;editingFocus:boolean;onFocus:(region:FocusRegion)=>void;
}
type TagStyle='counted'|'heading'|'neutral'
// counted: solid colour tag, dark text. heading: dark tag, coloured text. neutral: dark tag, white text.
function drawTag(ctx:CanvasRenderingContext2D,x:number,y:number,label:string,color:string,style:TagStyle){
 ctx.font=LABEL_FONT
 const tw=ctx.measureText(label).width+10,th=16,ly=y-th>=0?y-th:y
 ctx.fillStyle=style==='counted'?color:PALETTE.chip
 ctx.fillRect(x,ly,tw,th)
 if(style==='heading'){ctx.strokeStyle=color;ctx.lineWidth=1;ctx.strokeRect(x+.5,ly+.5,tw-1,th-1)}
 ctx.fillStyle=style==='counted'?PALETTE.ink:style==='heading'?color:PALETTE.neutralLabel
 ctx.fillText(label,x+5,ly+11.5)
}
export function VideoStage(props:Props){
 const {url,videoRef,line,locked}=props
 const stage=useRef<HTMLDivElement>(null),canvas=useRef<HTMLCanvasElement>(null)
 const latest=useRef(props)
 const directionIndex=useMemo(()=>indexCrossings(props.crossings),[props.crossings])
 const latestIndex=useRef(directionIndex)
 const [aspect,setAspect]=useState(16/9)
 const [dims,setDims]=useState({w:0,h:0})
 const headingIndex=useMemo(()=>indexHeadings(props.frames,line,dims.w,dims.h),[props.frames,line,dims])
 const latestHeadings=useRef(headingIndex)
 useLayoutEffect(()=>{latest.current=props;latestIndex.current=directionIndex;latestHeadings.current=headingIndex})
 const [size,setSize]=useState({w:0,h:0})
 const drag=useRef<{part:'start'|'end'|'line';base:Line;origin:Point;current:Line}|null>(null)
 const focusDrag=useRef<Point|null>(null)
 const [draftFocus,setDraftFocus]=useState<FocusRegion|null>(null)
 const drawnTime=useRef(0)
 const firstMediaTime=useRef<number|null>(null)

 const draw=useCallback((time:number)=>{
   const c=canvas.current,v=videoRef.current,p=latest.current
   if(!c||!v||!v.videoWidth||!v.videoHeight)return
   const ctx=c.getContext('2d');if(!ctx)return
   const w=c.clientWidth,h=c.clientHeight
   if(!w||!h)return
   const dpr=Math.min(window.devicePixelRatio||1,2)
   if(c.width!==Math.round(w*dpr)||c.height!==Math.round(h*dpr)){c.width=Math.round(w*dpr);c.height=Math.round(h*dpr)}
   ctx.setTransform(c.width/w,0,0,c.height/h,0,0)
   ctx.clearRect(0,0,w,h)
   const sx=w/v.videoWidth,sy=h/v.videoHeight
   const frame=frameAt(p.frames,time)
   const visual = frame ? p.overlays[frame.frame_index] ?? [] : []
   if(p.showMasks) for(const annotation of visual){
     const poly=annotation.mask
     if(!poly||poly.length<6)continue
     const selected=p.selected===annotation.track_id
     ctx.beginPath();ctx.moveTo(poly[0]*sx,poly[1]*sy)
     for(let i=2;i<poly.length;i+=2)ctx.lineTo(poly[i]*sx,poly[i+1]*sy)
     ctx.closePath();ctx.fillStyle=selected?'rgba(232,244,250,.42)':'rgba(235,241,245,.18)';ctx.fill()
     ctx.strokeStyle=selected?'#ffffff':'rgba(235,241,245,.75)';ctx.lineWidth=selected?2:1;ctx.stroke()
   }
   if(p.showPose) for(const annotation of visual){
     if(p.selected!==null&&p.selected!==annotation.track_id)continue
     const kp=annotation.pose
     if(!kp)continue
     const groups:[string,number[][]][]=[[PALETTE.pose.torso,[[5,6],[5,11],[6,12],[11,12]]],[PALETTE.pose.left,[[5,7],[7,9],[11,13],[13,15]]],[PALETTE.pose.right,[[6,8],[8,10],[12,14],[14,16]]]]
     ctx.lineCap='round'
     for(const [color,edges] of groups){
       ctx.strokeStyle=color;ctx.lineWidth=2
       for(const [i,j] of edges){const a=kp[i],b=kp[j];if(a&&b){ctx.beginPath();ctx.moveTo(a[0]*sx,a[1]*sy);ctx.lineTo(b[0]*sx,b[1]*sy);ctx.stroke()}}
     }
     for(const q of kp){if(q){ctx.fillStyle='#f6f8fa';ctx.beginPath();ctx.arc(q[0]*sx,q[1]*sy,2,0,Math.PI*2);ctx.fill()}}
   }
   if(p.showCandidates&&frame?.candidates)for(const candidate of frame.candidates){
     const [x1,y1,x2,y2]=candidate.xyxy
     ctx.setLineDash([4,4]);ctx.strokeStyle=PALETTE.candidate;ctx.lineWidth=1
     ctx.strokeRect(x1*sx,y1*sy,(x2-x1)*sx,(y2-y1)*sy);ctx.setLineDash([])
     if(p.showIds){ctx.font=LABEL_FONT;const label='? '+Math.round(candidate.confidence*100)+'%',tw=ctx.measureText(label).width+8;ctx.fillStyle=PALETTE.chip;ctx.fillRect(x1*sx,y1*sy-15,tw,15);ctx.fillStyle='rgba(255,255,255,.7)';ctx.fillText(label,x1*sx+4,y1*sy-4)}
   }
   let chosen:{x:number;y:number;bw:number;bh:number;label:string;color:string;style:TagStyle}|null=null
   const tags:{x:number;y:number;label:string;color:string;style:TagStyle}[]=[]
   if(frame) for(const person of frame.people){
     const [a,b,d,e]=person.xyxy
     const x=a*sx,y=b*sy,bw=(d-a)*sx,bh=(e-b)*sy
     const selected=p.selected===person.track_id
     // Counted: confirmed crossing at the playhead (matches the counters).
     // Heading: display-only walking direction from recent motion.
     const direction=crossingDirectionAt(latestIndex.current,person.track_id,frame.timestamp)
     const heading=direction?null:latestHeadings.current.get(frame.frame_index)?.get(person.track_id)??null
     const shown=direction??heading
     const color=shown==='IN'?PALETTE.in:shown==='OUT'?PALETTE.out:PALETTE.neutral
     const fill=direction==='IN'?PALETTE.inFill:direction==='OUT'?PALETTE.outFill:null
     if(p.showBoxes||selected){
       if(fill&&!p.showMasks){ctx.fillStyle=fill;ctx.fillRect(x,y,bw,bh)}
       ctx.strokeStyle=PALETTE.halo;ctx.lineWidth=direction?4:3;ctx.strokeRect(x,y,bw,bh)
       ctx.strokeStyle=color;ctx.lineWidth=direction?2:heading?1.5:1;ctx.strokeRect(x,y,bw,bh)
     }
     // The text repeats the direction, so colour is never the only cue.
     const label='#'+person.track_id+(direction?' '+direction+' ✓':heading?' '+heading:'')
     const style:TagStyle=direction?'counted':heading?'heading':'neutral'
     if(selected){chosen={x,y,bw,bh,label,color,style}}
     else if(p.showIds)tags.push({x,y,label,color,style})
     if(p.showAnchors){
       const anchor=person.counting?.anchor??person.anchor
       ctx.beginPath();ctx.arc(anchor[0]*sx,anchor[1]*sy,3.5,0,Math.PI*2);ctx.fillStyle='#fff';ctx.fill();ctx.strokeStyle=PALETTE.halo;ctx.lineWidth=1;ctx.stroke()
       if(person.counting){
         ctx.beginPath();ctx.arc(person.anchor[0]*sx,person.anchor[1]*sy,2,0,Math.PI*2);ctx.strokeStyle='#d1e2ed';ctx.lineWidth=1;ctx.stroke()
       }
     }
   }
   // Counted tags go on top of heading and plain tags, so a ✓ is never hidden in a crowd.
   const rank={neutral:0,heading:1,counted:2} as const
   tags.sort((a,b)=>rank[a.style]-rank[b.style])
   for(const t of tags)drawTag(ctx,t.x,t.y,t.label,t.color,t.style)
   // Draw the selection last so neighbouring labels never cover it.
   if(chosen){
     const {x,y,bw,bh}=chosen
     const g=5,len=Math.max(8,Math.min(18,Math.min(bw,bh)*.25)),l=x-g,t=y-g,r=x+bw+g,bt=y+bh+g
     ctx.beginPath()
     ctx.moveTo(l,t+len);ctx.lineTo(l,t);ctx.lineTo(l+len,t)
     ctx.moveTo(r-len,t);ctx.lineTo(r,t);ctx.lineTo(r,t+len)
     ctx.moveTo(r,bt-len);ctx.lineTo(r,bt);ctx.lineTo(r-len,bt)
     ctx.moveTo(l+len,bt);ctx.lineTo(l,bt);ctx.lineTo(l,bt-len)
     ctx.lineCap='square';ctx.strokeStyle=PALETTE.halo;ctx.lineWidth=4;ctx.stroke()
     ctx.strokeStyle=PALETTE.selected;ctx.lineWidth=2;ctx.stroke();ctx.lineCap='butt'
     drawTag(ctx,x,y-g,chosen.label,chosen.style==='neutral'?PALETTE.selected:chosen.color,chosen.style==='neutral'?'counted':chosen.style)
   }
   // Show the selected person's recent measured counting-anchor path (not prediction).
   if(p.selected!==null && frame){
     const points:Point[]=[]
     for(let i=Math.max(0,frame.frame_index-60);i<=frame.frame_index&&i<p.frames.length;i++){
       const f=p.frames[i]
       if(f.timestamp<time-1.5)continue
       const person=f.people.find(x=>x.track_id===p.selected)
       if(person)points.push(person.counting?.anchor??person.anchor)
     }
     if(points.length>1){
       ctx.beginPath();ctx.moveTo(points[0][0]*sx,points[0][1]*sy)
       for(const q of points.slice(1))ctx.lineTo(q[0]*sx,q[1]*sy)
       ctx.lineWidth=2;ctx.setLineDash([3,3]);ctx.strokeStyle='rgba(255,255,255,.85)';ctx.stroke();ctx.setLineDash([])
     }
   }
   const {a,b,normal}=pixelLine(p.line,v.videoWidth,v.videoHeight)
   const ax=a[0]*sx,ay=a[1]*sy,bx=b[0]*sx,by=b[1]*sy
   const mx=(ax+bx)/2,my=(ay+by)/2
   const nx=normal[0],ny=normal[1]
   if(p.showAnchors){
     const dx=normal[0]*p.line.band*sx,dy=normal[1]*p.line.band*sy
     ctx.fillStyle='rgba(255,255,255,.08)';ctx.beginPath();ctx.moveTo(ax+dx,ay+dy);ctx.lineTo(bx+dx,by+dy);ctx.lineTo(bx-dx,by-dy);ctx.lineTo(ax-dx,ay-dy);ctx.closePath();ctx.fill()
   }
   ctx.beginPath();ctx.moveTo(ax,ay);ctx.lineTo(bx,by);ctx.lineWidth=5;ctx.strokeStyle='rgba(0,0,0,.75)';ctx.stroke()
   ctx.lineWidth=2;ctx.strokeStyle=PALETTE.line;ctx.stroke()
   const arrow=(direction:number,label:string,color:string)=>{
     const x=mx+nx*direction*34,y=my+ny*direction*34
     const startX=mx+nx*direction*8,startY=my+ny*direction*8
     ctx.lineCap='round'
     ctx.beginPath();ctx.moveTo(startX,startY);ctx.lineTo(x,y)
     ctx.moveTo(x,y);ctx.lineTo(x-nx*direction*7-ny*5,y-ny*direction*7+nx*5)
     ctx.moveTo(x,y);ctx.lineTo(x-nx*direction*7+ny*5,y-ny*direction*7-nx*5)
     ctx.strokeStyle='rgba(0,0,0,.8)';ctx.lineWidth=5;ctx.stroke();ctx.strokeStyle=color;ctx.lineWidth=2;ctx.stroke()
     ctx.lineCap='butt'
     ctx.font=LABEL_FONT;ctx.textAlign='center';ctx.textBaseline='middle'
     const tx=x+nx*direction*16,ty=y+ny*direction*16,tw=ctx.measureText(label).width+12
     ctx.fillStyle=color;ctx.fillRect(tx-tw/2,ty-8,tw,16);ctx.fillStyle=PALETTE.ink;ctx.fillText(label,tx,ty+.5)
     ctx.textAlign='start';ctx.textBaseline='alphabetic'
   }
   arrow(1,'IN',PALETTE.in);arrow(-1,'OUT',PALETTE.out)
 },[videoRef])

 useLayoutEffect(()=>{
   const el=stage.current;if(!el)return
   const ro=new ResizeObserver(()=>{setSize({w:el.clientWidth,h:el.clientHeight});draw(drawnTime.current)})
   ro.observe(el);return()=>ro.disconnect()
 },[draw])
 useEffect(()=>{draw(drawnTime.current)},[line,props.frames,directionIndex,headingIndex,props.selected,props.showBoxes,props.showIds,props.showAnchors,props.showCandidates,props.showMasks,props.showPose,props.overlays,size,draw])
 useEffect(()=>{
   const v=videoRef.current;if(!v)return
   let vf=0,raf=0,disposed=false
   firstMediaTime.current=null
   function render(time:number){
     drawnTime.current=Math.max(0,time)
     draw(drawnTime.current);latest.current.onTime(drawnTime.current)
   }
   function fromMediaTime(mediaTime:number){
     // PyAV normalises to its first decoded frame. Calibrate from the
     // first presented frame only if the preview is at the start.
     if(firstMediaTime.current===null && v && v.paused && v.currentTime<.10 && mediaTime>=0 && mediaTime<.10)firstMediaTime.current=mediaTime
     return Math.max(0,mediaTime-(firstMediaTime.current??0))
   }
   function schedule(){
     if(disposed||!v)return
     if(typeof v.requestVideoFrameCallback==='function'){
       vf=v.requestVideoFrameCallback((_now,meta)=>{render(fromMediaTime(meta.mediaTime));schedule()})
     }else if(!v.paused){
       raf=requestAnimationFrame(()=>{render(v.currentTime);schedule()})
     }
   }
   function onSeek(){if(v)render(Math.max(0,v.currentTime-(firstMediaTime.current??0)))}
   function onPlay(){latest.current.onPlaying(true);if(v&&typeof v.requestVideoFrameCallback!=='function'){cancelAnimationFrame(raf);schedule()}}
   function onPause(){latest.current.onPlaying(false);cancelAnimationFrame(raf)}
   v.addEventListener('seeked',onSeek);v.addEventListener('loadeddata',onSeek);v.addEventListener('play',onPlay);v.addEventListener('pause',onPause);v.addEventListener('ended',onPause)
   schedule()
   return()=>{disposed=true;if(vf&&typeof v.cancelVideoFrameCallback==='function')v.cancelVideoFrameCallback(vf);cancelAnimationFrame(raf);v.removeEventListener('seeked',onSeek);v.removeEventListener('loadeddata',onSeek);v.removeEventListener('play',onPlay);v.removeEventListener('pause',onPause);v.removeEventListener('ended',onPause)}
 },[url,videoRef,draw])
 const getPoint=(e:PointerEvent):Point=>{
   const r=stage.current!.getBoundingClientRect()
   return [clamp((e.clientX-r.left)/r.width),clamp((e.clientY-r.top)/r.height)]
 }
 const valid=(l:Line)=>Math.hypot((l.start[0]-l.end[0])*size.w,(l.start[1]-l.end[1])*size.h)>12
 function startDrag(e:PointerEvent,part:'start'|'end'|'line'){
   if(locked)return
   e.preventDefault();e.stopPropagation()
   videoRef.current?.pause()
   drag.current={part,base:line,origin:getPoint(e),current:line}
   e.currentTarget.setPointerCapture(e.pointerId)
 }
 function moveDrag(e:PointerEvent){
   if(!drag.current)return
   const {part,base,origin}=drag.current,p=getPoint(e)
   let next:Line
   if(part==='line'){
     const dx=clamp(p[0]-origin[0],-Math.min(base.start[0],base.end[0]),1-Math.max(base.start[0],base.end[0]))
     const dy=clamp(p[1]-origin[1],-Math.min(base.start[1],base.end[1]),1-Math.max(base.start[1],base.end[1]))
     next={...base,start:[base.start[0]+dx,base.start[1]+dy],end:[base.end[0]+dx,base.end[1]+dy]}
   }else next={...base,[part]:p}
   if(valid(next)){drag.current.current=next;props.onLine(next)}
 }
 function endDrag(e:PointerEvent){
   if(!drag.current)return
   const current=drag.current.current;drag.current=null
   if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId)
   props.onCommit(current)
 }
 function keyHandle(e:KeyboardEvent<HTMLButtonElement>,part:'start'|'end'){
   if(locked||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))return
   e.preventDefault();videoRef.current?.pause()
   const v=videoRef.current;if(!v)return
   const n=e.shiftKey?10:1,p=line[part]
   const dx=e.key==='ArrowLeft'?-n:e.key==='ArrowRight'?n:0
   const dy=e.key==='ArrowUp'?-n:e.key==='ArrowDown'?n:0
   const next:Line={...line,[part]:[clamp(p[0]+dx/v.videoWidth),clamp(p[1]+dy/v.videoHeight)]}
   if(valid(next)){props.onLine(next);props.onCommit(next)}
 }
 function regionBetween(a:Point,b:Point):FocusRegion{return [Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.max(a[0],b[0]),Math.max(a[1],b[1])]}
 function startFocus(e:PointerEvent<HTMLDivElement>){
   if(locked||!props.editingFocus)return
   e.preventDefault();videoRef.current?.pause();focusDrag.current=getPoint(e);setDraftFocus(null);e.currentTarget.setPointerCapture(e.pointerId)
 }
 function moveFocus(e:PointerEvent<HTMLDivElement>){
   if(focusDrag.current)setDraftFocus(regionBetween(focusDrag.current,getPoint(e)))
 }
 function endFocus(e:PointerEvent<HTMLDivElement>){
   if(!focusDrag.current)return
   const region=regionBetween(focusDrag.current,getPoint(e))
   focusDrag.current=null;setDraftFocus(null)
   if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId)
   props.onFocus(region)
 }
 const displayedFocus=props.editingFocus?(draftFocus??props.focusRegion):props.focusRegion
 function selectPerson(e:PointerEvent<HTMLCanvasElement>){
   if(locked)return
   const [x,y]=getPoint(e),v=videoRef.current,frame=frameAt(props.frames,drawnTime.current)
   if(!v||!frame)return
   const px=x*v.videoWidth,py=y*v.videoHeight
   const candidates=frame.people.filter(p=>px>=p.xyxy[0]&&px<=p.xyxy[2]&&py>=p.xyxy[1]&&py<=p.xyxy[3]).sort((a,b)=>(a.xyxy[2]-a.xyxy[0])*(a.xyxy[3]-a.xyxy[1])-(b.xyxy[2]-b.xyxy[0])*(b.xyxy[3]-b.xyxy[1]))
   props.onSelect(candidates[0]?.track_id??null)
 }
 const dx=(line.end[0]-line.start[0])*size.w,dy=(line.end[1]-line.start[1])*size.h
 const lineStyle:CSSProperties={left:`${line.start[0]*100}%`,top:`${line.start[1]*100}%`,width:Math.hypot(dx,dy),transform:`translateY(-50%) rotate(${Math.atan2(dy,dx)}rad)`}
 return <div className="video-fit" style={{'--video-ratio':aspect} as CSSProperties}>
   <div ref={stage} className="video-stage" style={{aspectRatio:aspect}}>
     <video ref={videoRef} src={url} preload="auto" playsInline onLoadedMetadata={e=>{const v=e.currentTarget;setAspect(v.videoWidth/v.videoHeight||16/9);setDims({w:v.videoWidth,h:v.videoHeight});props.onReady(v)}} onError={props.onError}/>
     <canvas ref={canvas} className="video-canvas" onPointerDown={selectPerson} aria-label="Person tracking and counting boundary overlay"/>
     {displayedFocus&&<div className="focus-region" style={{left:displayedFocus[0]*100+'%',top:displayedFocus[1]*100+'%',width:(displayedFocus[2]-displayedFocus[0])*100+'%',height:(displayedFocus[3]-displayedFocus[1])*100+'%'}}><span>Focus region</span></div>}
     {!locked&&props.editingFocus&&<div className="focus-draw" onPointerDown={startFocus} onPointerMove={moveFocus} onPointerUp={endFocus} onPointerCancel={()=>{focusDrag.current=null;setDraftFocus(null)}} aria-label="Drag a rectangle around distant people"/>}
     {!locked&&!props.editingFocus&&<><div className="line-hit" style={lineStyle} onPointerDown={e=>startDrag(e,'line')} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}/>
     {(['start','end'] as const).map(part=><button key={part} className="line-handle" style={{left:`${line[part][0]*100}%`,top:`${line[part][1]*100}%`}} aria-label={`Counting line ${part} point. Use arrow keys to move.`} onPointerDown={e=>startDrag(e,part)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onKeyDown={e=>keyHandle(e,part)}/>)}</>}
   </div>
 </div>
}
