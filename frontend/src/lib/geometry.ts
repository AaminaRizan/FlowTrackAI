import type { Frame, Line, Point } from '../types'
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
