/** Encode mono PCM so every upload is independently playable. */
export const wav = (frames: Float32Array[], rate: number) => {
  const size = frames.reduce((sum, frame) => sum + frame.length * 2, 0)
  const bytes = new ArrayBuffer(44 + size)
  const view = new DataView(bytes)
  const label = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i))
  }
  label(0, 'RIFF')
  view.setUint32(4, size + 36, true)
  label(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  label(36, 'data')
  view.setUint32(40, size, true)
  let offset = 44
  for (const frame of frames) {
    for (const sample of frame) {
      view.setInt16(offset, Math.round(Math.max(-1, Math.min(1, sample)) * 32767), true)
      offset += 2
    }
  }
  return new Blob([bytes], { type: 'audio/wav' })
}
