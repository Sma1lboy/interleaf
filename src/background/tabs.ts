import { type Response } from "../core/bridge"
import type { FloatActivity } from "../core/float"
import { fail } from "../core/errors"
import { blankStatus, type Action, type Line, type Status } from "../core/model"
import { startCapture, stopCapture } from "./capture"
import { allowRetry, settings } from "./store"

type MediaState = Status & { score: number; frames?: number }
interface Probe {
  tabId: number
  states: Map<number, MediaState>
}
const tickets = new Map<string, Probe>()
export function addFrame(
  ticket: string,
  tabId: number | undefined,
  frameId: number | undefined,
  state: MediaState,
) {
  const p = tickets.get(ticket)
  if (p && p.tabId === tabId && frameId !== undefined) p.states.set(frameId, state)
}
async function deliver<T>(tabId: number, action: Action, frameId = 0, inject = true): Promise<T> {
  let response: Response<T>
  try {
    response = await chrome.tabs.sendMessage(tabId, { kind: "perform", action }, { frameId })
  } catch {
    if (!inject || frameId !== 0) fail("noAccess")
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js", "float.js"] })
    } catch {
      fail("noAccess")
    }
    return deliver(tabId, action, frameId, false)
  }
  if (!response) fail("noAccess")
  if (!response.ok) fail(response.error)
  return response.value
}
async function probe(tabId: number): Promise<Status> {
  const root = await deliver<MediaState>(tabId, { op: "status" })
  if (root.frames === 0) return { ...root, frameId: 0 }
  const states = new Map<number, MediaState>([[0, root]])
  const ticket = crypto.randomUUID()
  tickets.set(ticket, { tabId, states })
  void chrome.tabs.sendMessage(tabId, { kind: "probe", ticket }).catch(() => {})
  await new Promise((r) => setTimeout(r, 42))
  tickets.delete(ticket)
  let best = 0
  let score = -1
  for (const [id, s] of states) {
    const weight = (s.audio ? 4_000_000 : s.captions ? 2_000_000 : 0) + s.score
    if (weight > score) {
      score = weight
      best = id
    }
  }
  const media = states.get(best)!
  return {
    ...states.get(0)!,
    video: media.video,
    captions: media.captions,
    source: media.source,
    ccError: media.ccError,
    audio: media.audio,
    mediaName: media.mediaName,
    frameId: best,
  }
}
export function selectedText(tabId: number) {
  return deliver<string>(tabId, { op: "selected-text" })
}
export async function openPDF(value?: string) {
  let suffix = ""
  if (value && /^(?:https?|file):\/\//i.test(value)) {
    const ticket = crypto.randomUUID()
    await chrome.storage.session.set({ ["pdf-" + ticket]: { url: value, at: Date.now() } })
    suffix = "#" + ticket
  }
  await chrome.tabs.create({ url: chrome.runtime.getURL("pdf.html") + suffix })
}
export async function tabAction(tabId: number, action: Action, frameId?: number): Promise<Status> {
  const state = await runAction(tabId, action, frameId)
  if (action.op === "page" || action.op === "captions" || action.op === "audio") {
    const activity: FloatActivity =
      action.op === "page" ? { page: state.page } : { captions: state.captions, audio: state.audio }
    void chrome.tabs.sendMessage(tabId, { kind: "float-activity", activity }, { frameId: 0 }).catch(() => {})
  }
  return state
}
async function runAction(tabId: number, action: Action, frameId?: number): Promise<Status> {
  if (action.op === "open-pdf") {
    await openPDF(action.url)
    return blankStatus
  }
  if (!Number.isInteger(tabId) || tabId < 0) fail("noAccess")
  if (action.op === "status") return probe(tabId)
  if (action.op === "audio") {
    if (!action.on) await stopCapture(tabId)
    else await startCapture(tabId, frameId ?? (await probe(tabId)).frameId ?? 0)
    return probe(tabId)
  }
  if (action.op === "captions") {
    const active =
      frameId === undefined || (action.on === undefined && !action.lines) ? await probe(tabId) : undefined
    const target = frameId ?? active?.frameId ?? 0
    if (active?.audio && action.on !== true && !action.lines) {
      await stopCapture(tabId)
      return probe(tabId)
    }
    if (target > 0 && (action.on ?? !active?.captions) && !action.lines) {
      const key = await deliver<string>(tabId, { op: "player-key" }, target)
      if (key) {
        const lines = await deliver<Line[] | undefined>(tabId, { op: "transcript", key }).catch(
          () => undefined,
        )
        if (lines?.length) action = { ...action, lines }
      }
    }
    await deliver(tabId, action, target)
    return probe(tabId)
  }
  if (action.op === "retry") allowRetry()
  const state = await deliver<Status>(tabId, action, frameId)
  if (action.op === "page") {
    void chrome.tabs
      .sendMessage(tabId, { kind: "child-page", action: { op: "page", on: state.page } })
      .catch(() => {})
  }
  return state
}
export async function broadcast(action: Action) {
  const tabs = await chrome.tabs.query({})
  await Promise.allSettled(
    tabs.map((t) => (t.id != null ? chrome.tabs.sendMessage(t.id, { kind: "perform", action }) : null)),
  )
}
export async function command(tabId: number, op: string, value?: string, frameId?: number) {
  const config = await settings()
  try {
    if (!config.service && op !== "open-pdf") return await chrome.runtime.openOptionsPage()
    if (op === "page" || op === "captions") await tabAction(tabId, { op })
    else if (op === "selection") await tabAction(tabId, { op, value }, frameId)
    else if (op === "open-pdf") await openPDF(value)
  } catch {
    await chrome.action.openPopup().catch(() => {})
  }
}
