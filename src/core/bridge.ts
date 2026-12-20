import { codeOf, fail, type Fault } from "./errors"
import type { Pair, Purpose } from "./model"

export type Response<T> = { ok: true; value: T } | { ok: false; error: Fault }
export async function send<T>(message: unknown): Promise<T> {
  let result: Response<T>
  try {
    result = await chrome.runtime.sendMessage(message)
  } catch {
    fail("disconnected")
  }
  if (!result) fail("disconnected")
  if (!result.ok) fail(result.error)
  return result.value
}
export function reply<T>(job: Promise<T>, respond: (res: Response<T>) => void) {
  void job.then(
    (value) => respond({ ok: true, value }),
    (e) => respond({ ok: false, error: codeOf(e) }),
  )
  return true
}
export interface Request extends Pair {
  id: number
  text: string
  purpose: Purpose
}
export type Answer = { id: number; text: string; error?: never } | { id: number; text?: never; error: Fault }
let serial = 0
const pending = new Map<number, { complete: (a: Answer) => void }>()
let connection: chrome.runtime.Port | undefined
let closing: ReturnType<typeof setTimeout> | undefined
function connect() {
  clearTimeout(closing)
  if (connection) return connection
  const current = chrome.runtime.connect({ name: "translations" })
  current.onMessage.addListener((answer: Answer) => pending.get(answer.id)?.complete(answer))
  current.onDisconnect.addListener(() => {
    void chrome.runtime.lastError
    if (connection !== current) return
    connection = undefined
    for (const [id, job] of pending) job.complete({ id, error: "disconnected" })
  })
  connection = current
  return current
}
export function translateText(
  text: string,
  { from, to, revision }: Pair,
  purpose: Purpose,
  signal?: AbortSignal,
): Promise<string> {
  if (signal?.aborted) return Promise.reject(new Error("canceled"))
  if (!text.trim()) return Promise.resolve("")
  return new Promise((resolve, reject) => {
    const id = ++serial
    const done = ({ error, text }: Answer) => {
      signal?.removeEventListener("abort", stop)
      pending.delete(id)
      if (!pending.size && connection) {
        closing = setTimeout(() => {
          if (!pending.size) {
            connection?.disconnect()
            connection = undefined
          }
        }, 1800)
      }
      if (error) reject(new Error(error))
      else resolve(text!)
    }
    const stop = () => {
      try {
        connection?.postMessage({ cancel: id })
      } catch {}
      done({ id, error: "canceled" })
    }
    signal?.addEventListener("abort", stop, { once: true })
    pending.set(id, { complete: done })
    try {
      connect().postMessage({ id, purpose, from, to, revision, text } satisfies Request)
    } catch {
      done({ id, error: "disconnected" })
    }
  })
}
