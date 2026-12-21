import { ChevronDown, Download, RotateCcw, X } from 'lucide-react'
import type { ManualEvent, Direction } from '../types'
import { timecode } from '../lib/geometry'

type Props={
 active:boolean;onToggle:()=>void;enabled:boolean;time:number;events:ManualEvent[];
 canMark:boolean;boundaryChanged:boolean;reviewed:boolean;onReviewed:(value:boolean)=>void;
 onMark:(direction:Direction)=>void;onRemove:(id:number)=>void;onClear:()=>void;
 onExport:()=>void;onSeek:(time:number)=>void;
}
export function GroundTruthPanel(p:Props){
 const inCount=p.events.filter(e=>e.direction==='IN').length
 return <section className="panel ground-truth">
  <button className="manual-toggle" disabled={!p.enabled} onClick={p.onToggle} aria-expanded={p.active}>
    <span>Manual validation{p.events.length>0?' ('+p.events.length+')':''}</span><ChevronDown size={16} style={{transform:p.active?'rotate(180deg)':undefined}}/>
  </button>
  {p.active&&<div className="manual-content">
    <p className="hint">Predictions are hidden. Set the boundary, then review the whole clip. Mark each completed crossing by a real person, not each detection.</p>
    {p.boundaryChanged&&<p className="manual-warning">Boundary or direction changed. Reset the manual labels or restore the original boundary before continuing.</p>}
    <div className="manual-count-grid"><div className="manual-in">IN <strong className="mono">{inCount}</strong></div><div className="manual-out">OUT <strong className="mono">{p.events.length-inCount}</strong></div></div>
    <div className="manual-time mono">Playhead {timecode(p.time)}</div>
    <div className="manual-count-grid">
      <button className="button secondary manual-in" disabled={!p.canMark} onClick={()=>p.onMark('IN')}>+ Mark IN</button>
      <button className="button secondary manual-out" disabled={!p.canMark} onClick={()=>p.onMark('OUT')}>+ Mark OUT</button>
    </div>
    <div className="manual-events">
    {p.events.map(e=><div key={e.id} className="manual-event">
     <button className="text-button mono" onClick={()=>p.onSeek(e.timestamp)}>{timecode(e.timestamp)} · {e.direction}</button>
     <button className="icon-button" aria-label={'Remove '+e.direction+' at '+timecode(e.timestamp)} onClick={()=>p.onRemove(e.id)}><X size={13}/></button>
    </div>)}
    </div>
    <label className="manual-reviewed"><input type="checkbox" checked={p.reviewed} disabled={p.boundaryChanged} onChange={e=>p.onReviewed(e.target.checked)}/> Reviewed the entire clip</label>
    <button className="button primary full" disabled={!p.reviewed||p.boundaryChanged||!p.enabled} onClick={p.onExport}><Download size={14}/> Save ground truth</button>
    <button className="text-button" disabled={!p.events.length&&!p.reviewed} onClick={p.onClear}><RotateCcw size={12}/> Clear labels</button>
  </div>}
 </section>
}
