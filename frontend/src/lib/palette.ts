// One source of truth for colours drawn on the video canvas.
// The same values are mirrored as CSS variables in index.css.
// Blue and amber stay distinct for common colour blindness and are
// reserved for confirmed IN / OUT crossings only.
export const PALETTE = {
  in: '#4FB3FF',
  out: '#FFB547',
  inFill: 'rgba(79,179,255,.14)',
  outFill: 'rgba(255,181,71,.14)',
  neutral: 'rgba(255,255,255,.62)',
  neutralLabel: '#F2F2F0',
  candidate: 'rgba(255,255,255,.34)',
  halo: 'rgba(0,0,0,.62)',
  chip: 'rgba(0,0,0,.78)',
  ink: '#050505',
  line: '#FFFFFF',
  selected: '#FFFFFF',
  pose: { torso: '#C8C8C8', left: '#9CC49A', right: '#A68BB3' },
} as const

export const LABEL_FONT = '600 10px "JetBrains Mono", ui-monospace, monospace'
