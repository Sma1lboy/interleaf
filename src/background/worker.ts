import { reply } from "../core/bridge"
import { normalize } from "../core/endpoint"
import { fail } from "../core/errors"
import { safeSettings, type Action, type Preferences, type Service, type Settings } from "../core/model"
import { acceptLine, stopCapture } from "./capture"
import { extensionPage, openPort } from "./connections"
import { addFrame, broadcast, command, tabAction } from "./tabs"
import { allowed, clearCache, save, settings, updatePrefs } from "./store"
import { translate } from "./transport"

async function main(
  m: {
    kind: string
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
  if (m.kind === "options") return chrome.runtime.openOptionsPage()
  if (m.kind === "end-capture" && sender.tab?.id !== undefined)
    return stopCapture(sender.tab.id, undefined, sender.frameId)
  if (!extensionPage(sender)) fail("access")
  switch (m.kind) {
    case "settings":
      return settings()
    case "save": {
      const old = await settings()
      const reset = JSON.stringify(old.service) !== JSON.stringify(m.info.service)
      if (reset || JSON.stringify(old.speech) !== JSON.stringify(m.info.speech)) await stopCapture()
      const info = await save(m.info)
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
      const [answer] = await translate(
        svc,
        { texts: ["Good morning."], from: "en", to: "zh-CN", purpose: "text" },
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
  if (msg.kind === "speech-line" || msg.kind === "speech-ended") {
    if (sender.url === chrome.runtime.getURL("offscreen.html"))
      return reply(acceptLine(msg.kind, msg.token, msg.text, msg.translated, msg.error), respond)
    return
  }
  return reply(main(msg, sender), respond)
})
chrome.permissions.onRemoved.addListener(() => {
  clearCache()
  void stopCapture()
})
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: "page", title: "翻译网页 / 恢复原文", contexts: ["page"] })
    chrome.contextMenus.create({
      id: "selection",
      title: "翻译所选文字或输入内容",
      contexts: ["selection", "editable"],
    })
    chrome.contextMenus.create({ id: "captions", title: "双语字幕", contexts: ["video"] })
    chrome.contextMenus.create({
      id: "open-pdf",
      title: "打开双页 PDF",
      contexts: ["link"],
      targetUrlPatterns: ["*://*/*.pdf*", "*://*/*.PDF*"],
    })
  })
})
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
