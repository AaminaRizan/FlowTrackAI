import { useState } from 'react'
import type { KeyboardEvent } from 'react'
import type { Line } from '../types'
import { entryDirection } from '../lib/geometry'

type Props = {
  line: Line
  width: number
  height: number
  disabled: boolean
  onEntry: (side: 1 | -1) => void
  onCoordinates: (next: Line) => void
}

const KEYS = ['x1', 'y1', 'x2', 'y2'] as const
type Key = typeof KEYS[number]

export function LineControls({ line, width, height, disabled, onEntry, onCoordinates }: Props) {
  const toPixels = (l: Line): Record<Key, string> => ({
    x1: String(Math.round(l.start[0] * width)), y1: String(Math.round(l.start[1] * height)),
    x2: String(Math.round(l.end[0] * width)), y2: String(Math.round(l.end[1] * height)),
  })
  // While typing, the fields hold their own text; otherwise they show the live line.
  const [editing, setEditing] = useState<Record<Key, string> | null>(null)
  const [problem, setProblem] = useState('')
  const draft = editing ?? toPixels(line)
  function commit() {
    const v = KEYS.map(k => Number(draft[k]))
    if (KEYS.some(k => draft[k] === '') || v.some(n => !Number.isFinite(n))) { setProblem('Enter whole pixel numbers.'); return }
    const [x1, y1, x2, y2] = v
    if ([x1, x2].some(x => x < 0 || x > width) || [y1, y2].some(y => y < 0 || y > height)) { setProblem(`Use x 0–${width} and y 0–${height}.`); return }
    if (Math.hypot(x2 - x1, y2 - y1) < 12) { setProblem('The two ends must be at least 12 px apart.'); return }
    setProblem(''); setEditing(null)
    const next: Line = { ...line, start: [x1 / width, y1 / height], end: [x2 / width, y2 / height] }
    if (JSON.stringify(next.start) !== JSON.stringify(line.start) || JSON.stringify(next.end) !== JSON.stringify(line.end)) onCoordinates(next)
  }
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setEditing(null); setProblem('') } }

  const sides: (1 | -1)[] = [1, -1]
  return <>
    <div className="entry-picker" role="radiogroup" aria-label="Entry direction">
      {sides.map(side => {
        const d = entryDirection(line, width, height, side)
        const active = line.entry_side === side
        return <button key={side} type="button" role="radio" aria-checked={active} className={'entry-option' + (active ? ' active' : '')} disabled={disabled} onClick={() => { if (!active) onEntry(side) }}>
          <span className="entry-arrow" aria-hidden="true">{d.arrow}</span>
          <span className="entry-text"><span className="micro">Entry</span>{d.word}</span>
        </button>
      })}
    </div>
    <details className="coordinates">
      <summary>Exact coordinates <span className="micro">px</span></summary>
      <div className="coordinate-grid">
        {KEYS.map(k => <label key={k}><span className="micro">{k}</span>
          <input className="mono" inputMode="numeric" value={draft[k]} disabled={disabled}
            onChange={e => { const value = e.target.value.replace(/[^0-9]/g, ''); setEditing(d => ({ ...(d ?? toPixels(line)), [k]: value })) }}
            onBlur={commit} onKeyDown={onKey} aria-label={`Line ${k} in pixels`} />
        </label>)}
      </div>
      {problem ? <p className="hint warn-text" role="alert">{problem}</p> : <p className="hint">Point 1 to point 2 in video pixels ({width}×{height}). Press Enter to apply.</p>}
    </details>
  </>
}
