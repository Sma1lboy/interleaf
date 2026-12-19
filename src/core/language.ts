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
export function inputPair(text: string, prefs: Preferences): Pair {
  if (prefs.inputTo !== "smart") return { from: "auto", to: prefs.inputTo }
  const lang = scriptOf(text)
  const matches = lang === prefs.to || (lang === "zh-CN" && prefs.to === "zh-TW")
  const reverse = prefs.from === "auto" ? (prefs.to === "en" ? "zh-CN" : "en") : prefs.from
  const latinEnglish =
    prefs.to === "en" && !lang && /[A-Za-z]/u.test(text) && !/[^\p{ASCII}\p{P}\s]/u.test(text)
  return { from: "auto", to: matches || latinEnglish ? reverse : prefs.to }
}
export function pieces(text: string, cap = 2100): string[] {
  if (text.length <= cap) return [text]
  const out: string[] = []
  let at = 0
  while (text.length - at > cap) {
    const window = text.slice(at, at + cap)
    let end = 0
    for (const m of window.matchAll(/[。！？\n]|[.!?;]\s+/gu)) end = m.index! + m[0].length
    if (end < cap / 2) end = window.lastIndexOf(" ") + 1
    if (end < cap / 2) end = cap
    if (/[\uD800-\uDBFF]/u.test(window[end - 1])) end--
    out.push(text.slice(at, at + end))
    at += end
  }
  if (at < text.length) out.push(text.slice(at))
  return out
}
