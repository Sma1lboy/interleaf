import { apertiumCode, apertiumSources, freeSources, type FreeSource } from "../core/free"
import { fail } from "../core/errors"
import type { Payload } from "./transport"

export function publicRequest(id: FreeSource, { from, to, texts }: Payload) {
  if (id === "chrome") return fail("params")
  const source = freeSources[id]
  const url = new URL(source.url)
  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
  }
  if (!texts.length || texts.length > source.batch || texts.some((t) => !t.trim())) fail("params")
  const form = new URLSearchParams()
  switch (id) {
    case "google":
      if (texts.length > 1 && texts.some((t) => /[\r\n]/.test(t))) fail("params")
      url.search = new URLSearchParams({ client: "gtx", sl: from, tl: to, dt: "t", dj: "1" }).toString()
      form.set("q", texts.join("\n"))
      break
    case "mymemory":
      if (new TextEncoder().encode(texts[0]).length > 500) fail("size")
      form.set("langpair", (from === "auto" ? "autodetect" : from) + "|" + to)
      form.set("q", texts[0])
      break
    case "apertium": {
      const sources = apertiumSources(to)
      const src = from === "auto" ? sources[0] : from
      if (!src || !sources.includes(src)) fail("pair")
      form.set("langpair", apertiumCode(src) + "|" + apertiumCode(to))
      form.set("format", "txt")
      form.set("markUnknown", "no")
      form.set("q", texts[0])
      break
    }
    case "index":
      headers["Content-Type"] = "application/json"
      headers["X-Rove-Index"] = "1"
      return { format: id, url: url.href, headers, body: JSON.stringify({ from, to, texts }) }
  }
  return { format: id, url: url.href, headers, body: form.toString() }
}

export async function checkIndex(url: string, signal: AbortSignal) {
  try {
    const r = await fetch(new URL("/ready", url), {
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.any([signal, AbortSignal.timeout(1600)]),
    })
    await r.body?.cancel()
    if (!r.ok || r.headers.get("X-Rove-Index") !== "1") fail("indexOffline")
  } catch {
    fail(signal.aborted ? "canceled" : "indexOffline")
  }
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail("free")
  return value as Record<string, unknown>
}

function entities(text: string) {
  const named: Record<string, string> = { quot: '"', amp: "&", apos: "'", lt: "<", gt: ">", nbsp: "\u00a0" }
  return text.replace(/&(quot|amp|apos|lt|gt|nbsp|#\d{1,7}|#x[0-9a-fA-F]{1,6});/g, (all, entity: string) => {
    if (named[entity]) return named[entity]
    const n = entity.startsWith("#x") ? parseInt(entity.slice(2), 16) : Number(entity.slice(1))
    return n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : all
  })
}

export function publicResults(id: FreeSource, data: unknown, count: number): unknown {
  const result = object(data)
  if (id === "google") {
    if (!Array.isArray(result.sentences) || !result.sentences.length) fail("free")
    const text = result.sentences
      .map((x) => {
        const part = object(x).trans
        if (typeof part !== "string") fail("free")
        return part
      })
      .join("")
    return count === 1 ? [text] : text.trim().split(/\r?\n/)
  }
  if (id === "index") {
    if (result.error === "alignment") fail("malformed")
    if (!Array.isArray(result.translations)) fail("free")
    return result.translations
  }
  const status = Number(result.responseStatus)
  if (result.quotaFinished === true || status === 429) fail("quota")
  if (status !== 200) {
    if (status === 400 || status === 451) fail("pair")
    fail("free")
  }
  const text = object(result.responseData).translatedText
  if (typeof text !== "string") fail("free")
  if (id === "mymemory" && /^MYMEMORY WARNING/i.test(text.trim())) fail("quota")
  return [id === "mymemory" ? entities(text) : text]
}
