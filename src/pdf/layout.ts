import type { TextContent } from "pdfjs-dist/types/src/display/api"
import { readable } from "../core/language"

export type Row = {
  x: number
  y: number
  w: number
  h: number
  font: number
  baseline: number
  text: string
  bold: boolean
  serif: boolean
  table: boolean
}
export type Block = Row & { rows: Row[]; maxWidth: number; maxHeight: number; collision?: boolean }
type Span = Row & { eol: boolean }
const right = (el: Row) => el.x + el.w
const bottom = (el: Row) => el.y + el.h
const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
function spans(content: TextContent, view: number[]): Span[] {
  const result: Span[] = []
  for (const item of content.items) {
    if (!("str" in item) || !item.str.trim()) continue
    const [a, b, c, d, x, y] = item.transform
    const [x0, y0, x1, y1, tx, ty] = view
    const angle = Math.atan2(y0 * a + y1 * b, x0 * a + x1 * b)
    if (Math.abs(angle) > 0.08) continue
    const font = Math.hypot(x0 * c + x1 * d, y0 * c + y1 * d)
    if (!Number.isFinite(font) || font < 2 || font > 300) continue
    const left = x0 * x + x1 * y + tx,
      baseline = y0 * x + y1 * y + ty
    const style = content.styles[item.fontName]
    const ascent = Math.max(0.66, Math.min(1, style?.ascent || 0.83))
    const family = style?.fontFamily || ""
    result.push({
      x: left,
      y: baseline - font * ascent,
      w: Math.abs(item.width),
      h: font * (ascent + 0.23),
      baseline,
      font,
      bold: /bold|black|heavy/i.test(item.fontName + family),
      serif: family === "serif",
      table: false,
      text: item.str.trim(),
      eol: item.hasEOL,
    })
  }
  return result
}
function rows(items: Span[]) {
  const ordered = items.sort((a, b) => a.baseline - b.baseline || a.x - b.x)
  const lines: Row[] = []
  for (let i = 0; i < ordered.length;) {
    const first = ordered[i]
    const same = [first]
    while (
      ++i < ordered.length &&
      Math.abs(ordered[i].baseline - first.baseline) < 0.43 * Math.max(first.font, ordered[i].font)
    )
      same.push(ordered[i])
    same.sort((a, b) => a.x - b.x)
    let prev: Span | undefined
    const group: Span[] = []
    for (const span of same) {
      const gap = prev ? span.x - right(prev) : Infinity
      const threshold = (prev?.eol ? 0.86 : 1.2) * Math.max(span.font, prev?.font ?? span.font)
      if (
        !prev ||
        gap > threshold ||
        (gap > span.font * 0.4 && Math.abs(prev.font - span.font) > span.font * 0.65)
      ) {
        prev = { ...span }
        group.push(prev)
        continue
      }
      if (gap < -0.8 * span.w && prev.text.endsWith(span.text)) continue
      const space =
        gap > 0.13 * span.font && !(cjk.test(prev.text.slice(-1)) && cjk.test(span.text[0])) ? " " : ""
      if (span.w > prev.w) {
        prev.bold = span.bold
        prev.serif = span.serif
      }
      prev.text += space + span.text
      prev.w = Math.max(right(prev), right(span)) - prev.x
      if (span.font > prev.font) prev.baseline = span.baseline
      prev.font = Math.max(prev.font, span.font)
      prev.h = Math.max(bottom(prev), bottom(span)) - Math.min(prev.y, span.y)
      prev.y = Math.min(prev.y, span.y)
      prev.eol = span.eol
    }
    if (group.length >= 3) {
      for (const row of group) row.table = row.w < row.font * 20
    }
    lines.push(...group)
  }
  return lines
}
const heading = (r: Row) =>
  r.text.length <= 80 && (/^\d+(?:\.\d+)*\.?\s+[A-Z]/.test(r.text) || r.bold || /^[A-Z\s]{4,}$/.test(r.text))
