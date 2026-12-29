import { endpointURL, resolveAPI, speechURL } from "../core/endpoint"
import { codeOf, fail, httpFault } from "../core/errors"
import { defaultModel, type Endpoint, type Pair, type Purpose, type Service } from "../core/model"
import { isFree } from "../core/free"
import { instructions } from "../core/prompt"
import { standInKey, translateLocally, wantedKey, type Pack } from "../core/local"
import { publicRequest, publicResults, checkIndex } from "./free"

export interface Payload extends Pair {
  texts: string[]
  purpose: Purpose
}
export type Run = (config: Service, payload: Payload, signal: AbortSignal) => Promise<string[]>

// Both services think before they answer unless told not to, which makes a translation slower and dearer.
// Other addresses and models may reject these fields.
function withoutThinking(url: string, model: string, format: string) {
  const { hostname } = new URL(url)
  if (hostname === "api.openai.com" && model === defaultModel.model)
    return format === "responses" ? { reasoning: { effort: "none" } } : { reasoning_effort: "none" }
  if (hostname === "api.deepseek.com" && format === "chat") return { thinking: { type: "disabled" } }
}
export function requestFor(config: Service, payload: Payload) {
  const { url, format } = resolveAPI(config)
  if (isFree(format)) return publicRequest(format, payload)
  const { model, key } = config
  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" }
  if (key) headers.Authorization = "Bearer " + key
  const system = instructions(config.prompt, payload)
  const quick = withoutThinking(url, model, format)
  const input = JSON.stringify(payload.texts)
  const user = { role: "user", content: input }
  let data: Record<string, unknown>
  switch (format) {
    case "messages":
      delete headers.Authorization
      if (key) headers["x-api-key"] = key
      headers["anthropic-version"] = "2023-06-01"
      data = { model, system, messages: [user], max_tokens: 6144, stream: false }
      break
    case "responses":
      data = { model, instructions: system, input, stream: false, store: false, ...quick }
      break
    case "list":
      data = { text_list: payload.texts, source_lang: payload.from, target_lang: payload.to }
      break
    case "deeplx":
      data = {
        text: payload.texts[0],
        source_lang: payload.from === "auto" ? "auto" : payload.from.split("-")[0].toUpperCase(),
        target_lang: payload.to === "zh-CN" ? "ZH" : payload.to.toUpperCase(),
      }
      break
    case "chat":
      data = { model, messages: [{ role: "system", content: system }, user], stream: false, ...quick }
      break
  }
  return { url, headers, body: JSON.stringify(data), format }
}
function validate(items: unknown, count: number): string[] {
  if (
    !Array.isArray(items) ||
    items.length !== count ||
    items.some((t) => typeof t !== "string" || !t.trim() || t.length > 64000)
  )
    fail("malformed")
  return items.map((t) => t.trim())
}
function unwrap(t: unknown): unknown {
  if (!t || typeof t !== "object") return t
  if (Array.isArray(t)) return t.map(unwrap)
  const v = t as Record<string, unknown>
  return unwrap(
    v.translations ?? v.translation ?? v.text ?? v.translatedText ?? v.result ?? v.data ?? v.content,
  )
}
export function parseLines(raw: string, count: number) {
  const s = raw
    .trim()
    .replace(/^<think>[\s\S]*?<\/think>\s*/i, "")
    .replace(/^```(?:json|text)?\s*\n?([\s\S]*?)\n?```$/i, "$1")
    .trim()
  if (!s || s.length > 512000) fail("malformed")
  let json: unknown
  try {
    json = JSON.parse(s)
  } catch {
    if (count === 1 && !/^[\[{]|^(?:<think>|```)/.test(s)) return [s]
    fail("malformed")
  }
  const list = unwrap(json)
  return validate(typeof list === "string" ? [list] : list, count)
}
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {}
}
function blocks(value: unknown): string {
  if (typeof value === "string") return value
  if (!Array.isArray(value)) return ""
  return value
    .flatMap((b) =>
      typeof b?.text === "string" && (!b.type || b.type === "text" || b.type === "output_text")
        ? [b.text]
        : [],
    )
    .join("")
}
export function readTranslations(
  value: unknown,
  count: number,
  format: ReturnType<typeof requestFor>["format"],
): string[] {
  if (isFree(format)) return validate(publicResults(format, value, count), count)
  if (format === "list" || format === "deeplx") {
    const rows = unwrap(value)
    return validate(typeof rows === "string" ? [rows] : rows, count)
  }
  return parseLines(modelOutput(value), count)
}
export function modelOutput(value: unknown) {
  const json = record(value)
  const choices = json.choices
  const first = record(Array.isArray(choices) ? choices[0] : null)
  if (first.finish_reason === "length" || json.status === "incomplete" || json.stop_reason === "max_tokens")
    fail("malformed")
  const text =
    blocks(record(first.message).content) ||
    blocks(first.text) ||
    blocks(json.content) ||
    blocks(json.output_text) ||
    (Array.isArray(json.output) ? json.output.map((entry) => blocks(record(entry).content)).join("") : "")
  return text.trim()
}
export async function fetchJSON(
  url: string,
  body: BodyInit,
  headers: HeadersInit,
  signal: AbortSignal,
  limitMS: number,
) {
  const clock = AbortSignal.timeout(limitMS)
  const combined = AbortSignal.any([signal, clock])
  try {
    const res = await fetch(endpointURL(url), {
      method: "POST",
      headers,
      body,
      signal: combined,
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      referrerPolicy: "no-referrer",
    })
    if (!res.ok) {
      await res.body?.cancel().catch(() => {})
      fail(httpFault(res.status))
    }
    const reader = res.body?.getReader()
    if (!reader) fail("malformed")
    let length = 0,
      value = ""
    const decoder = new TextDecoder()
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      length += chunk.value.byteLength
      if (length > 2_000_000) {
        await reader.cancel()
        fail("malformed")
      }
      value += decoder.decode(chunk.value, { stream: true })
    }
    try {
      return JSON.parse(value + decoder.decode()) as unknown
    } catch {
      fail("malformed")
    }
  } catch (error) {
    if (signal.aborted) fail("canceled")
    if (clock.aborted) fail("timeout")
    if (codeOf(error) !== "unknown") throw error
    fail("network")
  }
}
let asked = ""
// Remember what is missing and open the popup, where a click can download it. Once for each language.
function want(pack: Pack) {
  void chrome.storage.session.set({ [wantedKey]: pack })
  const key = pack.from + ">" + pack.to
  if (key === asked) return
  asked = key
  void chrome.action.openPopup().catch(() => {})
}
let standInUntil = 0
// Google's free address refuses busy users. Chrome's translator fills in for a minute, then Google is tried again.
export const translateWithStandIn: Run = async (config, payload, signal) => {
  if (config.protocol !== "google") return translate(config, payload, signal)
  let refusal: unknown = new Error("rate")
  if (Date.now() >= standInUntil)
    try {
      return await translate(config, payload, signal)
    } catch (error) {
      // A refusal can also arrive as a redirect to a page for humans, which fetch reports as a network error.
      if (signal.aborted || !["rate", "network", "timeout", "server"].includes(codeOf(error))) throw error
      refusal = error
    }
  let lines: string[]
  try {
    lines = await translateLocally(payload, signal, want)
  } catch {
    throw refusal
  }
  if (Date.now() >= standInUntil) {
    standInUntil = Date.now() + 60000
    void chrome.storage.session.set({ [standInKey]: standInUntil })
  }
  return lines
}
export const translate: Run = async (config, payload, signal) => {
  if (config.protocol === "chrome") return translateLocally(payload, signal, want)
  if (config.protocol === "deeplx" && payload.texts.length !== 1) fail("params")
  const { url, body, headers, format } = requestFor(config, payload)
  if (format === "index") await checkIndex(url, signal)
  let result: unknown
  try {
    result = await fetchJSON(url, body, headers, signal, payload.purpose === "caption" ? 15000 : 28000)
  } catch (error) {
    const reason = codeOf(error)
    if (format === "index" && reason === "network") fail("indexOffline")
    if (isFree(format) && ["malformed", "auth", "params", "notFound"].includes(reason)) fail("free")
    throw error
  }
  return readTranslations(result, payload.texts.length, format)
}
// With hints the request asks for more than every service gives: the words before, the language, and how sure
// the recogniser was. A service that refuses them answers 400, and the caller asks again without.
export async function transcribe(
  config: Endpoint,
  wav: Blob,
  signal: AbortSignal,
  hints?: { prompt: string; language?: string },
) {
  const data = new FormData()
  data.set("model", config.model)
  data.set("file", wav, "speech.wav")
  data.set("response_format", hints ? "verbose_json" : "json")
  if (hints?.prompt) data.set("prompt", hints.prompt)
  if (hints?.language) data.set("language", hints.language)
  const headers: Record<string, string> = {}
  if (config.key) headers.Authorization = "Bearer " + config.key
  const result = record(await fetchJSON(speechURL(config.url), data, headers, signal, 18000))
  if (typeof result.text !== "string" || result.text.length > 8000) fail("malformed")
  const parts = Array.isArray(result.segments) ? result.segments.map(record) : []
  const language = typeof result.language === "string" ? result.language.toLowerCase() : undefined
  if (!parts.length || parts.some((p) => typeof p.text !== "string"))
    return { text: result.text.trim(), language }
  // Whisper's own test for a passage with nobody speaking: it thinks so, and is unsure of every word it wrote.
  // A word or two it is unsure of is the same thing: "Amen." over a piano.
  const text = parts
    .filter(
      (p) =>
        !(Number(p.no_speech_prob) > 0.6 && Number(p.avg_logprob) < -1) &&
        !(Number(p.avg_logprob) < -0.6 && String(p.text).trim().length < 16),
    )
    .map((p) => p.text)
    .join("")
    .trim()
  return { text, language }
}
