// Explain why a file can't be used, from its bytes, instead of one generic message.
// MP4 files start with a 'ftyp' box at byte 4. The codec tag ('avc1' for H.264,
// 'hvc1'/'hev1' for HEVC) sits in the 'moov' box at the start or the end of the file.

async function readSlice(file: File, start: number, end: number): Promise<string> {
  const bytes = new Uint8Array(await file.slice(start, end).arrayBuffer())
  let text = ''
  for (let i = 0; i < bytes.length; i++) text += bytes[i] >= 32 && bytes[i] < 127 ? String.fromCharCode(bytes[i]) : '.'
  return text
}

export async function isMp4Container(file: File): Promise<boolean> {
  const head = await readSlice(file, 0, 12)
  return head.slice(4, 8) === 'ftyp'
}

export async function describeUnplayable(file: File): Promise<string> {
  try {
    if (!(await isMp4Container(file))) return "This file isn't a valid MP4 video. Choose an .mp4 file exported from a camera or video editor."
    const tail = 1024 * 1024
    const text = (await readSlice(file, 0, Math.min(file.size, tail))) + (file.size > tail ? await readSlice(file, Math.max(tail, file.size - tail), file.size) : '')
    if (text.includes('hvc1') || text.includes('hev1')) return 'This MP4 uses HEVC (H.265), common on iPhones. Your browser cannot play it, so it cannot be shown here. Re-export it as H.264 and try again.'
    if (text.includes('av01') || text.includes('vp09')) return 'This MP4 uses AV1 or VP9 video, which is not supported here. Re-export it as H.264 and try again.'
  } catch { /* fall through to the general message */ }
  return 'Your browser could not play this MP4. It may be incomplete or damaged. Re-export it as H.264 and try again.'
}
