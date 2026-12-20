import { translateText } from "../core/bridge"
import { readingBusy } from "./reading-state"
import { codeOf } from "../core/errors"
import type { Preferences } from "../core/model"
import {
  candidates,
  readingScope,
  inReadingScope,
  insideIgnored,
  ownerOf,
  own,
  paragraphs,
  Rendered,
  type Paragraph,
} from "./paragraphs"

interface Unit {
  owner: HTMLElement
  abort?: AbortController
  output?: Rendered[]
  waiting?: Paragraph[]
  errors: number
  parsed: boolean
}
interface Result {
  block: Paragraph
  unit: Unit
  value: string
}
const ignore = (n: Node) => n instanceof Element && n.hasAttribute(own)
const idle = (fn: () => void) => requestIdleCallback(fn, { timeout: 90 })
const attributes = ["hidden", "aria-hidden", "translate", "contenteditable", "inert"]
const inputBudget = 5
const maxOutstanding = 32
// A single <div> can contain an entire chapter separated only by line breaks.
function nearby(groups: Paragraph[], limit: number) {
  const range = document.createRange()
  const box = (i: number) => {
    const row = groups[i].nodes
    range.setStartBefore(row[0])
    range.setEndAfter(row[row.length - 1])
    return range.getBoundingClientRect()
  }
  let start = 0,
    hi = groups.length
  while (start < hi) {
    const mid = (start + hi) >>> 1
    if (box(mid).bottom < -innerHeight * 0.36) start = mid + 1
    else hi = mid
  }
  let count = 0
  while (count < limit && start + count < groups.length && box(start + count).top < innerHeight * 1.82)
    count++
  return groups.splice(start, count)
}
export class PageReader {
  private scope = readingScope()
  private records = new Map<HTMLElement, Unit>()
  private roots = new WeakSet<Document | ShadowRoot>()
  private scanRoots = new Set<Node>()
  private iterator?: Generator<HTMLElement | null>
  private idleTask = 0
  private dirty = new Set<Node>()
  private detached = new Set<Node>()
  private changedSubtrees = new Set<Node>()
  private changesTimer?: ReturnType<typeof setTimeout>
  private workTimer?: ReturnType<typeof setTimeout>
  private queue = new Set<Unit>()
  private chapters = new Set<Unit>()
  private renderList: Result[] = []
  private frame = 0
  private running = 0
  private done = 0
  private failed = 0
  private error?: string
  private active = true
  private lastY = 0
  private lastScroll = -Infinity
  private fastUntil = 0
  private observer = new MutationObserver((changes) => this.changed(changes))
  private visibility = new IntersectionObserver(
    (entries) => {
      if (!this.active) return
      for (const entry of entries) {
        const item = this.records.get(entry.target as HTMLElement)
        if (!item || item.parsed) continue
        if (entry.isIntersecting) this.queue.add(item)
        else this.queue.delete(item)
      }
      if (this.queue.size) this.startWork()
    },
    { rootMargin: "35% 0px 82% 0px" },
  )
  constructor(
    private prefs: Preferences,
    private notify: (error?: string) => void,
  ) {
    this.lastY = scrollY
    document.addEventListener("scroll", this.scroll, { capture: true, passive: true })
    window.addEventListener("resize", this.refreshChapters, { passive: true })
    this.observe(document)
    // Register the first visible blocks before the next paint, then resume scanning at idle.
    cancelIdleCallback(this.idleTask)
    this.step()
  }
  get state() {
    return {
      done: this.done,
      pending: this.queue.size + this.running + this.renderList.length,
      failed: this.failed,
      error: this.error,
    }
  }
  private scroll = (event: Event) => {
    const now = performance.now()
    const y = event.target === document ? scrollY : (event.target as HTMLElement).scrollTop
    const dt = now - this.lastScroll
    if (dt < 110 && Math.abs(y - this.lastY) > Math.max(24, dt * 1.5)) this.fastUntil = now + 100
    this.lastScroll = now
    this.lastY = y
    this.refreshChapters()
  }
  private refreshChapters = () => {
    if (!this.chapters.size) return
    for (const unit of this.chapters) this.queue.add(unit)
    this.schedule(20)
  }
  private observe = (root: Document | ShadowRoot) => {
    if (this.roots.has(root)) return
    this.roots.add(root)
    this.observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: attributes,
    })
    this.scan(root instanceof Document ? root.body || root.documentElement : root)
  }
  private scan(node: Node) {
    this.scanRoots.add(node)
    if (!this.idleTask) this.idleTask = idle(this.step)
  }
  private step = () => {
    this.idleTask = 0
    if (!this.active) return
    const start = performance.now()
    let ticks = 0
    for (;;) {
      if (!this.iterator) {
        const next = this.scanRoots.values().next().value
        if (!next) break
        this.scanRoots.delete(next)
        if (!next.isConnected) continue
        this.iterator = candidates(next, this.observe)
      }
      const result = this.iterator.next()
      if (result.done) {
        this.iterator = undefined
        continue
      }
      const owner = result.value
      if (owner && !this.records.has(owner) && owner.isConnected) {
        this.records.set(owner, { owner, errors: 0, parsed: false })
        this.visibility.observe(owner)
      }
      if (++ticks % 96 === 0 && performance.now() - start > inputBudget) {
        this.idleTask = idle(this.step)
        break
      }
    }
  }
  private schedule(delay: number) {
    if (this.workTimer === undefined && this.active && this.queue.size) {
      this.workTimer = setTimeout(() => {
        this.workTimer = undefined
        this.startWork()
      }, delay)
    }
  }
  private startWork = () => {
    const start = performance.now()
    if (this.fastUntil > start) {
      this.schedule(this.fastUntil - start)
      return
    }
    for (const unit of this.queue) {
      if (this.running >= maxOutstanding || !this.active) break
      if (performance.now() - start > inputBudget) {
        this.schedule(0)
        break
      }
      this.queue.delete(unit)
      if (!unit.owner.isConnected || unit.abort?.signal.aborted) continue
      if (!unit.parsed) {
        unit.parsed = true
        this.visibility.unobserve(unit.owner)
        if (!inReadingScope(unit.owner, this.scope)) continue
        const blocks = paragraphs(unit.owner, this.prefs)
        if (!blocks.length) continue
        unit.abort = new AbortController()
        unit.waiting = blocks
        if (blocks.length > 12 && unit.owner.getBoundingClientRect().height > innerHeight * 1.5)
          this.chapters.add(unit)
      }
      if (!unit.waiting?.length || !unit.abort) continue
      const capacity = maxOutstanding - this.running
      const ready = this.chapters.has(unit)
        ? nearby(unit.waiting, capacity)
        : unit.waiting.splice(0, capacity)
      for (const block of ready) void this.translate(block, unit, unit.abort.signal)
      if (!unit.waiting.length) {
        this.chapters.delete(unit)
        unit.waiting = undefined
      } else if (ready.length === capacity) this.queue.add(unit)
    }
  }
  private async translate(block: Paragraph, unit: Unit, signal: AbortSignal) {
    if (++this.running === 1) readingBusy(true)
    try {
      const value = await translateText(block.text, this.prefs, "page", signal)
      if (!this.active || signal.aborted || value === block.text) return
      this.renderList.push({ unit, block, value })
      if (!this.frame) this.frame = requestAnimationFrame(this.render)
    } catch (e) {
      if (signal.aborted || !this.active) return
      this.error = codeOf(e)
      if (!this.failed) this.notify(this.error)
      this.failed++
      unit.errors++
    } finally {
      if (--this.running === 0 && this.active) readingBusy(false)
      this.schedule(0)
    }
  }
  private render = () => {
    this.frame = 0
    if (!this.active) return
    this.write(() => {
      const start = performance.now()
      for (const { unit, block, value } of this.renderList.splice(0, 36)) {
        if (
          !unit.owner.isConnected ||
          unit.abort?.signal.aborted ||
          this.dirty.has(unit.owner) ||
          block.nodes.some((n) => n.parentNode !== block.owner)
        )
          continue
        const output = (unit.output ??= [])
        output.push(new Rendered(block, value, this.prefs))
        this.done++
      }
      if (this.renderList.length) {
        this.frame = requestAnimationFrame(this.render)
      } else if (performance.now() - start > inputBudget) this.schedule(16)
    })
  }
  private write(change: () => void) {
    const previous = this.observer.takeRecords()
    if (previous.length) this.changed(previous)
    change()
    this.observer.takeRecords()
  }
  private added(node: Node) {
    if (!node.isConnected || ignore(node)) return
    const owner = ownerOf(node)
    if (owner && this.records.has(owner)) this.dirty.add(owner)
    else this.dirty.add(node)
  }
  private changed(changes: MutationRecord[]) {
    if (!this.active) return
    for (const m of changes) {
      if (ignore(m.target) || m.target.parentElement?.closest("[data-rove-translate]")) continue
      if (m.type === "childList") {
        for (const child of m.addedNodes) this.added(child)
        if (m.removedNodes.length) {
          for (const n of m.removedNodes) if (n instanceof HTMLElement && !ignore(n)) this.detached.add(n)
          const owner = ownerOf(m.target)
          if (owner && this.records.has(owner)) this.dirty.add(owner)
        }
      } else {
        if (m.type === "attributes") this.changedSubtrees.add(m.target)
        this.added(m.target)
      }
    }
    if ((this.dirty.size || this.detached.size || this.changedSubtrees.size) && !this.changesTimer) {
      this.changesTimer = setTimeout(this.revisit, 95)
    }
  }
  private discard(unit: Unit) {
    unit.abort?.abort()
    this.queue.delete(unit)
    this.chapters.delete(unit)
    this.visibility.unobserve(unit.owner)
    this.records.delete(unit.owner)
    this.done -= unit.output?.length ?? 0
    this.failed -= unit.errors
    for (const line of unit.output ?? []) line.remove()
  }
  private discardTree(root: Node) {
    if (root instanceof HTMLElement) {
      const record = this.records.get(root)
      if (record) this.discard(record)
      if (root.shadowRoot) this.discardTree(root.shadowRoot)
    }
    for (let n = root.firstChild; n;) {
      const next = n.nextSibling
      if (n instanceof HTMLElement) this.discardTree(n)
      n = next
    }
  }
  private revisit = () => {
    this.changesTimer = undefined
    if (!this.active) return
    this.write(() => {
      for (const node of this.detached) if (!node.isConnected) this.discardTree(node)
      this.detached.clear()
      for (const node of this.changedSubtrees) this.discardTree(node)
      this.changedSubtrees.clear()
      for (const node of this.dirty) {
        const record = node instanceof HTMLElement && this.records.get(node)
        if (record) this.discard(record)
        if (node.isConnected && !insideIgnored(node)) this.scan(node)
      }
      this.dirty.clear()
    })
  }
  retry() {
    this.write(() => {
      for (const item of this.records.values())
        if (item.errors) {
          this.discard(item)
          this.scan(item.owner)
        }
    })
    this.error = undefined
  }
  mode(prefs: Preferences) {
    this.prefs = prefs
    this.write(() => {
      for (const item of this.records.values())
        if (item.output) for (const line of item.output) line.display(prefs.display)
    })
  }
  stop() {
    this.active = false
    readingBusy(false)
    document.removeEventListener("scroll", this.scroll, true)
    window.removeEventListener("resize", this.refreshChapters)
    this.observer.disconnect()
    this.visibility.disconnect()
    cancelIdleCallback(this.idleTask)
    cancelAnimationFrame(this.frame)
    clearTimeout(this.changesTimer)
    clearTimeout(this.workTimer)
    for (const item of this.records.values()) if (item.abort) this.discard(item)
    this.records.clear()
    this.queue.clear()
    this.iterator = undefined
    this.renderList.length = 0
    this.dirty.clear()
    this.detached.clear()
    this.changedSubtrees.clear()
    this.chapters.clear()
    this.scanRoots.clear()
  }
}
