import type { Line } from "../core/model"
import { cleanCue } from "./timeline"

// YouTube shows automatic captions a word at a time. The file behind them has the whole talk, with a time for every word.
type Request = { key: string; url: string }
const shared = globalThis as typeof globalThis & { roveCaptionRequests?: Map<string, Request> }

// The address carries a token that only the player can make, so note it when the player asks. This runs at
// document_start in the small content script; the engine reads the same global later.
export function watchCaptionRequests() {
  if (!/(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname)) return
  const requests = (shared.roveCaptionRequests ??= new Map())
  new PerformanceObserver((list) => {
    for (const { name } of list.getEntries()) {
      if (!name.startsWith(location.origin + "/api/timedtext?")) continue
      const url = new URL(name)
      const id = url.searchParams.get("v")
      if (!id || url.searchParams.get("fmt") !== "json3") continue
      // With `tlang` YouTube sends its own translation. The words that were spoken translate better.
      url.searchParams.delete("tlang")
      const key = ["v", "lang", "kind", "name"].map((k) => url.searchParams.get(k) ?? "").join("|")
      requests.delete(id)
      requests.set(id, { key, url: url.href })
      if (requests.size > 12) requests.delete(requests.keys().next().value!)
    }
  }).observe({ type: "resource", buffered: true })
}
export const watchesCaptions = () => !!shared.roveCaptionRequests
export function captionRequest() {
  const id =
    new URLSearchParams(location.search).get("v") ??
    /^\/(?:shorts|embed|live)\/([\w-]+)/.exec(location.pathname)?.[1]
  return id ? shared.roveCaptionRequests?.get(id) : undefined
}
export async function fetchCaptions(url: string, signal: AbortSignal): Promise<Line[]> {
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) })
  const text = response.ok ? await response.text() : ""
  if (!text || text.length > 8_000_000) return []
  return captionLines(JSON.parse(text), new URL(url).searchParams.get("kind") === "asr")
}

type Event = {
  tStartMs?: number
  dDurationMs?: number
  aAppend?: number
  segs?: { utf8?: string; tOffsetMs?: number }[]
}
type Word = { at: number; text: string; speaker: boolean }
export function captionLines(data: { events?: Event[] }, spoken: boolean): Line[] {
  const events = (data?.events ?? []).filter((e) => e.segs && !e.aAppend && Number.isFinite(e.tStartMs))
  if (spoken) return sentences(events)
  const lines: Line[] = []
  for (const { tStartMs, dDurationMs, segs } of events) {
    const text = cleanCue(segs!.map((s) => s.utf8 ?? "").join(""))
    const start = tStartMs! / 1000
    if (text && dDurationMs! > 0) lines.push({ start, end: start + dDurationMs! / 1000, text })
  }
  return lines.sort((a, b) => a.start - b.start)
}

const PAUSE = 1.5
const LONGEST = 7
export const WIDEST = 84
// These end a sentence wherever they stand. A Latin full stop does so only before a space.
export const stops = "。！？।॥؟۔"
const stop = new RegExp(`[.!?…${stops}]["'”’»)\\]」』]*$`)
export const comma = /[,;:，、；：،]$/
export const unspaced =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}，。！？、；：]/u
const wide = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu

const joined = (words: Word[]) => cleanCue(words.map((w) => w.text).join(""))
const span = (words: Word[]) => words.at(-1)!.at - words[0].at
// Columns on screen: a Chinese or Japanese character takes two.
export function measure(text: string) {
  text = text.replace(/\p{M}/gu, "")
  return text.length + (text.match(wide)?.length ?? 0)
}
const width = (words: Word[]) => measure(joined(words))
const fits = (words: Word[]) => width(words) <= WIDEST && span(words) <= LONGEST

function sentences(events: Event[]) {
  const words: Word[] = []
  for (const { tStartMs, segs } of events) {
    segs!.forEach((seg, i) => {
      const raw = seg.utf8 ?? ""
      const speaker = /^\s*>>/.test(raw)
      let text = raw.replace(/^\s*>>\s*/, " ")
      if (!text.trim()) return
      // A new row starts without a space. Chinese, Japanese and Thai don't want one.
      const before = words.at(-1)?.text.trim().at(-1) ?? ""
      if (!i && !(unspaced.test(before) && unspaced.test(text.trim()[0]))) text = " " + text
      words.push({ at: (tStartMs! + (seg.tOffsetMs ?? 0)) / 1000, text, speaker })
    })
  }
  words.sort((a, b) => a.at - b.at)
  const groups: Word[][] = []
  words.forEach((word, i) => {
    const last = words[i - 1]
    if (!last || word.speaker || word.at - last.at > PAUSE || stop.test(last.text.trim())) groups.push([])
    groups.at(-1)!.push(word)
  })
  const rows: Word[][] = []
  for (const part of groups.flatMap(divide)) {
    const last = rows.at(-1)
    // "Dr." and "Yes." would only flash by. Show them with their neighbour.
    if (
      last &&
      !part[0].speaker &&
      part[0].at - last.at(-1)!.at <= PAUSE &&
      Math.min(width(last), width(part)) < 14 &&
      fits([...last, ...part])
    )
      last.push(...part)
    else rows.push([...part])
  }
  return rows.map((row, i) => ({
    start: row[0].at,
    end: Math.min(rows[i + 1]?.[0].at ?? Infinity, row.at(-1)!.at + PAUSE + 0.3),
    text: joined(row),
  }))
}
// Cut a long sentence near its middle, at a comma or where the speaker takes a breath.
function divide(words: Word[]): Word[][] {
  if (words.length < 2 || fits(words)) return [words]
  let cut = 1,
    best = -Infinity
  for (let i = 1; i < words.length; i++) {
    const score =
      Math.min(1, words[i].at - words[i - 1].at) +
      (comma.test(words[i - 1].text.trim()) ? 0.6 : 0) -
      Math.abs(i / words.length - 0.5) * 2.5
    if (score > best) {
      best = score
      cut = i
    }
  }
  return [...divide(words.slice(0, cut)), ...divide(words.slice(cut))]
}
