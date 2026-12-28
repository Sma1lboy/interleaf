import type { FloatIntent, FloatConfig, FloatActivity } from "../core/float"
import { defaultPosition } from "../core/float"
import { fail } from "../core/errors"
import { safeSettings } from "../core/model"
import { settings, updatePrefs } from "./store"
import { broadcast, tabAction } from "./tabs"

const prefix = "float-hidden/"
const positionKey = "float-position"

// Store only deliberate exclusions. Other tabs never receive a list of visited or hidden sites.
async function refreshButtons() {
  const tabs = await chrome.tabs.query({})
  await Promise.allSettled(
    tabs.map((t) =>
      t.id == null || t.discarded
        ? null
        : chrome.tabs.sendMessage(t.id, { kind: "float-refresh" }, { frameId: 0 }),
    ),
  )
}

export async function hiddenSites(restore = false) {
  const keys = (await chrome.storage.local.getKeys()).filter((k) => k.startsWith(prefix))
  if (restore && keys.length) {
    await chrome.storage.local.remove(keys)
    void refreshButtons()
    return 0
  }
  return keys.length
}

function validPosition(value: unknown): value is number {
  return typeof value === "number" && value >= 0 && value <= 1
}

async function panel() {
  try {
    await chrome.action.openPopup()
  } catch {
    await chrome.runtime.openOptionsPage()
  }
}

// Only accept actions from the top-level content script, on its own tab and host.
// No caller-supplied tab IDs, URLs, audio capture options or translate payloads.
export async function floatAction(intent: FloatIntent, sender: chrome.runtime.MessageSender) {
  const id = sender.tab?.id
  if (id == null || sender.frameId !== 0 || !sender.url || !/^https?:\/\//i.test(sender.url)) fail("access")
  const siteKey = prefix + new URL(sender.url).hostname
  switch (intent.op) {
    case "init": {
      const [info, local] = await Promise.all([settings(), chrome.storage.local.get([positionKey, siteKey])])
      const { floating, theme, locale } = info.prefs
      const position = local[positionKey]
      return {
        enabled: floating,
        hidden: local[siteKey] === true,
        position: validPosition(position) ? position : defaultPosition,
        ready: !!info.service,
        theme,
        locale,
      } satisfies FloatConfig
    }
    case "move":
      if (!validPosition(intent.position)) fail("params")
      await chrome.storage.local.set({ [positionKey]: intent.position })
      void refreshButtons()
      return
    case "show":
    case "hide":
      if (intent.op === "show") await chrome.storage.local.remove(siteKey)
      else await chrome.storage.local.set({ [siteKey]: true })
      void refreshButtons()
      return
    case "hide-all": {
      const { prefs } = await settings()
      const info = await updatePrefs({ ...prefs, floating: false })
      await broadcast({ op: "prefs", settings: safeSettings(info) })
      return
    }
    case "panel":
      return panel()
    case "page":
    case "captions": {
      if (!sender.tab?.active) fail("noAccess")
      const info = await settings()
      if (!info.service) return panel()
      if (!info.prefs.floating || (await chrome.storage.local.get(siteKey))[siteKey]) fail("access")
      if (intent.op === "page") {
        const { page } = await tabAction(id, { op: "page" })
        return { page } satisfies FloatActivity
      }
      const { captions, audio, source } = await tabAction(id, { op: "captions" })
      return { captions, audio, waiting: captions && source === "none" }
    }
    default:
      fail("params")
  }
}
