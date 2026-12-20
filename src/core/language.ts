import type { Language, Pair, Preferences } from "./model"

const han = /\p{Script=Han}/gu
const kana = /[\p{Script=Hiragana}\p{Script=Katakana}]/u
const hangul = /\p{Script=Hangul}/u
const letters = /\p{L}/u

export function readable(s: string): boolean {
  return (
    s.length > 0 &&
    letters.test(s) &&
    !/^(?:(?:https?:\/\/|www\.|mailto:)\S+|\S+@\S+\.\S+|[\da-fA-F]{24,}|[a-zA-Z0-9_-]{60,}|(?:sk-|ghp_|github_pat_|AKIA)[A-Za-z0-9_-]{12,})$/u.test(
      s,
    )
  )
}
export function scriptOf(text: string): Language | null {
  const sample = text.slice(0, 640)
  if (kana.test(sample)) return "ja"
  if (hangul.test(sample)) return "ko"
  const h = sample.match(han)?.length || 0
  if (h && h * 2 >= (sample.match(/\p{L}/gu)?.length || 0)) return "zh-CN"
  if (/[\u0600-\u06ff]/u.test(sample)) return "ar"
  if (/[\u0e00-\u0e7f]/u.test(sample)) return "th"
  if (/[\u0900-\u097f]/u.test(sample)) return "hi"
  if (/[\u0590-\u05ff]/u.test(sample)) return "he"
  return null
}
export function isTarget(text: string, pair: Pair): boolean {
  if (pair.from !== "auto") return false
  const script = scriptOf(text)
  return !!script && script === pair.to && script !== "ar"
}
// Count API names and paths as words, so long English identifiers don't outweigh a Chinese sentence.
function chineseSentence(text: string) {
  const prose = text
    .slice(0, 1024)
    .replace(/(?:https?:\/\/|www\.)[^\s，。！？\p{Script=Han}]+|`[^`\n]+`/gu, " ")
  const chars = prose.match(han)?.length ?? 0
  if (!chars) return false
  const words = prose.match(/[A-Za-z0-9]+(?:[.\/'_-][A-Za-z0-9]+)*/g)?.length ?? 0
  if (!words) return true
  if (chars === 1) return /[吗呢吧呀][！？。]?$/.test(prose.trim()) && words <= 2
  const runs = prose.match(/\p{Script=Han}+/gu)?.length ?? 0
  if (/[，。！？、]/.test(prose) && chars * 1.6 >= words) return true
  if (runs > 1 && chars >= words) return true
  if (runs === 1 && words >= 3 && chars < words * 2) return false
  return chars >= words * 1.25
}
export function inputPair(text: string, prefs: Preferences): Pair {
  if (prefs.inputTo !== "smart") return { from: "auto", to: prefs.inputTo }
  const lang = scriptOf(text)
  const chinese = lang === "zh-CN" || (!lang && chineseSentence(text))
  const matches = lang === prefs.to || (chinese && (prefs.to === "zh-CN" || prefs.to === "zh-TW"))
  const reverse = prefs.from === "auto" ? (prefs.to === "en" ? "zh-CN" : "en") : prefs.from
  const latinEnglish =
    prefs.to === "en" &&
    !lang &&
    !chinese &&
    /[A-Za-z]/u.test(text) &&
    !/[^\p{ASCII}\p{P}\s\p{Script=Han}]/u.test(text)
  return { from: "auto", to: matches || latinEnglish ? reverse : prefs.to }
}
export function pieces(text: string, cap = 2100, maxBytes?: number): string[] {
  if (text.length <= cap && (!maxBytes || text.length * 3 <= maxBytes)) return [text]
  const encoder = maxBytes ? new TextEncoder() : undefined
  const scratch = maxBytes ? new Uint8Array(maxBytes) : undefined
  const out: string[] = []
  let at = 0
  while (at < text.length) {
    let window = text.slice(at, at + cap)
    if (encoder && scratch) window = window.slice(0, encoder.encodeInto(window, scratch).read)
    if (at + window.length === text.length) break
    if (/[\uD800-\uDBFF]/u.test(window.at(-1) ?? "")) window = window.slice(0, -1)
    if (!window.length) throw new RangeError("chunk too small for a character")
    let end = 0
    for (const m of window.matchAll(/[。！？\n]|[.!?;]\s+/gu)) end = m.index! + m[0].length
    if (end < window.length / 2) end = window.lastIndexOf(" ") + 1
    if (end < window.length / 2) end = window.length
    const partial = window.slice(0, end).match(/⟦\/?\d*$/u)
    if (partial?.index) end = partial.index
    out.push(text.slice(at, at + end))
    at += end
  }
  if (at < text.length) out.push(text.slice(at))
  return out
}
