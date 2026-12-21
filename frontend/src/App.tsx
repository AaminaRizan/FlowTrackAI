import {useCallback,useEffect,useMemo,useRef,useState} from 'react'
import type {ChangeEvent, DragEvent} from 'react'
import {ScanLine, Upload, Play, Pause, SkipBack, SkipForward, ChevronDown, AlertCircle, CheckCircle2, Maximize, Volume2, VolumeX, FileVideo, X, PersonStanding, Scan, Box, CircleDot, SlidersHorizontal} from 'lucide-react'
import {DEFAULT_LINE,DEFAULT_LIMITS} from './types'
import type {Line, Progress, Result, Limits, VisualKind, VisualAvailability, Boundary, ManualEvent, Direction, CounterProfile, AnchorMode, FocusRegion} from './types'
import {startProcessing,recount,verifyDimensions} from './lib/api'
import {frameAt,timecode,clamp,entryDirection} from './lib/geometry'
import {VideoStage} from './components/VideoStage'
import {Filmstrip} from './components/Filmstrip'
import {ProcessingOverlay} from './components/ProcessingOverlay'
import {CountingPanel} from './components/CountingPanel'
import {GroundTruthPanel} from './components/GroundTruthPanel'
import {LineControls} from './components/LineControls'
import {useFilmstrip} from './hooks/useFilmstrip'
import {describeUnplayable,isMp4Container} from './lib/fileCheck'
import './App.css'

