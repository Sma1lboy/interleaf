import { reply } from "../core/bridge"
import { normalize } from "../core/endpoint"
import { fail } from "../core/errors"
import {
  localize,
  type Locale,
  safeSettings,
  sameEndpoint,
  type Action,
  type Preferences,
  type Service,
  type Settings,
} from "../core/model"
import { acceptLine, resetCapture, stopCapture } from "./capture"
import { extensionPage, openPort } from "./connections"
import { addFrame, broadcast, command, selectedText, tabAction } from "./tabs"
import { allowed, allowRetry, clearCache, save, settings, updatePrefs } from "./store"
import { translate } from "./transport"
import { floatAction, hiddenSites } from "./float"
import type { FloatIntent } from "../core/float"
import { selectApertiumPair } from "../core/free"

const greetings: Record<string, string> = {
  en: "Good morning.",
  es: "Buenos días.",
  fr: "Bonjour.",
  it: "Buongiorno.",
  pt: "Bom dia.",
  ru: "Доброе утро.",
  uk: "Доброго ранку.",
  da: "Godmorgen.",
  no: "God morgen.",
  sv: "God morgon.",
  id: "Selamat pagi.",
  ms: "Selamat pagi.",
}

async function main(
  m: {
    kind: string
    intent: FloatIntent
    info: Settings
    service: Service
    prefs: Preferences
    tabId: number
    frameId?: number
    action: Action
  },
  sender: chrome.runtime.MessageSender,
) {
  if (m.kind === "public") return safeSettings(await settings())
  if (m.kind === "float") return floatAction(m.intent, sender)
  if (m.kind === "options") return chrome.runtime.openOptionsPage()
  if (m.kind === "seek-capture" && sender.tab?.id !== undefined)
    return resetCapture(sender.tab.id, sender.frameId)
  if (m.kind === "end-capture" && sender.tab?.id !== undefined)
    return stopCapture(sender.tab.id, undefined, sender.frameId)
  if (!extensionPage(sender)) fail("access")
  switch (m.kind) {
    case "float-count":
      return hiddenSites()
    case "float-clear":
      return hiddenSites(true)
    case "retry":
      return allowRetry()
    case "selected":
      return selectedText(m.tabId)
    case "settings":
      return settings()
    case "save": {
      const old = await settings()
      const reset = !sameEndpoint(old.service, m.info.service)
      if (reset || !sameEndpoint(old.speech, m.info.speech)) await stopCapture()
      const info = await save(m.info)
      if (old.prefs.locale !== info.prefs.locale) await updateMenus(info.prefs.locale)
      await broadcast({ op: "prefs", settings: safeSettings(info), reset })
      return info
    }
    case "prefs": {
      const info = await updatePrefs(m.prefs)
      await broadcast({ op: "prefs", settings: safeSettings(info) })
      return info.prefs
    }
    case "action":
      return tabAction(m.tabId, m.action, m.frameId)
    case "test": {
      const svc = normalize(m.service)
      await allowed(svc)
      const start = Date.now()
      const pair =
        svc.protocol === "apertium" && m.prefs
          ? selectApertiumPair(m.prefs)
          : svc.protocol === "chrome" && m.prefs
            ? { from: "en" as const, to: m.prefs.to === "en" ? ("zh-CN" as const) : m.prefs.to }
            : ({ from: "en", to: "zh-CN" } as const)
      const [answer] = await translate(
        svc,
        { texts: [greetings[pair.from]], ...pair, purpose: "text" },
        new AbortController().signal,
      )
      return { answer, elapsed: Date.now() - start }
    }
    default:
      fail("params")
  }
}
chrome.runtime.onConnect.addListener(openPort)
chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (!msg || sender.id !== chrome.runtime.id || msg.to === "offscreen") return
  if (msg.kind === "frame") {
    addFrame(msg.ticket, sender.tab?.id, sender.frameId, msg.data)
    respond({ ok: true })
    return
  }
  if (msg.kind === "speech-line" || msg.kind === "speech-mood" || msg.kind === "speech-ended") {
    if (sender.url === chrome.runtime.getURL("offscreen.html")) return reply(acceptLine(msg), respond)
    return
  }
  return reply(main(msg, sender), respond)
})
chrome.permissions.onRemoved.addListener(() => {
  clearCache()
  void stopCapture()
})
function updateMenus(locale: Locale) {
  const tr = localize(locale)
  return chrome.contextMenus.removeAll().then(() => {
    chrome.contextMenus.create({
      id: "page",
      title: tr("翻译网页 / 恢复原文", "Translate page / show original"),
      contexts: ["page"],
    })
    chrome.contextMenus.create({
      id: "selection",
      title: tr("翻译所选文字或输入内容", "Translate selection or input"),
      contexts: ["selection", "editable"],
    })
    chrome.contextMenus.create({
      id: "captions",
      title: tr("双语字幕", "Bilingual captions"),
      contexts: ["video"],
    })
    chrome.contextMenus.create({
      id: "open-pdf",
      title: tr("打开双页 PDF", "Open side-by-side PDF"),
      contexts: ["link"],
      targetUrlPatterns: ["*://*/*.pdf*", "*://*/*.PDF*", "*://*/pdf/*", "*://*/pdf?*"],
    })
  })
}
const refreshMenus = () => void settings().then((info) => updateMenus(info.prefs.locale))
chrome.runtime.onInstalled.addListener(refreshMenus)
// Menu titles outlive the browser session, and its language can change between sessions.
chrome.runtime.onStartup.addListener(refreshMenus)
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (tab?.id == null) return
  const value =
    info.menuItemId === "open-pdf"
      ? info.linkUrl || info.pageUrl
      : info.editable
        ? undefined
        : info.selectionText
  void command(tab.id, String(info.menuItemId), value, info.frameId)
})
chrome.commands.onCommand.addListener((name, tab) => {
  if (tab?.id != null) void command(tab.id, name)
})
