import { send } from "../core/bridge"
import { fail } from "../core/errors"
import type { Action } from "../core/model"
import { allowed, settings } from "./store"

interface Capture {
  tabId: number
  frameId: number
  token: string
}
async function active(): Promise<Capture | undefined> {
  const { audio } = (await chrome.storage.session.get("audio")) as { audio?: Capture }
  return audio
}
async function deliver(session: Capture, action: Action) {
  const { tabId, frameId } = session
  return chrome.tabs.sendMessage(tabId, { kind: "perform", action }, { frameId })
}
export async function stopCapture(tabId?: number, reason?: string, frameId?: number) {
  const ctx = await active()
  if (
    !ctx ||
    (tabId !== undefined && ctx.tabId !== tabId) ||
    (frameId !== undefined && ctx.frameId !== frameId)
  )
    return
  await chrome.storage.session.remove("audio")
  await Promise.allSettled([
    chrome.runtime.sendMessage({ to: "offscreen", cmd: "stop", token: ctx.token }),
    chrome.action.setBadgeText({ tabId: ctx.tabId, text: "" }),
    deliver(ctx, { op: "audio", on: false }),
  ])
  if (reason) await deliver(ctx, { op: "problem", error: reason }).catch(() => {})
  if (!(await active()) && (await chrome.offscreen.hasDocument()))
    await chrome.offscreen.closeDocument().catch(() => {})
}
export async function acceptLine(
  kind: string,
  token: string,
  text: string,
  translated: string,
  error?: string,
) {
  const ctx = await active()
  if (!ctx || ctx.token !== token) return
  if (kind === "speech-ended") {
    await stopCapture(ctx.tabId, error)
    return
  }
  try {
    await deliver(ctx, { op: "spoken", text, translated })
  } catch {
    await stopCapture(ctx.tabId)
  }
}
let starting = false
export async function startCapture(tabId: number, frameId: number) {
  if (starting) fail("audioBusy")
  starting = true
  try {
    const { speech, prefs, service } = await settings()
    if (!service) fail("config")
    if (!speech) fail("noSpeech")
    await allowed(speech)
    await allowed(service)
    if (await active()) fail("audioBusy")
    const { active: isActive } = await chrome.tabs.get(tabId)
    if (!isActive) fail("capture")
    const session = { tabId, frameId, token: crypto.randomUUID() }
    await chrome.storage.session.set({ audio: session })
    try {
      if (!(await chrome.offscreen.hasDocument()))
        await chrome.offscreen.createDocument({
          url: "offscreen.html",
          reasons: [chrome.offscreen.Reason.USER_MEDIA],
          justification:
            "Translate the active tab’s audio only while the user has turned on live transcription.",
        })
      const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId })
      await send({
        to: "offscreen",
        cmd: "start",
        streamId,
        token: session.token,
        speech,
        pair: { from: prefs.from, to: prefs.to },
      })
      if ((await active())?.token !== session.token) fail("canceled")
      const applied = await deliver(session, { op: "audio", on: true })
      if (!applied?.ok) fail("capture")
      await chrome.action.setBadgeBackgroundColor({ tabId, color: "#b5532f" })
      await chrome.action.setBadgeText({ tabId, text: "●" })
    } catch {
      await stopCapture(tabId)
      fail("capture")
    }
  } finally {
    starting = false
  }
}
chrome.tabs.onRemoved.addListener((tabId) => {
  void stopCapture(tabId)
})
chrome.tabs.onUpdated.addListener((tabId, delta) => {
  if (delta.status === "loading" || delta.url) void stopCapture(tabId)
})
chrome.tabCapture.onStatusChanged.addListener((info) => {
  if (info.status === "stopped" || info.status === "error")
    void stopCapture(info.tabId, info.status === "error" ? "capture" : undefined)
})
