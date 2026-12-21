export type Point = [number, number]
export type Counts = { in: number; out: number }
export type Direction = 'IN' | 'OUT'
export type CounterProfile = 'baseline' | 'balanced' | 'strict' | 'occlusion'
export type FocusRegion = [number,number,number,number]
export type DetectionSummary = {full:number;merged:number;focus_raw?:number;focus_usable?:number;focus_added?:number;focus_matched?:number;nested_removed?:number}
export type AnchorMode = 'bottom' | 'center'
export type Line = { start: Point; end: Point; band: number; entry_side: 1 | -1; counter_profile: CounterProfile; anchor_mode: AnchorMode }
export type Boundary = Pick<Line,'start'|'end'|'entry_side'>
export type CountingDebug = {anchor:Point;stable_side:number;pending_side:number;pending_count:number;signed_distance:number}
export type ManualEvent = {id:number;timestamp:number;direction:Direction}
export type Metadata = { width: number; height: number; fps: number; duration: number; total_frames: number; codec: string }
export type Person = { track_id: number; xyxy: [number, number, number, number]; confidence: number; anchor: Point; counting?:CountingDebug|null }
export type Frame = { frame_index: number; timestamp: number; people: Person[]; candidates?:Candidate[]; detection_summary?:DetectionSummary; counts: Counts }
export type Crossing = { track_id: number; direction: Direction; timestamp: number }
export type RecountResult = { status: 'completed'; counting_line: Pick<Line,'start'|'end'|'band'|'entry_side'>; counter_profile?:CounterProfile; anchor_mode?:AnchorMode; counts: Counts; events: Crossing[]; frames: Frame[]; occlusion_resets?:number; processing_seconds?: number }
export type Result = RecountResult & { metadata: Metadata; model: string; statistics: Record<string, number>; confidence?:number; focus_region?:FocusRegion|null; track_activation?:number; visuals?:VisualKind[]; overlays?:Record<number,Annotation[]>; thumbnails?:string[]; hardware?:{device:string;processor:string;logical_cpus:number} }
export type StreamRecord =
  | { type: 'status'; status: string; message?: string; metadata?: Metadata }
  | { type: 'progress'; processed_frames: number; total_frames: number; progress: number | null; elapsed_seconds?: number; counts: Counts }
  | { type: 'result'; data: Result }
  | { type: 'error'; message: string }
  | { type: 'annotations'; frames:AnnotationFrame[] }
  | { type: 'thumbnail';index:number;data:string }
  | { type: 'heartbeat' }
  | { type: 'cancelled'; message?: string }
export type Progress = { stage: string; percent: number | null; processed: number; total: number; elapsed?: number }
export const DEFAULT_LINE: Line = {start: [.1,.5],end: [.9,.5],band: 10,entry_side: 1,counter_profile:"occlusion",anchor_mode:"bottom"}
export type Candidate = {xyxy: Person['xyxy']; confidence: number}
export type VisualKind = 'mask' | 'pose'
export type Annotation = {track_id:number; mask?:number[]; pose?:([number,number,number]|null)[]}
export type AnnotationFrame = {frame_index:number; people:Annotation[]}
export type Limits = {max_duration:number;max_bytes:number;max_frames:number;recount_bytes:number;max_width:number;max_height:number}
export type VisualAvailability = Record<VisualKind,boolean>
export const DEFAULT_LIMITS:Limits={max_duration:600,max_bytes:500*1024*1024,max_frames:18000,recount_bytes:128*1024*1024,max_width:1920,max_height:1080}
