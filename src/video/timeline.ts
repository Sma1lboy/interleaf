import { fail } from "../core/errors"
import type { Line } from "../core/model"
export function cleanCue(text: string) {
  return text
    .replace(/<[^>\n]*>/g, "")
    .replace(
      /&(amp|lt|gt|quot|apos|nbsp|#39);/gi,
      (_, key: string) =>
        ({
          amp: "&",
          lt: "<",
          gt: ">",
          quot: '"',
          apos: "'",
          nbsp: " ",
          "#39": "'",
        })[key.toLowerCase()] ?? "",
    )
    .replace(/\s+/g, " ")
    .trim()
}
function stamp(raw: string) {
  const parts = raw.replace(",", ".").split(":").map(Number)
  if (
    parts.length < 2 ||
    parts.length > 3 ||
    parts.some((n) => !Number.isFinite(n) || n < 0) ||
    parts.at(-1)! >= 60 ||
    parts.at(-2)! >= 60
  )
    return NaN
  return parts.reduce((a, b) => a * 60 + b, 0)
}
export function parseSubtitle(input: string): Line[] {
  if (input.length > 4_000_000) fail("size")
  const rows = input
    .replace(/^\ufeff/, "")
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n+/)
  const out: Line[] = []
  const timing =
    /^[\t ]*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})\s+-->\s+((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})(?:\s.*)?$/
  for (const row of rows) {
    const lines = row.trim().split("\n")
    if (/^(WEBVTT(?: |$)|NOTE(?: |$)|STYLE$|REGION$)/.test(lines[0])) continue
    const idx = lines.findIndex((l) => timing.test(l))
    if (idx < 0) continue
    const match = timing.exec(lines[idx])!
    const start = stamp(match[1]),
      end = stamp(match[2])
    const text = cleanCue(lines.slice(idx + 1).join("\n"))
    if (Number.isFinite(start) && end > start && text && text.length <= 5000) out.push({ start, end, text })
  }
  if (!out.length || out.length > 50000) fail("file")
  return out.sort((a, b) => a.start - b.start)
}
export class Timeline {
  private ends: number[] = []
  constructor(readonly lines: Line[]) {
    let end = -1
    for (const l of lines) {
      end = Math.max(l.end, end)
      this.ends.push(end)
    }
  }
  window(time: number) {
    let low = 0,
      hi = this.lines.length
    while (low < hi) {
      const mid = (low + hi) >>> 1
      if (this.ends[mid] <= time) low = mid + 1
      else hi = mid
    }
    const current: Line[] = []
    const next: Line[] = []
    for (let i = low; i < this.lines.length; i++) {
      const line = this.lines[i]
      if (line.start > time + 18 || next.length >= 6) break
      if (line.start <= time && line.end > time) current.push(line)
      else if (line.start > time) next.push(line)
    }
    return { current, next }
  }
}
