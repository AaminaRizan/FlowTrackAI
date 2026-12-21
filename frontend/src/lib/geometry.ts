import type { Crossing, Direction, Frame, Line, Point } from '../types'
export const clamp=(value:number,min=0,max=1)=>Math.min(max,Math.max(min,value))
export function frameAt(frames: Frame[],time:number):Frame|undefined{
  let lo=0,hi=frames.length-1,best=-1
  while(lo<=hi){const mid=(lo+hi)>>1;if(frames[mid].timestamp<=time+0.000001){best=mid;lo=mid+1}else hi=mid-1}
  return best<0?undefined:frames[best]
}
export function pixelLine(line:Line,w:number,h:number){
  const a:Point=[line.start[0]*w,line.start[1]*h],b:Point=[line.end[0]*w,line.end[1]*h]
  const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy)||1
  return {a,b,normal:[-dy/len*line.entry_side,dx/len*line.entry_side] as Point}
}
export function timecode(t:number){
  const value=Math.max(0,Number.isFinite(t)?t:0)
  return `${String(Math.floor(value/60)).padStart(2,'0')}:${(value%60).toFixed(2).padStart(5,'0')}`
}

// Index confirmed events once per analysis/recount, not once per video frame.
export function indexCrossings(events: readonly Crossing[]): Map<number,Crossing[]> {
  const index=new Map<number,Crossing[]>()
  for(const event of events){
    const track=index.get(event.track_id)
    if(track)track.push(event)
    else index.set(event.track_id,[event])
  }
  for(const track of index.values())track.sort((a,b)=>a.timestamp-b.timestamp)
  return index
}

// Derive direction from the displayed frame's timestamp. This also works
// when seeking backwards, swapping IN/OUT, or changing the counting line.
export function crossingDirectionAt(index: ReadonlyMap<number,readonly Crossing[]>,trackId:number,time:number):Direction|null{
  const events=index.get(trackId)
  if(!events?.length)return null
  let lo=0,hi=events.length-1,best=-1
  while(lo<=hi){
    const mid=(lo+hi)>>1
    if(events[mid].timestamp<=time+0.000001){best=mid;lo=mid+1}else hi=mid-1
  }
  return best<0?null:events[best].direction
}

// Screen direction a person moves when crossing towards the given side.
// Image y grows downwards, so a normal with positive y means "down".
const ARROWS = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'] as const
const WORDS = ['right', 'down-right', 'down', 'down-left', 'left', 'up-left', 'up', 'up-right'] as const
export function entryDirection(line: Line, width: number, height: number, side: 1 | -1 = line.entry_side) {
  const { normal } = pixelLine({ ...line, entry_side: side }, width, height)
  const index = ((Math.round(Math.atan2(normal[1], normal[0]) / (Math.PI / 4)) % 8) + 8) % 8
  return { arrow: ARROWS[index], word: WORDS[index] }
}
