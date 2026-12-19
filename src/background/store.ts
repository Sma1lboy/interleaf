import { normalize, originPermission } from "../core/endpoint"
import { fail } from "../core/errors"
import { defaults, validPrefs, type Settings, type Endpoint, type Preferences } from "../core/model"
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
          service: settings.service ?? null,
          speech: settings.speech ?? null,
          prefs: { ...defaults.prefs, ...settings.prefs },
        }
      : structuredClone(defaults)
  })
  return current
}
export async function allowed(endpoint: Endpoint) {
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
    return (queue = new TranslationQueue(service))
  })().finally(() => {
    if (generation === version) opening = undefined
  })
  return opening
}
export async function save(value: Settings) {
  if (!validPrefs(value.prefs)) fail("params")
  const info: Settings = {
    service: value.service ? normalize(value.service) : null,
    speech: value.speech ? normalize(value.speech) : null,
    prefs: value.prefs,
  }
  const previous = await settings()
  const changed = JSON.stringify(previous.service) !== JSON.stringify(info.service)
  for (const entry of [info.service, info.speech]) if (entry) await allowed(entry)
  await chrome.storage.local.set({ settings: info })
  current = Promise.resolve(info)
  if (changed) clearCache()
  else allowRetry()
  return info
}
export async function updatePrefs(prefs: Preferences) {
  if (!validPrefs(prefs)) fail("params")
  const info = { ...(await settings()), prefs }
  await chrome.storage.local.set({ settings: info })
  current = Promise.resolve(info)
  return info
}
