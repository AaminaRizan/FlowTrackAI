import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import type { CSSProperties, PointerEvent, KeyboardEvent, RefObject } from 'react'
import type { Frame, Line, Point, Annotation, FocusRegion, Crossing } from '../types'
import { clamp,frameAt,pixelLine,indexCrossings,crossingDirectionAt } from '../lib/geometry'

type Props={
 url:string;videoRef:RefObject<HTMLVideoElement|null>;line:Line;frames:Frame[];crossings:readonly Crossing[];selected:number|null;
 showBoxes:boolean;showIds:boolean;showAnchors:boolean;showCandidates:boolean;showMasks:boolean;showPose:boolean;overlays:Record<number,Annotation[]>;locked:boolean;
 onReady:(video:HTMLVideoElement)=>void;onError:()=>void;onTime:(time:number)=>void;
 onPlaying:(playing:boolean)=>void;onLine:(line:Line)=>void;onCommit:(line:Line)=>void;onSelect:(id:number|null)=>void;
 focusRegion:FocusRegion|null;editingFocus:boolean;onFocus:(region:FocusRegion)=>void;
}
export function VideoStage(props:Props){
 const {url,videoRef,line,locked}=props
 const stage=useRef<HTMLDivElement>(null),canvas=useRef<HTMLCanvasElement>(null)
 const latest=useRef(props)
 const directionIndex=useMemo(()=>indexCrossings(props.crossings),[props.crossings])
 const latestIndex=useRef(directionIndex)
 useLayoutEffect(()=>{latest.current=props;latestIndex.current=directionIndex})
 const [aspect,setAspect]=useState(16/9)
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
     const groups:[string,number[][]][]=[['#e1e6e7',[[5,6],[5,11],[6,12],[11,12]]],['#a6cda4',[[5,7],[7,9],[11,13],[13,15]]],['#bca3ca',[[6,8],[8,10],[12,14],[14,16]]]]
     ctx.lineCap='round'
     for(const [color,edges] of groups){
       ctx.strokeStyle=color;ctx.lineWidth=2
       for(const [i,j] of edges){const a=kp[i],b=kp[j];if(a&&b){ctx.beginPath();ctx.moveTo(a[0]*sx,a[1]*sy);ctx.lineTo(b[0]*sx,b[1]*sy);ctx.stroke()}}
     }
     for(const q of kp){if(q){ctx.fillStyle='#f6f8fa';ctx.beginPath();ctx.arc(q[0]*sx,q[1]*sy,2,0,Math.PI*2);ctx.fill()}}
   }
   if(p.showCandidates&&frame?.candidates)for(const candidate of frame.candidates){
     const [x1,y1,x2,y2]=candidate.xyxy
     ctx.setLineDash([5,4]);ctx.strokeStyle='rgba(210,224,231,.65)';ctx.lineWidth=1
     ctx.strokeRect(x1*sx,y1*sy,(x2-x1)*sx,(y2-y1)*sy);ctx.setLineDash([])
     if(p.showIds){ctx.font='9px "JetBrains Mono", monospace';ctx.fillStyle='rgba(12,18,23,.85)';ctx.fillRect(x1*sx,y1*sy,42,13);ctx.fillStyle='#dce6eb';ctx.fillText('?',x1*sx+3,y1*sy+10);ctx.fillText(Math.round(candidate.confidence*100)+'%',x1*sx+13,y1*sy+10)}
   }
   if(frame) for(const person of frame.people){
     const [a,b,d,e]=person.xyxy
     const x=a*sx,y=b*sy,bw=(d-a)*sx,bh=(e-b)*sy
     const selected=p.selected===person.track_id
     const direction=crossingDirectionAt(latestIndex.current,person.track_id,frame.timestamp)
     // Keep the established ice/amber palette reserved for confirmed events.
     const color=direction==='IN'?'#A8D4EE':direction==='OUT'?'#E5BA79':'#e7f1f7'
     if(p.showBoxes||selected){
       // Dark backing improves contrast against bright footage. A separate
       // white outline marks selection without hiding the crossing direction.
       if(selected){ctx.strokeStyle='#ffffff';ctx.lineWidth=1.5;ctx.strokeRect(x-2,y-2,bw+4,bh+4)}
       ctx.strokeStyle='rgba(10,15,18,.65)';ctx.lineWidth=direction?4:2.5;ctx.strokeRect(x,y,bw,bh)
       ctx.strokeStyle=direction||selected?color:'rgba(231,241,247,.85)'
       ctx.lineWidth=selected?2.5:direction?2:1.2
       ctx.strokeRect(x,y,bw,bh)
       if(selected&&!p.showMasks){ctx.fillStyle='rgba(255,255,255,.08)';ctx.fillRect(x,y,bw,bh)}
     }
     if(p.showIds||selected){
       ctx.font='10px "JetBrains Mono", monospace'
       // Text provides a redundant direction cue for accessibility.
       const label='#'+person.track_id+(direction?' '+direction:''),tw=ctx.measureText(label).width+8
       ctx.fillStyle='rgba(12,18,23,.90)'
       ctx.fillRect(x,y,tw,16)
       ctx.fillStyle=color
       ctx.fillText(label,x+4,y+11)
     }
     if(p.showAnchors){
       const anchor=person.counting?.anchor??person.anchor
       ctx.beginPath();ctx.arc(anchor[0]*sx,anchor[1]*sy,3.5,0,Math.PI*2);ctx.fillStyle='#fff';ctx.fill()
       if(person.counting){
         ctx.beginPath();ctx.arc(person.anchor[0]*sx,person.anchor[1]*sy,2,0,Math.PI*2);ctx.strokeStyle='#d1e2ed';ctx.lineWidth=1;ctx.stroke()
       }
     }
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
       ctx.lineWidth=2;ctx.strokeStyle='#f0f4f7';ctx.stroke()
     }
   }
   const {a,b,normal}=pixelLine(p.line,v.videoWidth,v.videoHeight)
   const ax=a[0]*sx,ay=a[1]*sy,bx=b[0]*sx,by=b[1]*sy
   const mx=(ax+bx)/2,my=(ay+by)/2
   const nx=normal[0],ny=normal[1]
   if(p.showAnchors){
     const dx=normal[0]*p.line.band*sx,dy=normal[1]*p.line.band*sy
     ctx.fillStyle='rgba(255,255,255,.10)';ctx.beginPath();ctx.moveTo(ax+dx,ay+dy);ctx.lineTo(bx+dx,by+dy);ctx.lineTo(bx-dx,by-dy);ctx.lineTo(ax-dx,ay-dy);ctx.closePath();ctx.fill()
   }
   ctx.beginPath();ctx.moveTo(ax,ay);ctx.lineTo(bx,by);ctx.lineWidth=5;ctx.strokeStyle='rgba(0,0,0,.8)';ctx.stroke()
   ctx.lineWidth=2;ctx.strokeStyle='#f4f5f5';ctx.stroke()
   const arrow=(direction:number,label:string,color:string)=>{
     const x=mx+nx*direction*36,y=my+ny*direction*36
     const startX=mx+nx*direction*7,startY=my+ny*direction*7
     ctx.beginPath();ctx.moveTo(startX,startY);ctx.lineTo(x,y);ctx.strokeStyle='#10171d';ctx.lineWidth=5;ctx.stroke();ctx.strokeStyle=color;ctx.lineWidth=2;ctx.stroke()
     ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x-nx*direction*8-ny*5,y-ny*direction*8+nx*5);ctx.moveTo(x,y);ctx.lineTo(x-nx*direction*8+ny*5,y-ny*direction*8-nx*5);ctx.stroke()
     ctx.font='bold 11px Inter, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle'
     const tx=x+nx*direction*15,ty=y+ny*direction*15
     ctx.fillStyle='rgba(10,15,18,.85)';ctx.fillRect(tx-17,ty-9,34,18);ctx.fillStyle=color;ctx.fillText(label,tx,ty)
     ctx.textAlign='start';ctx.textBaseline='alphabetic'
   }
   arrow(1,'IN','#A8D4EE');arrow(-1,'OUT','#E5BA79')
 },[videoRef])

 useLayoutEffect(()=>{
   const el=stage.current;if(!el)return
   const ro=new ResizeObserver(()=>{setSize({w:el.clientWidth,h:el.clientHeight});draw(drawnTime.current)})
   ro.observe(el);return()=>ro.disconnect()
 },[draw])
 useEffect(()=>{draw(drawnTime.current)},[line,props.frames,directionIndex,props.selected,props.showBoxes,props.showIds,props.showAnchors,props.showCandidates,props.showMasks,props.showPose,props.overlays,size,draw])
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
     <video ref={videoRef} src={url} preload="auto" playsInline onLoadedMetadata={e=>{const v=e.currentTarget;setAspect(v.videoWidth/v.videoHeight||16/9);props.onReady(v)}} onError={props.onError}/>
     <canvas ref={canvas} className="video-canvas" onPointerDown={selectPerson} aria-label="Person tracking and counting boundary overlay"/>
     {displayedFocus&&<div className="focus-region" style={{left:displayedFocus[0]*100+'%',top:displayedFocus[1]*100+'%',width:(displayedFocus[2]-displayedFocus[0])*100+'%',height:(displayedFocus[3]-displayedFocus[1])*100+'%'}}><span>Focus region</span></div>}
     {!locked&&props.editingFocus&&<div className="focus-draw" onPointerDown={startFocus} onPointerMove={moveFocus} onPointerUp={endFocus} onPointerCancel={()=>{focusDrag.current=null;setDraftFocus(null)}} aria-label="Drag a rectangle around distant people"/>}
     {!locked&&!props.editingFocus&&<><div className="line-hit" style={lineStyle} onPointerDown={e=>startDrag(e,'line')} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}/>
     {(['start','end'] as const).map(part=><button key={part} className="line-handle" style={{left:`${line[part][0]*100}%`,top:`${line[part][1]*100}%`}} aria-label={`Counting line ${part} point. Use arrow keys to move.`} onPointerDown={e=>startDrag(e,part)} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onKeyDown={e=>keyHandle(e,part)}/>)}</>}
   </div>
 </div>
}