function canJoin(group: Block, line: Row) {
  const previous = group.rows.at(-1)!
  const em = line.font
  const dy = (line.baseline - previous.baseline) / em
  if (dy < 0.8 || dy > 1.66 || Math.abs(previous.font - em) > em * 0.14) return false
  if (group.text.length > 1600 || line.table || previous.table || heading(line) || heading(previous))
    return false
  if (/^(?:(?:\d+[.)]|[•●▪–])\s)/u.test(line.text)) return false
  if (Math.abs(group.x - line.x) > 1.52 * em) return false
  if (right(previous) < line.x || right(line) < previous.x) return false
  if (previous.w < Math.max(group.w * 0.65, line.w * 0.45) && /[.?!。！？:：]$/.test(previous.text))
    return false
  if (Math.abs(group.x - line.x) > em * 0.4 && /[.?!。！？]$/.test(previous.text)) return false
  if (previous.w < em * 15 && dy > 1.25 && !/[-,;，]$/.test(previous.text)) return false
  return true
}
function joinText(a: string, b: string) {
  if (/[A-Za-z]-$/.test(a) && /^[a-z]/.test(b)) return a.slice(0, -1) + b
  return a + (cjk.test(a.slice(-1)) && cjk.test(b[0]) ? "" : " ") + b
}
function constrain(groups: Block[], width: number, height: number) {
  // Use the gaps between columns and rows as hard limits on the translated text.
  const active: Block[] = []
  for (const g of groups) {
    const padding = Math.min(g.font * 0.55, 4)
    const preferred = Math.max(g.w, g.w + Math.min(1.3 * g.font, g.w * 0.15))
    g.maxWidth = Math.min(preferred, Math.max(g.w, width - g.x - padding))
    g.maxHeight = Math.max(g.h, Math.min(height - g.y, g.h + g.font * (g.table ? 0.35 : 0.8)))
    for (let i = active.length - 1; i >= 0; --i) {
      const other = active[i],
        em = Math.min(g.font, other.font)
      if (other.y + other.maxHeight < g.y - 1.2 * em) {
        active.splice(i, 1)
        continue
      }
      const overlapY = Math.min(bottom(g), bottom(other)) - Math.max(g.y, other.y)
      const overlapX = Math.min(right(g), right(other)) - Math.max(g.x, other.x)
      if (overlapY > em * 0.32) {
        const [l, r] = g.x > other.x ? [other, g] : [g, other]
        l.maxWidth = Math.max(l.w, Math.min(l.maxWidth, r.x - l.x - padding))
        if (overlapX > em * 0.39) {
          // Keep intersecting labels and formula fragments on the original canvas.
          if (l.w * l.h < r.w * r.h) l.collision = true
          else r.collision = true
        }
      } else if (overlapX > 0 || (g.x < other.x + other.maxWidth && other.x < g.x + g.maxWidth)) {
        other.maxHeight = Math.max(other.h, Math.min(other.maxHeight, g.y - other.y - 0.06 * em))
      }
    }
    active.push(g)
  }
}
export function layout(content: TextContent, view: number[], width: number, height: number): Block[] {
  const groups: Block[] = []
  for (const row of rows(spans(content, view))) {
    if (row.x < -1 || row.y < -2 || row.x >= width || row.y >= height) continue
    const group = groups
      .slice(-16)
      .reverse()
      .find((g) => canJoin(g, row))
    if (!group) {
      groups.push({ ...row, rows: [row], maxWidth: row.w, maxHeight: row.h })
      continue
    }
    group.rows.push(row)
    group.text = joinText(group.text, row.text)
    const left = Math.min(group.x, row.x)
    group.w = Math.max(right(group), right(row)) - left
    group.x = left
    group.h = Math.max(group.h, bottom(row) - group.y)
  }
  groups.sort((a, b) => a.y - b.y || a.x - b.x)
  constrain(groups, width, height)
  return groups
}
export function translateBlock(block: Block) {
  const s = block.text.trim()
  if (block.collision || !readable(s) || s.length > 5000) return false
  if (s.length < 3 && !cjk.test(s)) return false
  if (/[∑∏∫√⎛±≠≤≥≈∇∞]/u.test(s) && !/\b\w{5,}\b/.test(s)) return false
  if (/^[\d.()+/\s,–\-]+$/.test(s) || (/^[\da-fx]+$/i.test(s) && /\d/.test(s))) return false
  return true
}
