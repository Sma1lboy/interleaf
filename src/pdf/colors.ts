import type { Block } from "./layout"
// Only keep the sampled colours, never a second RGBA buffer for the lifetime of a visible page.
export function swatches(canvas: HTMLCanvasElement, blocks: Block[], width: number, height: number) {
  const scale = Math.min(1, 640 / canvas.width, 1920 / canvas.height)
  const sample = new OffscreenCanvas(
    Math.max(1, Math.floor(canvas.width * scale)),
    Math.max(1, Math.floor(canvas.height * scale)),
  )
  const ctx = sample.getContext("2d", { willReadFrequently: true })!
  ctx.drawImage(canvas, 0, 0, sample.width, sample.height)
  const data = ctx.getImageData(0, 0, sample.width, sample.height).data
  const atRegion = (x: number, y: number, w: number, h: number) => {
    const samples = new Map<number, number>()
    for (let u = 0; u < 13; u++)
      for (let v = 0; v < 5; v++) {
        const at =
          (Math.max(0, Math.min(sample.height - 1, Math.floor((y + (v * h) / 5) * sample.height))) *
            sample.width +
            Math.max(0, Math.min(sample.width - 1, Math.floor((x + (u * w) / 13) * sample.width)))) *
          4
        const color = data[at] * 65536 + data[at + 1] * 256 + data[at + 2]
        samples.set(color, (samples.get(color) ?? 0) + 1)
      }
    const best = [...samples.entries()].sort((a, b) => b[1] - a[1])[0][0]
    const r = best >> 16,
      g = (best >> 8) & 255,
      b = best & 255
    const dark = r * 0.3 + g * 0.59 + b * 0.11 < 139
    let color = dark ? "#faf9f5" : "#181817"
    let largest = 68
    for (const sample of samples.keys()) {
      const a = sample >> 16,
        b1 = (sample >> 8) & 255,
        c = sample & 255
      const difference = (dark ? 1 : -1) * (0.3 * (a - r) + 0.59 * (b1 - g) + 0.11 * (c - b))
      if (difference > largest) {
        largest = difference
        color =
          Math.max(a, b1, c) - Math.min(a, b1, c) > 25 ? `rgb(${a} ${b1} ${c})` : dark ? "#faf9f5" : "#181817"
      }
    }
    return { background: `rgb(${r} ${g} ${b})`, color }
  }
  const colors = blocks.map((b) => atRegion(b.x / width, b.y / height, b.w / width, b.h / height))
  sample.width = sample.height = 0
  return colors
}
