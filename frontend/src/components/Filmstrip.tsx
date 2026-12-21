import type { Crossing } from '../types'
import { timecode } from '../lib/geometry'
export function Filmstrip({thumbs,duration,time,events,onSeek,disabled,onScrubStart,onScrubEnd,fps=30}:{thumbs:string[];duration:number;time:number;events:Crossing[];onSeek:(time:number)=>void;disabled:boolean;onScrubStart:()=>void;onScrubEnd:()=>void;fps?:number}){
 const ratio=duration>0?Math.max(0,Math.min(1,time/duration)):0
 return <section className={'filmstrip '+(disabled?'locked':'')} aria-label="Video timeline">
   <div className="timeline-scale">{[0,.25,.5,.75,1].map(x=><span key={x}>{timecode(duration*x)}</span>)}</div>
   <div className="markers">{events.map((e,i)=><button key={i} disabled={disabled} className={'marker '+e.direction.toLowerCase()} style={{left:`${Math.min(100,e.timestamp/duration*100)}%`}} title={`${e.direction} · ID ${e.track_id} · ${timecode(e.timestamp)}`} aria-label={`${e.direction}, person ${e.track_id}, ${timecode(e.timestamp)}`} onClick={()=>onSeek(Math.max(0,e.timestamp-.5))}>{e.direction==='IN'?'▲':'▼'}</button>)}</div>
   <div className="strip-body">
     <div className="thumbnail-row">{thumbs.length?thumbs.map((src,i)=><img key={i} className={i===Math.min(15,Math.floor(ratio*16))?"current-thumb":""} alt="" src={src}/>):<div className="strip-placeholder">Video timeline</div>}</div>
     <div className="playhead" style={{left:`${ratio*100}%`}} hidden={disabled}/>
     <input aria-label="Seek video" className="timeline-slider" type="range" min="0" max={duration||1} step=".001" value={Math.min(time,duration||1)} disabled={disabled} onPointerDown={onScrubStart} onPointerUp={onScrubEnd} onPointerCancel={onScrubEnd} onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();onSeek(Math.max(0,Math.min(duration,time+(e.key==='ArrowRight'?1:-1)*(e.shiftKey?1:1/fps))))}}} onChange={e=>onSeek(Number(e.target.value))}/>
   </div>
 </section>
}
