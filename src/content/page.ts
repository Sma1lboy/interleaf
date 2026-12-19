import { translateText } from "../core/bridge"
import { codeOf } from "../core/errors"
import type { Preferences } from "../core/model"
import { candidates, insideIgnored, ownerOf, own, paragraphs, Rendered, type Paragraph } from "./paragraphs"

interface Unit {
  owner: HTMLElement
  abort?: AbortController
  output?: Rendered[]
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
const maxOutstanding = 28
export class PageReader {
  private records = new Map<HTMLElement, Unit>()
  private roots = new Set<Document | ShadowRoot>()
  private scanRoots = new Set<Node>()
  private iterator?: Generator<HTMLElement | null>
  private idleTask = 0
  private dirty = new Set<Node>()
  private detached = new Set<Node>()
  private changedSubtrees = new Set<Node>()
  private changesTimer?: ReturnType<typeof setTimeout>
  private workTimer?: ReturnType<typeof setTimeout>
  private queue = new Set<Unit>()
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
    this.observe(document)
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
      unit.parsed = true
      this.visibility.unobserve(unit.owner)
      const blocks = paragraphs(unit.owner, this.prefs)
      if (!blocks.length) continue
      unit.abort = new AbortController()
      for (const block of blocks) void this.translate(block, unit, unit.abort.signal)
    }
  }
  private async translate(block: Paragraph, unit: Unit, signal: AbortSignal) {
    this.running++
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
      this.running--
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
    document.removeEventListener("scroll", this.scroll, true)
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
    this.roots.clear()
    this.scanRoots.clear()
  }
}
