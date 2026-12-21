import type { Progress } from '../types'
import { timecode } from '../lib/geometry'
export function ProcessingOverlay({progress,onCancel}:{progress:Progress;onCancel:()=>void}){
 return <div className="processing-overlay" role="status" aria-live="polite">
   <div className="processing-card">
     <div className="processing-heading"><span>{progress.stage}</span><strong className="mono">{progress.percent===null?'—':Math.round(progress.percent)+'%'}</strong></div>
     <progress max={100} value={progress.percent===null?undefined:progress.percent} aria-label={progress.stage}/>
     <div className="processing-facts mono"><span>{progress.total>0?`${progress.processed} / ${progress.total} frames`:'Please wait'}</span><span>{progress.elapsed!==undefined?`${timecode(progress.elapsed)} elapsed`:''}</span></div>
     <div className="processing-footer"><span>{progress.elapsed!==undefined&&progress.total>progress.processed&&progress.processed>5?'Est. '+timecode(progress.elapsed*(progress.total-progress.processed)/progress.processed)+' remaining':'Counting line locked'}</span><button className="button secondary" onClick={onCancel}>Cancel</button></div>
   </div>
 </div>
}