type Phase='empty'|'preview'|'processing'|'complete'
const NO_CROSSINGS: readonly import('./types').Crossing[]=[]
const INITIAL_PROGRESS:Progress={stage:'Uploading video',percent:null,processed:0,total:0}
function sameLine(a:Line,b:Line){return JSON.stringify(a)===JSON.stringify(b)}
function boundaryOf(line:Line):Boundary{return {start:[...line.start],end:[...line.end],entry_side:line.entry_side}}
function downloadJSON(name:string,data:unknown){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
export default function App(){
 const [file,setFile]=useState<File|null>(null),[url,setUrl]=useState<string|null>(null)
 const [duration,setDuration]=useState(0),[dimensions,setDimensions]=useState<{width:number;height:number}|null>(null)
 const [phase,setPhase]=useState<Phase>('empty'),[line,setLine]=useState<Line>(DEFAULT_LINE)
 const [result,setResult]=useState<Result|null>(null),[analyzedLine,setAnalyzedLine]=useState<Line|null>(null)
 const [model,setModel]=useState('yolo26n_960'),[error,setError]=useState('')
 const [focusRegion,setFocusRegion]=useState<FocusRegion|null>(null),[editingFocus,setEditingFocus]=useState(false)
 const [trackActivation,setTrackActivation]=useState(.25)
 const [engineVersion,setEngineVersion]=useState<string|null>(null)
 const [sourceUrl,setSourceUrl]=useState("")
 const [confidence,setConfidence]=useState(.15),[visuals,setVisuals]=useState<VisualKind[]>([])
 const [available,setAvailable]=useState<VisualAvailability>({mask:false,pose:false})
 const visualInit=useRef(false)
 const [limits,setLimits]=useState<Limits>(DEFAULT_LIMITS)
 const [showCandidates,setShowCandidates]=useState(true),[showMasks,setShowMasks]=useState(true),[showPose,setShowPose]=useState(true)
 const [progress,setProgress]=useState<Progress>(INITIAL_PROGRESS)
 const [server,setServer]=useState<'checking'|'online'|'offline'|'busy'>('checking')
 const [recounting,setRecounting]=useState(false),[recountSeconds,setRecountSeconds]=useState<number|undefined>()
 const [time,setTime]=useState(0),[playing,setPlaying]=useState(false),[muted,setMuted]=useState(true),[speed,setSpeed]=useState(1)
 const [selected,setSelected]=useState<number|null>(null),[boxes,setBoxes]=useState(true),[ids,setIds]=useState(true),[anchors,setAnchors]=useState(false)
 const [dragging,setDragging]=useState(false)
 const [manualMode,setManualMode]=useState(false),[manualEvents,setManualEvents]=useState<ManualEvent[]>([])
 const [manualBoundary,setManualBoundary]=useState<Boundary|null>(null),[manualReviewed,setManualReviewed]=useState(false)
 const manualId=useRef(0),fileRef=useRef<File|null>(null)
 const manualBoundaryChanged=!!manualBoundary&&JSON.stringify(manualBoundary)!==JSON.stringify(boundaryOf(line))
 const input=useRef<HTMLInputElement>(null),videoRef=useRef<HTMLVideoElement>(null),workspace=useRef<HTMLDivElement>(null)
 const job=useRef<AbortController|null>(null),recountJob=useRef<AbortController|null>(null),sequence=useRef(0)
 const queuedSeek=useRef<number|null>(null),resumeAfterScrub=useRef(false)
 const isProcessing=phase==='processing'
 const stale=!!result&&!!analyzedLine&&!sameLine(line,analyzedLine)
 const thumbs=useFilmstrip(url,duration)
 const currentFrame=result?frameAt(result.frames,time):undefined
 const filteredEvents=result?(selected===null?result.events:result.events.filter(e=>e.track_id===selected)):[]
 const subject=selected===null?undefined:currentFrame?.people.find(p=>p.track_id===selected)
 const firstSeen=useMemo(()=>selected===null?undefined:result?.frames.find(f=>f.people.some(p=>p.track_id===selected))?.timestamp,[selected,result])
 const currentCounts=result?(currentFrame?.counts??{in:0,out:0}):null
 const totals=result?.counts??null
 const analysisChanged=!!result&&(result.model!==model||Math.abs((result.confidence??confidence)-confidence)>1e-6||JSON.stringify(result.visuals??[])!==JSON.stringify(visuals)||JSON.stringify(result.focus_region??null)!==JSON.stringify(focusRegion)||Math.abs((result.track_activation??.35)-trackActivation)>1e-6)
 const chosenVisual=currentFrame&&selected!==null?result?.overlays?.[currentFrame.frame_index]?.find(a=>a.track_id===selected):undefined
 const durationLabel=limits.max_duration>0?(limits.max_duration/60).toFixed(1).replace(/\.0$/,'')+' min':'No fixed duration'
 const frameW=dimensions?.width??1280,frameH=dimensions?.height??720
 const tooLarge=(w:number,h:number)=>Math.max(w,h)>limits.max_width||Math.min(w,h)>limits.max_height
 const resolutionLabel=`${limits.max_height}p`
 const inDir=entryDirection(line,frameW,frameH,line.entry_side),outDir=entryDirection(line,frameW,frameH,line.entry_side===1?-1:1)
 const defaultLine=sameLine({...line,band:DEFAULT_LINE.band,counter_profile:DEFAULT_LINE.counter_profile,anchor_mode:DEFAULT_LINE.anchor_mode,entry_side:DEFAULT_LINE.entry_side},DEFAULT_LINE)
 function applyLine(next:Line){videoRef.current?.pause();updateLine(next);void commitLine(next)}
 const toggleVisual=(kind:VisualKind)=>setVisuals(old=>old.includes(kind)?old.filter(k=>k!==kind):(['mask','pose'] as VisualKind[]).filter(k=>k===kind||old.includes(k)))


 useEffect(()=>{
   let active=true;const controller=new AbortController()
   async function check(){
     try{const r=await fetch('/api/health',{signal:controller.signal});if(!r.ok)throw Error();const d=await r.json();if(active)setEngineVersion(d.version??'legacy');if(active)setServer(d.status==='healthy'?(d.busy?'busy':'online'):'offline');const config=await fetch('/api/models',{signal:controller.signal});if(config.ok){const modelConfig=await config.json();if(active){if(typeof modelConfig.source_url==="string"&&modelConfig.source_url.startsWith("https://github.com/"))setSourceUrl(modelConfig.source_url);if(modelConfig.limits)setLimits(modelConfig.limits);if(modelConfig.visuals){setAvailable(modelConfig.visuals);if(!visualInit.current){visualInit.current=true;setVisuals([])}}}}}catch{if(active)setServer('offline')}
   }
   void check();const timer=window.setInterval(check,5000)
   return()=>{active=false;controller.abort();clearInterval(timer)}
 },[])
 useEffect(()=>()=>{if(url)URL.revokeObjectURL(url)},[url])
 useEffect(()=>()=>{job.current?.abort();recountJob.current?.abort()},[])
 useEffect(()=>{
   const handle=(e:KeyboardEvent)=>{
     if(e.key==='Escape'){setSelected(null);setEditingFocus(false)}
     if(e.code==='Space'&&!['INPUT','BUTTON','SELECT','TEXTAREA'].includes((e.target as HTMLElement)?.tagName||'')&&videoRef.current&&phase!=='processing'){
       e.preventDefault();const v=videoRef.current;if(v.paused){void v.play().catch(()=>setError('Unable to start playback.'))}else{v.pause()}
     }
   }
   window.addEventListener('keydown',handle);return()=>window.removeEventListener('keydown',handle)
 },[phase])
 useEffect(()=>{
   const video=videoRef.current;if(!video)return
   video.muted=muted;video.playbackRate=speed
   const afterSeek=()=>{const next=queuedSeek.current;queuedSeek.current=null;if(next!==null&&Math.abs(video.currentTime-next)>.005)video.currentTime=next}
   video.addEventListener('seeked',afterSeek);return()=>video.removeEventListener('seeked',afterSeek)
 },[url,muted,speed])

 function reset(){
   sequence.current++;job.current?.abort();job.current=null;recountJob.current?.abort();recountJob.current=null
   videoRef.current?.pause();queuedSeek.current=null;resumeAfterScrub.current=false
   setFocusRegion(null);setEditingFocus(false);setManualEvents([]);setManualBoundary(null);setManualReviewed(false);setManualMode(false);manualId.current=0;setResult(null);setAnalyzedLine(null);setRecounting(false);setRecountSeconds(undefined);setSelected(null);setTime(0);setPlaying(false);setError('');setLine(DEFAULT_LINE);setDimensions(null);setDuration(0)
 }
 async function selectFile(f:File|undefined){
   if(!f||isProcessing)return
   if(!f.name.toLowerCase().endsWith('.mp4')){setError('Choose an MP4 video file (.mp4).');return}
   if(!(await isMp4Container(f))){setError("This file isn't a valid MP4 video. Choose an .mp4 file exported from a camera or video editor.");return}
   if(f.size===0||f.size>limits.max_bytes){setError('Choose a non-empty MP4 no larger than '+Math.round(limits.max_bytes/1024/1024)+' MB.');return}
   reset();fileRef.current=f;setFile(f);setUrl(URL.createObjectURL(f));setPhase('preview')
 }
 function fileChanged(e:ChangeEvent<HTMLInputElement>){void selectFile(e.target.files?.[0]);e.target.value=''}
 function fileDropped(e:DragEvent){e.preventDefault();setDragging(false);void selectFile(e.dataTransfer.files[0])}
 function onReady(v:HTMLVideoElement){
   setDimensions({width:v.videoWidth,height:v.videoHeight});setDuration(v.duration)
   if(!Number.isFinite(v.duration)||(limits.max_duration>0&&v.duration>limits.max_duration+.05))setError('Video exceeds the configured '+limits.max_duration+' second limit.')
   else if(tooLarge(v.videoWidth,v.videoHeight))setError(`This video is ${v.videoWidth}×${v.videoHeight}. The maximum supported resolution is ${limits.max_width}×${limits.max_height} (${resolutionLabel}).`)
 }
 function clearVideo(){if(isProcessing)return;reset();fileRef.current=null;setFile(null);setUrl(null);setPhase('empty')}
 const validVideo=!!file&&!!dimensions&&Number.isFinite(duration)&&duration>0&&(limits.max_duration<=0||duration<=limits.max_duration+.05)&&!tooLarge(dimensions.width,dimensions.height)
 async function analyse(){
   if(!file||!validVideo||isProcessing||manualMode||editingFocus)return
   if(engineVersion!=='1.5.1'){setError('Restart the V5.1 backend before analysis.');return}
   const v=videoRef.current;if(!v)return
   v.pause();v.currentTime=0;setTime(0)
   sequence.current++;recountJob.current?.abort();setResult(null);setAnalyzedLine(null);setSelected(null);setRecounting(false);setRecountSeconds(undefined);setError('');setPhase('processing');setProgress(INITIAL_PROGRESS)
   const controller=new AbortController();job.current=controller
   const snapshot=line
   try{
     const received=await startProcessing(file,snapshot,model,{confidence,visuals,focusRegion,trackActivation},percent=>{
       if(job.current!==controller)return
       setProgress({stage:percent===100?'Checking video':'Uploading video',percent:percent===100?null:percent,processed:0,total:0})
     },message=>{
       if(job.current!==controller)return
       if(message.type==='status'){
         if(message.metadata)verifyDimensions(message.metadata,v)
         setProgress(p=>({...p,stage:message.status==='loading_model'?'Loading detection model':'Detecting and tracking people',percent:null,total:message.metadata?.total_frames??0,processed:0}))
       }
       if(message.type==='progress')setProgress(p=>({stage:'Detecting and tracking people',percent:message.progress,processed:message.processed_frames,total:message.total_frames,elapsed:message.elapsed_seconds??p.elapsed}))
     },controller.signal)
     if(job.current!==controller)return
     verifyDimensions(received.metadata,v)
     setResult(received);setAnalyzedLine(snapshot);setPhase('complete');setTime(0)
   }catch(e){
     if(job.current!==controller)return
     setPhase('preview');setError(e instanceof DOMException&&e.name==='AbortError'?'Analysis cancelled. You can count again.':e instanceof Error?e.message:'Analysis failed.')
   }finally{if(job.current===controller)job.current=null}
 }
 function updateLine(next:Line){
   setLine(next)
   if(manualBoundary&&JSON.stringify(manualBoundary)!==JSON.stringify(boundaryOf(next)))setManualReviewed(false)
   // In-flight recounts belong to the old geometry, even before drag ends.
   if(result){sequence.current++;recountJob.current?.abort();setRecounting(false)}
 }
 async function commitLine(next:Line){
   setLine(next)
   if(!result||isProcessing||manualMode||analyzedLine&&sameLine(next,analyzedLine))return
   videoRef.current?.pause()
   recountJob.current?.abort();const controller=new AbortController();recountJob.current=controller
   const request=++sequence.current
   setRecounting(true);setRecountSeconds(undefined);setError('')
   try{
     const data=await recount(result,next,controller.signal,limits.recount_bytes)
     if(request!==sequence.current)return
     setResult(old=>old?{...old,...data,frames:data.frames.map((f,i)=>({...f,candidates:old.frames[i]?.candidates,detection_summary:old.frames[i]?.detection_summary}))}:old);setAnalyzedLine(next);setRecountSeconds(data.processing_seconds)
   }catch(e){
     if(request===sequence.current&&!controller.signal.aborted)setError(`Recount failed: ${e instanceof Error?e.message:'Unknown error'} Previous counts are retained.`)
   }finally{if(request===sequence.current){setRecounting(false);recountJob.current=null}}
 }
 const seek=useCallback((target:number)=>{
   const v=videoRef.current;if(!v||!Number.isFinite(v.duration))return
   const t=clamp(target,0,v.duration)
   if(v.seeking)queuedSeek.current=t
   else if(Math.abs(v.currentTime-t)>.0005)v.currentTime=t
 },[])
 function togglePlay(){const v=videoRef.current;if(!v||isProcessing)return;if(v.paused){void v.play().catch(()=>setError('Unable to start playback.'))}else{v.pause()}}
 function step(delta:number){videoRef.current?.pause();seek((videoRef.current?.currentTime??time)+delta/(result?.metadata.fps||30))}
 function scrubStart(){resumeAfterScrub.current=!!videoRef.current&&!videoRef.current.paused;videoRef.current?.pause()}
 function scrubEnd(){if(resumeAfterScrub.current)void videoRef.current?.play().catch(()=>{});resumeAfterScrub.current=false}
 function exportEvents(){if(!result)return;const data='track_id,direction,timestamp_seconds\n'+filteredEvents.map(e=>`${e.track_id},${e.direction},${e.timestamp.toFixed(6)}`).join('\n');const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([data],{type:'text/csv'}));link.download='flowtrack-crossings.csv';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000)}
 function markManual(direction:Direction){
   if(!validVideo||manualBoundaryChanged||!manualMode)return
   const v=videoRef.current;if(!v)return
   if(v.seeking){setError('Wait for the frame to finish seeking, then mark the crossing.');return}
   v.pause()
   const t=Math.max(0,Math.min(duration,time))
   if(!manualBoundary)setManualBoundary(boundaryOf(line))
   const id=++manualId.current
   setManualEvents(old=>[...old,{id,timestamp:Number(t.toFixed(6)),direction}].sort((a,b)=>a.timestamp-b.timestamp||a.id-b.id))
   setManualReviewed(false)
 }
 function exportTruth(){
   if(!file||!dimensions||manualBoundaryChanged||!manualReviewed)return
   downloadJSON(file.name.replace(/\.mp4$/i,'')+'.ground-truth.json',{schema:'flowtrack-ground-truth-v1',source_name:file.name,width:dimensions.width,height:dimensions.height,duration,boundary:manualBoundary??boundaryOf(line),reviewed:true,events:manualEvents.map(({timestamp,direction})=>({timestamp,direction}))})
 }
 function exportTracks(){
   if(!file||!result||!analyzedLine||stale)return
   const data={...result,overlays:undefined,thumbnails:undefined}
   downloadJSON(file.name.replace(/\.mp4$/i,'')+'.tracks.json',{schema:'flowtrack-tracks-v1',source_name:file.name,analysis_line:analyzedLine,...data})
 }
 function commitFocus(region:FocusRegion){
   if(region[2]-region[0]<.08||region[3]-region[1]<.08||(region[2]-region[0])*(region[3]-region[1])>.9){setError('Draw a region at least 8% of frame width and height, smaller than the full frame.');return}
   setFocusRegion(region);setEditingFocus(false);setError('')
 }
 const videoError=()=>{setDimensions(null);const f=file;if(f)void describeUnplayable(f).then(message=>{if(f===fileRef.current)setError(message)})}
 return <div className="app-shell">
   <header className="topbar">
     <div className="brand"><span className="brand-mark" aria-hidden="true"/><h1>FlowTrack<span>AI</span></h1></div>
     <div className="top-file">{file?<><FileVideo size={13}/><strong title={file.name}>{file.name}</strong>{dimensions&&<><span className="sep">/</span><span>{dimensions.width}×{dimensions.height}</span></>}{Number.isFinite(duration)&&duration>0&&<><span className="sep">/</span><span>{timecode(duration)}</span></>}<button disabled={isProcessing} className="icon-button" onClick={clearVideo} aria-label="Remove video" title="Remove video"><X size={14}/></button></>:<span>No footage loaded</span>}</div>
     <div className="top-actions">{sourceUrl&&<a className="source-link" href={sourceUrl} target="_blank" rel="noopener noreferrer">Source</a>}<div className="engine-status"><span className={'status-dot '+server}/>{server==='online'?(engineVersion==='1.5.1'?'Engine ready · V5.1':'Engine ready · old backend'):server==='busy'?'Engine busy':server==='offline'?'Engine offline':'Connecting'}</div><button className="button primary" onClick={()=>input.current?.click()} disabled={isProcessing}><Upload size={14}/> {file?'New video':'Import video'}</button></div>
   </header>
   <input ref={input} type="file" accept="video/mp4,.mp4" hidden onChange={fileChanged}/>
   <main className="workspace" ref={workspace}>
    <div className="workspace-grid">
      <section className="video-area" aria-label="Video workspace">
        {(error||(engineVersion&&engineVersion!=='1.5.1'))&&<div className="alert-stack">
          {error&&<div className="alert" role="alert"><AlertCircle size={16}/><span>{error}</span><button className="icon-button" aria-label="Dismiss error" onClick={()=>setError('')}><X size={15}/></button></div>}
          {engineVersion&&engineVersion!=='1.5.1'&&<div className="alert" role="alert"><AlertCircle size={16}/><span>This backend is not V5.1. Stop the old server and restart it from the updated project.</span></div>}
        </div>}
        {file&&<div className="video-toolbar">
          <div className="layer-buttons" role="group" aria-label="Overlay layers">
            <button className={boxes?'layer active':'layer'} aria-pressed={boxes} onClick={()=>setBoxes(!boxes)}><Box size={13}/> Boxes</button>
            <button className={ids?'layer active':'layer'} aria-pressed={ids} onClick={()=>setIds(!ids)}># IDs</button>
            <button className={showCandidates?'layer active':'layer'} aria-pressed={showCandidates} onClick={()=>setShowCandidates(!showCandidates)}><CircleDot size={13}/> Candidates</button>
            <button className={showMasks?'layer active':'layer'} aria-pressed={showMasks} title={available.mask?"Toggle analyzed body silhouettes":"Optional segmentation model not installed"} disabled={!result?.visuals?.includes('mask')} onClick={()=>setShowMasks(!showMasks)}><Scan size={13}/> Outlines</button>
            <button className={showPose?'layer active':'layer'} aria-pressed={showPose} title={available.pose?"Toggle analyzed body joints":"Optional pose model not installed"} disabled={!result?.visuals?.includes('pose')} onClick={()=>setShowPose(!showPose)}><PersonStanding size={13}/> Joints</button>
          </div>
          <div className="toolbar-right">{result&&!manualMode&&!stale&&boxes&&<div className="tracking-legend" aria-label="Blue: crossed IN. Amber: crossed OUT. White: not crossed yet." title="A box turns blue or amber when that person's crossing is counted."><span><i className="track-swatch in"/> Crossed in</span><span><i className="track-swatch out"/> Crossed out</span><span><i className="track-swatch"/> Not crossed</span></div>}</div>
        </div>}
        {!url?<div className={'dropzone '+(dragging?'dragging':'')} onDragOver={e=>{e.preventDefault();setDragging(true)}} onDragLeave={()=>setDragging(false)} onDrop={fileDropped}>
          <div className="drop-frame"><Upload className="drop-icon" size={26} strokeWidth={1.4}/><h2>Drop a video to start</h2><p>MP4 · {durationLabel.trim()} · {Math.round(limits.max_bytes/1024/1024)} MB · up to {resolutionLabel}</p><button className="button primary" onClick={()=>input.current?.click()}>Choose video</button></div>
        </div>:<div className="stage-container">
          <VideoStage key={url} url={url} videoRef={videoRef} line={line} frames={manualMode?[]:result?.frames??[]} crossings={result&&!stale&&!manualMode?result.events:NO_CROSSINGS} selected={manualMode?null:selected} showBoxes={boxes} showIds={ids} showAnchors={anchors} showCandidates={showCandidates} showMasks={showMasks} showPose={showPose} overlays={result?.overlays??{}} locked={isProcessing||!dimensions} onReady={onReady} onError={videoError} onTime={setTime} onPlaying={setPlaying} onLine={updateLine} onCommit={next=>void commitLine(next)} onSelect={setSelected} focusRegion={manualMode?null:focusRegion} editingFocus={editingFocus&&!manualMode} onFocus={commitFocus}/>
          {result&&!manualMode&&<div className="monitor-hud"><span><span className="hud-dot"/> {currentFrame?.people.length??0} TRACKED</span><span className="hud-count"><span className="in">IN {String(currentCounts?.in??0).padStart(2,'0')}</span><span className="out">OUT {String(currentCounts?.out??0).padStart(2,'0')}</span></span>{showCandidates&&<span>{currentFrame?.candidates?.length??0} CANDIDATES</span>}{currentFrame?.detection_summary?.focus_added!==undefined&&<span>+{currentFrame.detection_summary.focus_added} FOCUS{currentFrame.detection_summary.nested_removed?' · −'+currentFrame.detection_summary.nested_removed+' DUP':''}</span>}<span>F {String(currentFrame?.frame_index??0).padStart(4,'0')}</span></div>}
          {isProcessing&&<ProcessingOverlay progress={progress} onCancel={()=>job.current?.abort()}/>}
        </div>}
        {file&&<><div className="transport">
          <div className="transport-left">
            <button className="icon-button" title="Previous frame" aria-label="Previous frame" disabled={isProcessing||!validVideo} onClick={()=>step(-1)}><SkipBack size={17}/></button>
            <button className="play-button" title={playing?'Pause':'Play'} aria-label={playing?'Pause':'Play'} disabled={isProcessing||!validVideo} onClick={togglePlay}>{playing?<Pause size={19}/>:<Play size={19}/>}</button>
            <button className="icon-button" title="Next frame" aria-label="Next frame" disabled={isProcessing||!validVideo} onClick={()=>step(1)}><SkipForward size={17}/></button>
            <span className="timecode mono">{timecode(time)} <span>/ {timecode(duration)}</span></span>
          </div>
          <div className="transport-status" aria-live="polite">{manualMode?<span className="state">Manual validation · predictions hidden</span>:result?<><span className={'state '+(stale||analysisChanged?'warn':'')}>{stale?'Boundary changed · recount required':analysisChanged?'Settings changed · run analysis again':<><CheckCircle2 size={12}/> Analysis complete</>}</span><span className="sep">/</span><span>{result.statistics.processing_seconds.toFixed(1)} s</span><span className="sep">/</span><span>{result.statistics.processed_frames} frames</span></>:isProcessing?<span className="state">Processing footage</span>:<span className="state">Position the line where people cross</span>}</div>
          <div className="transport-right">
            <button className="icon-button" aria-label={muted?'Unmute':'Mute'} title={muted?'Unmute':'Mute'} disabled={isProcessing} onClick={()=>setMuted(m=>!m)}>{muted?<VolumeX size={17}/>:<Volume2 size={17}/>}</button>
            <select aria-label="Playback speed" value={speed} disabled={isProcessing} onChange={e=>setSpeed(Number(e.target.value))}><option value="0.5">0.5×</option><option value="1">1×</option><option value="2">2×</option></select>
            <button className="icon-button" title="Fullscreen workspace" aria-label="Fullscreen workspace" disabled={isProcessing} onClick={()=>{if(document.fullscreenElement)void document.exitFullscreen();else void workspace.current?.requestFullscreen().catch(()=>setError('Fullscreen is not available.'))}}><Maximize size={16}/></button>
          </div>
        </div>
        <Filmstrip fps={result?.metadata.fps??30} thumbs={result?.thumbnails??thumbs} duration={duration} time={time} events={result&&!stale&&!manualMode?result.events:[]} onSeek={seek} disabled={isProcessing||!validVideo} onScrubStart={scrubStart} onScrubEnd={scrubEnd}/>
        </>}
      </section>
      <aside className="inspector" aria-label="Counting controls">
        {!manualMode&&<CountingPanel inLabel={inDir.arrow+' '+inDir.word} outLabel={outDir.arrow+' '+outDir.word} current={currentCounts} totals={totals} selected={selected} person={subject} events={filteredEvents} firstSeen={firstSeen} visual={chosenVisual} onClear={()=>setSelected(null)} stale={stale}/>}
        <section className="panel boundary-panel"><div className="panel-heading"><h2>Counting line</h2><ScanLine size={17}/></div><p className="hint">{isProcessing?'Line locked while counting.':'Drag the line across the entrance, doorway or path, then choose which way counts as entry.'}</p>
          <LineControls line={line} width={frameW} height={frameH} disabled={!validVideo||isProcessing} onEntry={side=>applyLine({...line,entry_side:side})} onCoordinates={applyLine}/>
          {!result&&!isProcessing&&validVideo&&defaultLine&&<p className="hint warn-text line-warning">The line is still in its default position. Move it to where people actually cross, or IN and OUT will not mean anything for this video.</p>}
          {!result||analysisChanged?<button className="button primary full count-action" disabled={!validVideo||isProcessing||manualMode||editingFocus} onClick={()=>void analyse()}>{isProcessing?'Counting…':result?'Run new analysis':'Count people'}</button>:<><button className="button primary full count-action" disabled={recounting||!stale||manualMode} onClick={()=>void commitLine(line)}>{recounting?'Recounting…':stale?'Recalculate counts':'Counts up to date'}</button>{recountSeconds!==undefined&&!stale&&<p className="hint mono">Recounted in {recountSeconds.toFixed(3)}s · no new inference</p>}</>}
        </section>
        <GroundTruthPanel active={manualMode} onToggle={()=>{videoRef.current?.pause();setEditingFocus(false);setManualMode(v=>!v)}} enabled={validVideo&&!isProcessing} time={time} events={manualEvents} canMark={validVideo&&!manualBoundaryChanged} boundaryChanged={manualBoundaryChanged} reviewed={manualReviewed} onReviewed={v=>{setManualReviewed(v);if(v&&!manualBoundary)setManualBoundary(boundaryOf(line))}} onMark={markManual} onRemove={id=>{setManualEvents(old=>old.filter(e=>e.id!==id));setManualReviewed(false)}} onClear={()=>{setManualEvents([]);setManualBoundary(null);setManualReviewed(false)}} onExport={exportTruth} onSeek={t=>{videoRef.current?.pause();seek(t)}}/>
        {!manualMode&&<details className="panel disclosure">
          <summary>Crossings {result?`(${filteredEvents.length})`:''}<ChevronDown size={15}/></summary><div className="disclosure-content">{stale?<p className="hint">Recalculate to update the crossing events.</p>:filteredEvents.length? <><div className="event-list">{filteredEvents.map((e,i)=><button className={'event-row '+(time>=e.timestamp?'passed':'')} key={i} onClick={()=>{videoRef.current?.pause();seek(Math.max(0,e.timestamp-.5))}}><span className={'event-direction '+e.direction.toLowerCase()}>{e.direction}</span><span className="mono">#{e.track_id}</span><span className="mono">{timecode(e.timestamp)}</span></button>)}</div><button className="text-button" onClick={exportEvents}>Download CSV</button></>:<p className="hint">{result?'No completed crossings.':'Crossings appear after analysis.'}</p>}{result&&!stale&&<button className="button secondary full" onClick={exportTracks}>Export tracking JSON</button>}</div>
        </details>}
        <details className="panel disclosure engine-panel" open={!result}>
          <summary><span className="summary-label"><SlidersHorizontal size={15}/> Analysis settings</span> <ChevronDown size={15}/></summary>
          <div className="disclosure-content settings">
            <label>Detection model<select value={model} disabled={isProcessing} onChange={e=>setModel(e.target.value)}><option value="yolo26n_960">Balanced · Nano 960</option><option value="yolo26s_640">Detail · Small 640</option><option value="yolo26n_640">Fast · Nano 640</option></select></label>
            <label>Detection confidence <span className="mono">{Math.round(confidence*100)}%</span><input type="range" min={.05} max={.5} step={.05} value={confidence} disabled={isProcessing} onChange={e=>setConfidence(Number(e.target.value))}/></label>
            <p className="hint">Lower values reveal weak detections; dashed candidates are never counted until assigned a stable ID.</p>
            <label>Track activation <span className="mono">{Math.round(trackActivation*100)}%</span><input type="range" min={.15} max={.7} step={.05} value={trackActivation} disabled={isProcessing||manualMode} onChange={e=>setTrackActivation(Number(e.target.value))}/></label>
            <p className="hint">A weak detection can remain untracked. Lowering activation may recover it, but can also create false IDs.</p>
            <div className="focus-controls">
              <div className="focus-title">Small-person detection</div>
              <button className="button secondary full" disabled={!validVideo||isProcessing||manualMode} onClick={()=>{videoRef.current?.pause();setEditingFocus(v=>!v)}}>{editingFocus?'Cancel region edit':focusRegion?'Edit focus region':'Draw focus region'}</button>
              {editingFocus?<p className="hint">Drag a rectangle around the distant walking area. Include complete bodies and leave space around the crossing line.</p>:focusRegion?<><p className="hint">Focus enabled. A second pass reuses the same model; processing may take roughly twice as long.</p><button className="text-button" disabled={isProcessing} onClick={()=>setFocusRegion(null)}>Remove focus region</button></>:<p className="hint">Optional extra detail for distant or small people.</p>}
            </div>
            <div className="visual-options">
            <label className="check"><input type="checkbox" checked={visuals.includes('mask')} disabled={!available.mask||isProcessing} onChange={()=>toggleVisual('mask')}/> Body silhouettes {available.mask?'':'· model missing'}</label>
            <label className="check"><input type="checkbox" checked={visuals.includes('pose')} disabled={!available.pose||isProcessing} onChange={()=>toggleVisual('pose')}/> Body joints {available.pose?'':'· model missing'}</label>
            {(!available.mask||!available.pose)&&<p className="hint">Export optional models using the README setup. They never change counts.</p>}
            {visuals.length>0&&<p className="hint">Visual models add inference time.</p>}
            </div>
            <label>Crossing confirmation<select value={line.counter_profile} disabled={isProcessing||manualMode} onChange={e=>{const next={...line,counter_profile:e.target.value as CounterProfile};updateLine(next);void commitLine(next)}}><option value="occlusion">Occlusion-aware · 3 observations</option><option value="balanced">Confirmed · 3 observations</option><option value="baseline">Baseline · 1 observation</option><option value="strict">Strict · 4 observations</option></select></label>
            {line.counter_profile==="occlusion"&&<p className="hint">Rejects sudden box-shape jumps at the line. Genuine crossings during heavy occlusion may be missed.</p>}
            <label>Counting anchor<select value={line.anchor_mode} disabled={isProcessing||manualMode} onChange={e=>{const next={...line,anchor_mode:e.target.value as AnchorMode};updateLine(next);void commitLine(next)}}><option value="bottom">Bottom center (feet)</option><option value="center">Box center (occlusion test)</option></select></label>
            <label>Boundary tolerance <span className="mono">{line.band} px</span><input type="range" min={1} max={40} step={1} value={line.band} disabled={isProcessing} onChange={e=>updateLine({...line,band:Number(e.target.value)})} onPointerUp={()=>void commitLine(line)} onKeyUp={()=>void commitLine(line)}/></label>
            <label className="check"><input type="checkbox" checked={boxes} onChange={e=>setBoxes(e.target.checked)}/> Bounding boxes</label>
            <label className="check"><input type="checkbox" checked={ids} onChange={e=>setIds(e.target.checked)}/> Tracking IDs</label>
            <label className="check"><input type="checkbox" checked={anchors} onChange={e=>setAnchors(e.target.checked)}/> Anchors and tolerance band</label>
            {result&&<dl className="run-facts"><dt>Model</dt><dd>{result.model}</dd><dt>Runtime</dt><dd>OpenVINO CPU</dd><dt>Hardware</dt><dd>{result.hardware?.processor??"CPU"}</dd><dt>Threads available</dt><dd>{result.hardware?.logical_cpus??"—"}</dd><dt>Tracking</dt><dd>ByteTrack · {Math.round((result.track_activation??.35)*100)}%</dd><dt>Focus candidates</dt><dd>{result.statistics.focus_added??0} added before nested guard</dd><dt>Nested removed</dt><dd>{result.statistics.nested_removed??0}</dd>{result.counter_profile==="occlusion"&&<><dt>Uncertain anchor resets</dt><dd>{result.occlusion_resets??0}</dd></>}<dt>Processing</dt><dd>{result.statistics.processing_seconds.toFixed(2)} s</dd><dt>Processing speed</dt><dd>{result.statistics.processing_fps.toFixed(2)} FPS</dd></dl>}
          </div>
        </details>
      </aside>
    </div>
   </main>
 </div>
}
