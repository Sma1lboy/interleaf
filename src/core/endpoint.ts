import { fail } from "./errors"
import { freeService, isFree } from "./free"
import type { Endpoint, Service } from "./model"
const local = new Set(["localhost", "127.0.0.1", "[::1]"])
export function endpointURL(value: string): URL {
  let u: URL
  try {
    u = new URL(value.trim())
  } catch {
    return fail("url")
  }
  if (u.protocol !== "https:" && !(u.protocol === "http:" && local.has(u.hostname))) fail("url")
  if (
    u.username ||
    u.password ||
    u.hash ||
    [...u.searchParams.keys()].some((k) => /(token|secret|password|credential|key|auth|signature)/i.test(k))
  )
    fail("query")
  return u
}
export function originPermission(value: string): string {
  const u = endpointURL(value)
  return u.protocol + "//" + u.hostname + "/*"
}
export function normalize(entry: Service): Service
export function normalize(entry: Endpoint): Endpoint
export function normalize(entry: Endpoint): Endpoint {
  if ("protocol" in entry && isFree(entry.protocol)) return freeService(entry.protocol)
  const u = endpointURL(entry.url)
  const model = entry.model.trim()
  const key = entry.key.trim()
  if (!model && (!("protocol" in entry) || entry.protocol === "chat")) fail("model")
  if (model.length > 200 || /[\u0000-\u001f]/.test(model)) fail("model")
  if (key.length > 4096 || /[^\x21-\x7e]/.test(key)) fail("key")
  if ("protocol" in entry && !["chat", "list", "deeplx"].includes(String(entry.protocol))) fail("params")
  if ("prompt" in entry && String(entry.prompt ?? "").length > 4000) fail("params")
  return { ...entry, url: u.href, model, key }
}
export function resolveAPI(service: Service) {
  if (isFree(service.protocol)) return { url: freeService(service.protocol).url, format: service.protocol }
  const u = endpointURL(service.url)
  if (service.protocol !== "chat") return { url: u.href, format: service.protocol }
  const path = u.pathname.replace(/\/+$/, "")
  const format = /\/responses$/i.test(path) ? "responses" : /\/messages$/i.test(path) ? "messages" : "chat"
  if (!path) u.pathname = "/v1/chat/completions"
  else if (
    !/\/(?:chat\/completions|responses|messages)$/i.test(path) &&
    (u.pathname.endsWith("/") || /\/(?:v\d+(?:beta\d*)?|openai|api|compatible-mode)$/i.test(path))
  )
    u.pathname = path + "/chat/completions"
  return { url: u.href, format } as const
}
export function speechURL(value: string) {
  const url = endpointURL(value)
  const path = url.pathname.replace(/\/+$/, "")
  if (!path) url.pathname = "/v1/audio/transcriptions"
  else if (/\/v\d+$/.test(path)) url.pathname = path + "/audio/transcriptions"
  return url.href
}
