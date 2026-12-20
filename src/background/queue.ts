import { codeOf, fail, type Fault } from "../core/errors"
import { pieces, scriptOf } from "../core/language"
import { isFree, freeSources } from "../core/free"
import type { Service, Pair, Purpose } from "../core/model"
import { translate, type Run } from "./transport"

type Waiting = { resolve: (s: string) => void; reject: (err: unknown) => void }
interface Job extends Pair {
  key: string
  group: string
  text: string
  purpose: Purpose
  waiters: Set<Waiting>
  priority: number
  batch?: Batch
}
type Batch = { items: Job[]; controller: AbortController }
const priority: Record<Purpose, number> = { caption: 0, input: 1, selection: 1, text: 1, page: 2, pdf: 2 }
const maxCount: Record<Purpose, number> = { caption: 8, input: 1, selection: 1, text: 1, page: 8, pdf: 6 }

class Memory {
  private values = new Map<string, string>()
  private size = 0
  get(key: string) {
    const value = this.values.get(key)
    if (value) {
      this.values.delete(key)
      this.values.set(key, value)
    }
    return value
  }
  set(key: string, value: string) {
    if (this.values.has(key)) return
    this.size += key.length + value.length
    this.values.set(key, value)
    while (this.size > 1_500_000 || this.values.size > 2400) {
      const first = this.values.keys().next().value!
      this.size -= first.length + this.values.get(first)!.length
      this.values.delete(first)
    }
  }
  clear() {
    this.size = 0
    this.values.clear()
  }
}
function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const id = setTimeout(() => {
      signal.removeEventListener("abort", stop)
      resolve()
    }, ms)
    const stop = () => {
      clearTimeout(id)
      reject(new Error("canceled"))
    }
    if (signal.aborted) stop()
    else signal.addEventListener("abort", stop, { once: true })
  })
}
export class TranslationQueue {
  private cache = new Memory()
  private jobs = new Map<string, Job>()
  private batches = new Set<Batch>()
  private timer?: ReturnType<typeof setTimeout>
  private closed = false
  private cooldown?: { until: number; reason: Fault }
  private nextRequest = 0
  private blocked?: Fault
  constructor(
    private service: Service,
    private run: Run = translate,
  ) {}
  retry() {
    this.cooldown = undefined
    this.blocked = undefined
  }
  reset() {
    this.closed = true
    clearTimeout(this.timer)
    for (const batch of this.batches) batch.controller.abort()
    for (const job of this.jobs.values()) this.finish(job, null, new Error("canceled"))
    this.cache.clear()
  }
  get size() {
    return this.jobs.size
  }
  private refusal() {
    if (this.cooldown && performance.now() >= this.cooldown.until) this.cooldown = undefined
    return this.blocked ?? this.cooldown?.reason
  }
  async request(text: string, pair: Pair, purpose: Purpose, signal: AbortSignal, scope = "") {
    if (signal.aborted || this.closed) fail("canceled")
    const parts = pieces(
      text,
      purpose === "caption" ? 700 : 2100,
      this.service.protocol === "mymemory" ? 500 : undefined,
    )
    const outputs = await Promise.all(
      parts.map((part) => this.enqueue(part.trim(), pair, purpose, signal, scope)),
    )
    return outputs
      .map(
        (value, i) =>
          value +
          (i < outputs.length - 1 && /\s$/u.test(parts[i]) ? (parts[i].endsWith("\n") ? "\n" : " ") : ""),
      )
      .join("")
  }
  private enqueue(
    text: string,
    pair: Pair,
    purpose: Purpose,
    signal: AbortSignal,
    scope: string,
  ): Promise<string> {
    if (!text) return Promise.resolve("")
    const script = this.service.protocol === "google" && pair.from === "auto" ? scriptOf(text) : null
    const group = JSON.stringify([scope, purpose, pair.from, pair.to, script])
    const key = group + text
    const saved = this.cache.get(key)
    if (saved !== undefined) return Promise.resolve(saved)
    const refusal = this.refusal()
    if (refusal) return Promise.reject(new Error(refusal))
    if (this.jobs.size >= 1000) return Promise.reject(new Error("rate"))
    let job = this.jobs.get(key)
    if (!job) {
      job = {
        key,
        group,
        text,
        purpose,
        from: pair.from,
        to: pair.to,
        waiters: new Set(),
        priority: priority[purpose],
      }
      this.jobs.set(key, job)
    }
    const target = job
    const { promise, resolve, reject } = Promise.withResolvers<string>()
    const waiter = { resolve, reject }
    const cancel = () => {
      reject(new Error("canceled"))
      target.waiters.delete(waiter)
      if (target.waiters.size === 0) {
        if (this.jobs.get(key) === target) this.jobs.delete(key)
        const batch = target.batch
        if (batch && batch.items.every((j) => !j.waiters.size)) batch.controller.abort()
      }
    }
    target.waiters.add(waiter)
    signal.addEventListener("abort", cancel, { once: true })
    this.schedule(target.priority === 2 ? 7 : 3)
    return promise.finally(() => signal.removeEventListener("abort", cancel))
  }
  private schedule(ms: number) {
    if (this.closed || this.timer !== undefined) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      this.drain()
    }, ms)
  }
  private drain() {
    if (this.closed || this.batches.size >= 4) return
    const todo = Array.from(this.jobs.values())
      .filter((j) => !j.batch)
      .sort((a, b) => a.priority - b.priority)
    while (todo.length && this.batches.size < 4) {
      // Leave waiting jobs unassigned so a newly visible caption or a keystroke gets the next slot.
      const wait = this.nextRequest - performance.now()
      if (wait > 0) {
        this.schedule(Math.ceil(wait))
        return
      }
      const first = todo.shift()!
      if (first.priority === 2 && this.batches.size >= 3) return
      const id = this.service.protocol
      const maximum = isFree(id) ? freeSources[id].batch : id === "deeplx" ? 1 : 8
      const cap =
        id === "google" && /[\r\n]/.test(first.text) ? 1 : Math.min(maximum, maxCount[first.purpose])
      const items = [first]
      let chars = first.text.length
      for (let i = 0; i < todo.length && items.length < cap;) {
        const next = todo[i]
        if (first.group !== next.group || (id === "google" && /[\r\n]/.test(next.text))) {
          i++
          continue
        }
        if (chars + next.text.length > 3000) break
        items.push(...todo.splice(i, 1))
        chars += next.text.length
      }
      const batch = { items, controller: new AbortController() }
      this.batches.add(batch)
      for (const j of items) j.batch = batch
      void this.dispatch(items, batch.controller.signal, true).finally(() => {
        this.batches.delete(batch)
        if (this.jobs.size > 0) this.schedule(0)
      })
    }
  }
  private async dispatch(items: Job[], signal: AbortSignal, canRetry: boolean): Promise<void> {
    if (signal.aborted || this.closed) return
    items = items.filter((job) => job.waiters.size > 0)
    if (!items.length) return
    const refusal = this.refusal()
    if (refusal) {
      for (const job of items) this.finish(job, null, new Error(refusal))
      return
    }
    const { purpose, from, to } = items[0]
    try {
      const id = this.service.protocol
      if (isFree(id)) {
        while (this.nextRequest > performance.now()) await delay(this.nextRequest - performance.now(), signal)
        if (signal.aborted || this.closed) return
        const stopped = this.refusal()
        if (stopped) fail(stopped)
        items = items.filter((j) => j.waiters.size)
        if (!items.length) return
        this.nextRequest = performance.now() + freeSources[id].gap
      }
      const values = await this.run(
        this.service,
        { purpose, from, to, texts: items.map((j) => j.text) },
        signal,
      )
      if (values.length !== items.length) fail("malformed")
      items.forEach((job, i) => this.finish(job, values[i]))
    } catch (error) {
      const reason = codeOf(error)
      if (signal.aborted || this.closed) return
      if ((reason === "malformed" || reason === "size") && items.length > 1) {
        const mid = Math.ceil(items.length / 2)
        await this.dispatch(items.slice(0, mid), signal, false)
        await this.dispatch(items.slice(mid), signal, false)
        return
      }
      if (canRetry && ["network", "server"].includes(reason) && purpose !== "caption") {
        await delay(400, signal).catch(() => {})
        return this.dispatch(items, signal, false)
      }
      if (reason === "rate" || reason === "quota" || reason === "indexOffline" || reason === "free")
        this.cooldown = {
          reason,
          until: performance.now() + (reason === "quota" ? 60000 : reason === "indexOffline" ? 1800 : 9000),
        }
      if (["auth", "notFound", "access", "params"].includes(reason)) this.blocked = reason
      if (this.refusal()) {
        for (const waiting of this.jobs.values()) if (!waiting.batch) this.finish(waiting, null, error)
      }
      for (const job of items) this.finish(job, null, error)
    }
  }
  private finish(job: Job, value: string | null, error?: unknown) {
    if (this.jobs.get(job.key) !== job) return
    this.jobs.delete(job.key)
    if (value !== null && job.purpose !== "input" && job.purpose !== "selection" && job.purpose !== "text")
      this.cache.set(job.key, value)
    for (const waiter of job.waiters) value === null ? waiter.reject(error) : waiter.resolve(value)
    job.waiters.clear()
  }
}
