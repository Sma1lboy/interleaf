import type { Request, Answer } from "../core/bridge"
import { codeOf, fail } from "../core/errors"
import { validPair } from "../core/model"
import { getQueue, settings } from "./store"

export function extensionPage(sender: chrome.runtime.MessageSender | undefined) {
  return sender?.id === chrome.runtime.id && !!sender.url?.startsWith(chrome.runtime.getURL(""))
}
export function openPort(port: chrome.runtime.Port) {
  if (port.name !== "translations" || port.sender?.id !== chrome.runtime.id) {
    port.disconnect()
    return
  }
  const jobs = new Map<number, AbortController>()
  const client = port.sender
  const scope = client.documentId || String(client.tab?.id ?? "ui")
  let disposed = false
  function send(answer: Answer) {
    if (!disposed)
      try {
        port.postMessage(answer)
      } catch {}
  }
  async function handle(r: Request, controller: AbortController) {
    try {
      if (
        !Number.isSafeInteger(r.id) ||
        !validPair(r) ||
        !["input", "page", "caption", "text", "selection", "pdf"].includes(r.purpose)
      )
        fail("params")
      if (typeof r.text !== "string" || !r.text.trim() || r.text.length > 32000 || jobs.size > 256)
        fail("size")
      if (!extensionPage(client) && (!client.tab || r.purpose === "pdf" || r.purpose === "text"))
        fail("access")
      const queue = await getQueue()
      if (r.revision !== (await settings()).prefs.revision) fail("canceled")
      const text = await queue.request(r.text, r, r.purpose, controller.signal, scope)
      send({ id: r.id, text })
    } catch (error) {
      send({ id: r.id, error: codeOf(error) })
    } finally {
      jobs.delete(r.id)
    }
  }
  port.onMessage.addListener((m: Request | { cancel: number }) => {
    if (!m || typeof m !== "object") return
    if ("cancel" in m) {
      jobs.get(m.cancel)?.abort()
      return
    }
    if (jobs.has(m.id)) return
    const controller = new AbortController()
    jobs.set(m.id, controller)
    void handle(m, controller)
  })
  port.onDisconnect.addListener(() => {
    void chrome.runtime.lastError
    disposed = true
    for (const job of jobs.values()) job.abort()
    jobs.clear()
  })
}
