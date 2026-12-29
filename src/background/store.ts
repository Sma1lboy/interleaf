import { normalize, originPermission } from "../core/endpoint"
import { fail } from "../core/errors"
import { isFree, usesPublicCors, apertiumSources } from "../core/free"
import {
  defaults,
  validPrefs,
  sameEndpoint,
  type Settings,
  type Endpoint,
  type Preferences,
} from "../core/model"
import { translateWithStandIn } from "./transport"
import { TranslationQueue } from "./queue"

const ready = chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" })
let current: Promise<Settings> | undefined
let queue: TranslationQueue | undefined
let opening: Promise<TranslationQueue> | undefined
let generation = 0
export function settings(): Promise<Settings> {
  current ??= ready.then(async () => {
    const { settings } = (await chrome.storage.local.get("settings")) as { settings?: Settings }
    return settings
      ? {
          service:
            settings.service && isFree(settings.service.protocol)
              ? normalize(settings.service)
              : (settings.service ?? null),
          ...(settings.custom && !isFree(settings.custom.protocol) ? { custom: settings.custom } : {}),
          ...(settings.previousPair ? { previousPair: settings.previousPair } : {}),
          speech: settings.speech ?? null,
          prefs: { ...defaults.prefs, ...settings.prefs },
        }
      : structuredClone(defaults)
  })
  return current
}
export async function allowed(endpoint: Endpoint) {
  // The three remote presets allow uncredentialed CORS. No new host permission is necessary.
  if (usesPublicCors(endpoint)) return
  if (!(await chrome.permissions.contains({ origins: [originPermission(endpoint.url)] }))) fail("access")
}
export function clearCache() {
  generation++
  opening = undefined
  queue?.reset()
  queue = undefined
}
export function allowRetry() {
  queue?.retry()
}
export function getQueue(): Promise<TranslationQueue> {
  if (queue) return Promise.resolve(queue)
  if (opening) return opening
  const version = generation
  opening = (async () => {
    const { service } = await settings()
    if (!service) fail("config")
    await allowed(service)
    if (generation !== version) fail("canceled")
    return (queue = new TranslationQueue(service, translateWithStandIn))
  })().finally(() => {
    if (generation === version) opening = undefined
  })
  return opening
}
let writing = Promise.resolve()
function serialize<T>(fn: () => Promise<T>) {
  const next = writing.then(fn)
  writing = next.then(
    () => {},
    () => {},
  )
  return next
}
export function save(value: Settings) {
  return serialize(() => writeSettings(value))
}
async function writeSettings(value: Settings) {
  if (!validPrefs(value.prefs)) fail("params")
  const info: Settings = {
    service: value.service ? normalize(value.service) : null,
    speech: value.speech ? normalize(value.speech) : null,
    prefs: { ...value.prefs },
  }
  const previous = await settings()
  if (info.service && isFree(info.service.protocol)) {
    const custom = previous.service && !isFree(previous.service.protocol) ? previous.service : previous.custom
    if (custom) info.custom = custom
  }
  if (info.service?.protocol === "apertium") {
    if (info.prefs.from === "auto" || !apertiumSources(info.prefs.to).includes(info.prefs.from)) fail("pair")
    const { from, to } = previous.prefs
    info.previousPair = previous.previousPair ?? { from, to }
  }
  const changed = !sameEndpoint(previous.service, info.service)
  info.prefs.revision = (previous.prefs.revision ?? 0) + Number(changed)
  for (const entry of [info.service, info.speech]) if (entry) await allowed(entry)
  await chrome.storage.local.set({ settings: info })
  current = Promise.resolve(info)
  if (changed) clearCache()
  else allowRetry()
  return info
}
export function updatePrefs(prefs: Preferences) {
  return serialize(() => writePrefs(prefs))
}
async function writePrefs(prefs: Preferences) {
  if (!validPrefs(prefs)) fail("params")
  const previous = await settings()
  if (prefs.revision !== previous.prefs.revision) fail("canceled")
  const info = { ...previous, prefs }
  if (
    info.service?.protocol === "apertium" &&
    (prefs.from === "auto" || !apertiumSources(prefs.to).includes(prefs.from))
  )
    fail("pair")
  await chrome.storage.local.set({ settings: info })
  current = Promise.resolve(info)
  return info
}
