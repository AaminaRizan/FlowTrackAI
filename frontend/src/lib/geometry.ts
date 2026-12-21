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

// Display-only heading: which side of the line a person is walking towards,
// from their counting anchor over the last ~0.5 s. Never used for counting.
// Hysteresis (start at `enter`, keep until below `enter/2`) stops flicker.
export type HeadingIndex = Map<number, Map<number, Direction>>
export function indexHeadings(frames: Frame[], line: Line, width: number, height: number, windowSeconds = 0.5): HeadingIndex {
  const out: HeadingIndex = new Map()
  if (!frames.length || !width || !height) return out
  const { normal } = pixelLine(line, width, height)
  type Obs = { frame: number; t: number; x: number; y: number; h: number }
  const tracks = new Map<number, Obs[]>()
  for (const f of frames) for (const p of f.people) {
    const a = p.counting?.anchor ?? p.anchor
    const list = tracks.get(p.track_id) ?? []
    list.push({ frame: f.frame_index, t: f.timestamp, x: a[0], y: a[1], h: p.xyxy[3] - p.xyxy[1] })
    tracks.set(p.track_id, list)
  }
  for (const [id, obs] of tracks) {
    let j = 0, prev: Direction | null = null
    for (let k = 0; k < obs.length; k++) {
      while (obs[k].t - obs[j].t > windowSeconds) j++
      const o = obs[k], s = obs[j]
      let heading: Direction | null = prev
      if (o.t - s.t >= 0.15) {
        const along = (o.x - s.x) * normal[0] + (o.y - s.y) * normal[1]
        const enter = Math.max(4, 0.05 * o.h)
        if (Math.abs(along) >= enter) heading = along > 0 ? 'IN' : 'OUT'
        else if (Math.abs(along) < enter / 2) heading = null
      }
      prev = heading
      if (heading) {
        let m = out.get(o.frame)
        if (!m) { m = new Map(); out.set(o.frame, m) }
        m.set(id, heading)
      }
    }
  }
  return out
}
