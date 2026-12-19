export interface PixelLine {
  x: number
  y: number
  w: number
  h: number
}
interface Row extends PixelLine {
  ink: number
  gap: number
}
export interface Raster {
  width: number
  height: number
  data: Uint8ClampedArray
}

// Match clean, single-line paragraphs on flat paper. Ambiguous images use the flowing reader.
export function lineBoxes({ width, height, data }: Raster, paragraphs: number): PixelLine[] | null {
  if (!paragraphs || paragraphs > 90 || width < 180 || height < 180) return null
  const margin = Math.ceil(width * 0.012)
  const bands: Row[] = []
  let current: Row | undefined
  const tolerance = Math.max(1, Math.round(height * 0.002))
  let inkPixels = 0
  for (let y = 0; y < height; y++) {
    let x0 = width,
      x1 = -1,
      ink = 0,
      gap = 0
    for (let x = margin; x < width - margin; x++) {
      const k = (y * width + x) * 4
      if (data[k + 3] < 160 || data[k] * 0.3 + data[k + 1] * 0.59 + data[k + 2] * 0.11 > 173) continue
      if (x1 !== -1) gap = Math.max(gap, x - x1)
      x0 = Math.min(x0, x)
      x1 = x
      ink++
    }
    inkPixels += ink
    if (ink < Math.max(2, width * 0.003) || ink > width * 0.59) continue
    if (!current || y - (current.y + current.h) > tolerance) {
      current = { x: x0, y, w: x1 - x0 + 1, h: 1, ink, gap: ink > width * 0.03 ? gap : 0 }
      bands.push(current)
    } else {
      const newX = Math.min(current.x, x0)
      current.w = Math.max(current.x + current.w, x1 + 1) - newX
      current.x = newX
      current.h = y - current.y + 1
      current.ink += ink
      if (ink > width * 0.05) current.gap = Math.min(current.gap, gap)
    }
  }
  if (inkPixels / (width * height) > 0.19) return null
  const lines = bands.filter(
    (band) => band.h >= Math.max(3, height * 0.004) && band.w > width * 0.025 && band.ink > width * 0.037,
  )
  if (lines.length !== paragraphs) return null
  for (const [i, row] of lines.entries()) {
    const prior = lines[i - 1]
    if (
      row.h > height * 0.09 ||
      row.gap > width * 0.2 ||
      row.w < row.h * 1.6 ||
      row.ink / (row.w * row.h) > 0.62
    )
      return null
    if (prior && row.y - prior.y - prior.h < Math.min(prior.h, row.h) * 0.28) return null
  }
  return lines.map(({ x, y, w, h }) => ({ x: x / width, y: y / height, w: w / width, h: h / height }))
}
export function scannedLayout(canvas: HTMLCanvasElement, paragraphs: number) {
  const sample = document.createElement("canvas")
  const scale = Math.min(1, 1100 / Math.max(canvas.width, canvas.height))
  sample.width = Math.round(canvas.width * scale)
  sample.height = Math.round(canvas.height * scale)
  const ctx = sample.getContext("2d", { willReadFrequently: true })!
  ctx.drawImage(canvas, 0, 0, sample.width, sample.height)
  const pixels = ctx.getImageData(0, 0, sample.width, sample.height)
  const boxes = lineBoxes(pixels, paragraphs)
  if (!boxes) return null
  const mapped = boxes.map((box) => {
    const at =
      (Math.max(0, Math.floor((box.y - 0.003) * sample.height)) * sample.width +
        Math.round(box.x * sample.width)) *
      4
    const [r, g, b] = pixels.data.subarray(at, at + 3)
    return { ...box, paper: `rgb(${r} ${g} ${b})`, font: (box.h * sample.height) / sample.width }
  })
  sample.width = sample.height = 0
  return mapped
}
