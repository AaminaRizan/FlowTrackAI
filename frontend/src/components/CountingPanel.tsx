import { UserRound } from 'lucide-react'
import type { Counts, Crossing, Person, Annotation } from '../types'
import {timecode} from '../lib/geometry'
export function CountingPanel({inLabel,outLabel,current,totals,selected,person,events,firstSeen,onClear,stale,visual}:{inLabel:string;outLabel:string;current:Counts|null;totals:Counts|null;selected:number|null;person:Person|undefined;events:Crossing[];firstSeen:number|undefined;onClear:()=>void;stale:boolean;visual?:Annotation}){
 return <>
 <section className="panel count-panel">
   <div className="panel-heading"><h2>Crossing count</h2><span className={'micro '+(stale?'warn':'')}>{stale?'Old line':'At playhead'}</span></div>
   <div className="counter-grid">
   {(['in','out'] as const).map(key=><div className={'counter '+key} key={key}>
     <div className="counter-label"><i className={'track-swatch '+key} aria-hidden="true"/> {key.toUpperCase()}<span className="counter-direction">{key==='in'?inLabel:outLabel}</span></div>
     <div className={'counter-number mono'+(current===null?' empty':'')}>{current===null?'--':String(current[key]).padStart(2,'0')}</div>
     <div className="counter-caption"><span>Total</span><strong className="mono">{totals===null?'—':totals[key]}</strong></div>
   </div>)}
   </div>
   <p className="hint count-help">Counts at the current playhead. Totals cover the entire clip.</p>
 </section>
 {selected!==null&&<section className="panel subject-panel">
   <div className="panel-heading"><h2><UserRound size={14}/> Person #{selected}</h2><button className="text-button" onClick={onClear}>Clear</button></div>
   <div className="subject-info"><span>{person?'Detection confidence '+(person.confidence*100).toFixed(1)+'%':'Not visible at this time'}</span>{firstSeen!==undefined&&<span>First seen {timecode(firstSeen)}</span>}<span>{visual?.mask?'Body outline available':'No outline in this frame'} · {visual?.pose?.some(Boolean)?'Pose available':'No pose in this frame'}</span>{person?.counting&&<span className="mono">Distance {person.counting.signed_distance.toFixed(1)} px · side {person.counting.stable_side===0?"unknown":person.counting.stable_side>0?"+":"−"}{person.counting.pending_count>0?" · pending "+person.counting.pending_count:""}</span>}<span>{events.length} crossing{events.length===1?'':'s'} for this ID</span></div>
 </section>}
 </>
}
