import type { Line, Metadata, RecountResult, Result, StreamRecord, Annotation, VisualKind, FocusRegion } from '../types'
export function formatError(body: string, status: number) {
  try {
    const value=JSON.parse(body)
    if(typeof value.detail==='string') return value.detail
  } catch { /* proxy or plain-text error */ }
  return status===429 ? 'Another video is being processed. Try again shortly.' : `Request failed (HTTP ${status}).`
}
function validResult(value: unknown): value is Result {
  if(!value || typeof value!=='object') return false
  const v=value as Result
  return v.status==='completed' && !!v.metadata && Number.isFinite(v.metadata.width) && Number.isFinite(v.metadata.height) && Array.isArray(v.frames) && v.frames.length>0 && Array.isArray(v.events) && !!v.counts && !!v.statistics
}
export function startProcessing(file: File, line: Line, model: string, options:{confidence:number;visuals:VisualKind[];focusRegion:FocusRegion|null;trackActivation:number}, onUpload: (percent: number|null)=>void, onRecord: (message: StreamRecord)=>void, signal: AbortSignal): Promise<Result> {
  return new Promise((resolve,reject)=>{
    const xhr=new XMLHttpRequest()
    let offset=0, buffer='', terminal=false
    const overlays:Record<number,Annotation[]>={}
    const thumbnails:Record<number,string>={}
    const finish=(error?: Error, result?: Result)=>{
      if(terminal) return
      terminal=true
      signal.removeEventListener('abort',cancel)
      if(error) {reject(error); xhr.abort()} else if(result) resolve(result)
    }
    const cancel=()=>{finish(new DOMException('Processing cancelled','AbortError'))}
    if(signal.aborted){cancel();return}
    signal.addEventListener('abort',cancel,{once:true})
    function parseLine(raw: string) {
      if(terminal || !raw.trim()) return
      const message=JSON.parse(raw) as StreamRecord
      if(!message || typeof message.type!=='string') throw new Error('Invalid server message.')
      switch(message.type){
        case 'result':
          if(!validResult(message.data)) throw new Error('Invalid analysis result.')
          onRecord(message)
          const completeThumbs=Array.from({length:16},(_,i)=>thumbnails[i])
          finish(undefined,{...message.data,overlays,thumbnails:completeThumbs.every(Boolean)?completeThumbs:undefined})
          break
        case 'thumbnail':if(Number.isInteger(message.index)&&message.index>=0&&message.index<16)thumbnails[message.index]='data:image/jpeg;base64,'+message.data;break
        case 'annotations':for(const f of message.frames)overlays[f.frame_index]=f.people;break
        case 'error': finish(new Error(message.message || 'Video processing failed.'));break
        case 'cancelled': finish(new DOMException('Processing cancelled','AbortError'));break
        case 'status':case 'progress':case 'heartbeat':onRecord(message);break
        default: throw new Error('Unsupported server message.')
      }
    }
    function consume(final=false){
      if(terminal || xhr.status<200 || xhr.status>=300) return
      buffer+=xhr.responseText.slice(offset)
      offset=xhr.responseText.length
      let newline=buffer.indexOf('\n')
      while(newline!==-1 && !terminal){
        const line=buffer.slice(0,newline)
        buffer=buffer.slice(newline+1)
        parseLine(line)
        newline=buffer.indexOf('\n')
      }
      if(final && !terminal && buffer.trim()) parseLine(buffer)
    }
    xhr.open('POST','/api/process')
    xhr.upload.onprogress=e=>onUpload(e.lengthComputable ? e.loaded/e.total*100 : null)
    xhr.upload.onload=()=>onUpload(100)
    xhr.onprogress=()=>{try{consume()}catch(e){finish(e instanceof Error?e:new Error('Invalid response.'))}}
    xhr.onload=()=>{
      if(terminal)return
      if(xhr.status<200 || xhr.status>=300){finish(new Error(formatError(xhr.responseText,xhr.status)));return}
      try{consume(true);if(!terminal)finish(new Error('Connection lost during processing. No completed result was received.'))}catch(e){finish(e instanceof Error?e:new Error('Invalid response.'))}
    }
    xhr.onerror=()=>finish(new Error('Could not reach the analysis server.'))
    xhr.ontimeout=()=>finish(new Error('Processing request timed out.'))
    xhr.onabort=()=>finish(new DOMException('Processing cancelled','AbortError'))
    const data=new FormData()
    data.append('video',file)
    data.append('model',model)
    data.append('confidence',String(options.confidence))
    if(options.focusRegion) data.append('focus_region',JSON.stringify(options.focusRegion))
    data.append('track_activation',String(options.trackActivation))
    data.append('masks',String(options.visuals.includes('mask')))
    data.append('pose',String(options.visuals.includes('pose')))
    Object.entries({x1:line.start[0],y1:line.start[1],x2:line.end[0],y2:line.end[1],band:line.band,entry_side:line.entry_side,counter_profile:line.counter_profile,anchor_mode:line.anchor_mode}).forEach(([k,v])=>data.append(k,String(v)))
    xhr.send(data)
  })
}
export async function recount(result: Result,line: Line,signal:AbortSignal,maxBytes=32*1024*1024):Promise<RecountResult>{
  const {width,height}=result.metadata
  const body=JSON.stringify({width,height,x1:line.start[0],y1:line.start[1],x2:line.end[0],y2:line.end[1],band:line.band,entry_side:line.entry_side,counter_profile:line.counter_profile,anchor_mode:line.anchor_mode,frames:result.frames.map(({frame_index,timestamp,people})=>({frame_index,timestamp,people:people.map(({track_id,xyxy,confidence,anchor})=>({track_id,xyxy,confidence,anchor}))}))})
  if(new Blob([body]).size>maxBytes)throw new Error('Tracking data exceeds the recount limit. Analyse again with the new line.')
  const response=await fetch('/api/recount',{method:'POST',headers:{'Content-Type':'application/json'},body,signal})
  if(!response.ok)throw new Error(formatError(await response.text(),response.status))
  const data=await response.json() as RecountResult
  if(data.status!=='completed'||!Array.isArray(data.frames)||!Array.isArray(data.events)||!data.counts)throw new Error('Invalid recount response.')
  return data
}
export function verifyDimensions(metadata:Metadata,video:HTMLVideoElement){
  if(metadata.width!==video.videoWidth || metadata.height!==video.videoHeight)throw new Error('Video orientation or dimensions do not match the decoded frames. Export the clip as an upright H.264 MP4 and try again.')
}
