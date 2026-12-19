import { normalize, originPermission } from "../core/endpoint"
import { fail } from "../core/errors"
import { defaults, validPrefs, type Settings, type Endpoint, type Preferences } from "../core/model"
import { TranslationQueue } from "./queue"

const ready = chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" })
let current: Promise<Settings> | undefined
let queue: TranslationQueue | undefined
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
  queue?.reset()
  queue = undefined
}
export async function getQueue() {
  const info = await settings()
  if (!info.service) fail("config")
  if (!queue) {
    await allowed(info.service)
    if (info !== (await settings())) return getQueue()
    queue ??= new TranslationQueue(info.service)
  }
  return queue
}
export async function save(value: Settings) {
  if (!validPrefs(value.prefs)) fail("params")
  const info: Settings = {
    service: value.service ? normalize(value.service) : null,
    speech: value.speech ? normalize(value.speech) : null,
    prefs: value.prefs,
  }
  for (const entry of [info.service, info.speech]) if (entry) await allowed(entry)
  await chrome.storage.local.set({ settings: info })
  current = Promise.resolve(info)
  clearCache()
  return info
}
export async function updatePrefs(prefs: Preferences) {
  if (!validPrefs(prefs)) fail("params")
  const info = { ...(await settings()), prefs }
  await chrome.storage.local.set({ settings: info })
  current = Promise.resolve(info)
  return info
}
