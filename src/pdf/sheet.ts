import { swatches } from "./colors"
import { scanPage, type ScanTarget } from "./scans"
import type { PDFDocumentProxy } from "pdfjs-dist"
import { translateText } from "../core/bridge"
import { explain, codeOf } from "../core/errors"
import { isTarget } from "../core/language"
import { localize, type Preferences } from "../core/model"
import { freeSources, isFree } from "../core/free"
import { button, div, el, strokeIcon } from "../ui/controls"
import { layout, translateBlock, type Block } from "./layout"

const pct = (v: number, total: number) => (v / total) * 100 + "%"
const stop = (signal: AbortSignal) => {
  if (signal.aborted) throw new DOMException("Canceled", "AbortError")
}
const insets = (x: number, y: number, w: number, h: number, width: number, height: number) =>
  `left:${pct(x, width)};top:${pct(y, height)};width:${pct(w, width)};height:${pct(h, height)};`
type SheetArgs = ScanTarget & {
  doc: PDFDocumentProxy
  number: number
  canvasWidth: number
  parent: HTMLElement
  signal: AbortSignal
  prefs: Preferences
  openSettings: () => void
  confirmService?: () => void
  retry: () => void
  show: (block: string, text: string) => void
}
interface Fit {
  box: HTMLElement
  em: number
  size: number
}
function fitText(batch: Fit[]) {
  // Measure every paragraph in a batch before changing any style.
  for (let i = 0; i < 6; i++) {
    const resize: Fit[] = []
    for (const item of batch) {
      const { box, size, em } = item
      const h = box.clientHeight,
        w = box.clientWidth
      if (!w || !h || (box.scrollHeight <= h + 1 && box.scrollWidth <= w + 1)) continue
      item.size = Math.max(
        size * Math.min(0.94, Math.sqrt(h / box.scrollHeight), w / box.scrollWidth),
        em * 0.6,
      )
      if (item.size === size || i === 5) box.classList.add("clipped")
      else resize.push(item)
    }
    if (!resize.length) break
    for (const item of resize) item.box.style.fontSize = item.size + "cqw"
    batch = resize
  }
}
interface Passage {
  origin: HTMLElement
  box: HTMLElement
  text: string
}
function linkPassages(parent: HTMLElement, signal: AbortSignal, show: SheetArgs["show"]) {
  const pairs = new Map<number, Passage>()
  const find = (target: EventTarget | null) => {
    if (!(target instanceof Element)) return
    const block = target.closest<HTMLElement>("[data-block]")
    if (block && parent.contains(block)) return pairs.get(Number(block.dataset.block))
  }
  const [link] = strokeIcon("", 0).children
  const layer = link.parentElement!
  layer.removeAttribute("viewBox")
  layer.setAttribute("class", "pair-link")
  // The line leaves the original, bends in the gutter and lands on the translation.
  // When another column is in the way it stops at the paper's edge instead of striking through that text.
  function join({ origin, box }: Passage) {
    const [left, right] = [origin.parentElement!, box.parentElement!]
    // The translated box reserves spare height. Frame the words that are actually there.
    const words = document.createRange()
    words.selectNodeContents(box)
    const [frame, shell] = [parent, box].map((node) => node.getBoundingClientRect())
    const [a, b, from, to] = [origin, words, left, right].map((node) => node.getBoundingClientRect())
    box.style.setProperty("--words-top", b.top - shell.top + "px")
    box.style.setProperty("--words-left", b.left - shell.left + "px")
    box.style.setProperty("--words-width", b.width + "px")
    box.style.setProperty("--words-height", Math.min(b.height, shell.height) + "px")
    if (!from.width || !to.width || to.left < from.right) return
    const y2 = b.top + b.height / 2 - frame.top
    const middle = a.top + a.height / 2 - frame.top
    const y1 = Math.abs(middle - y2) < 6 ? y2 : middle
    const others = Array.from(left.querySelectorAll(".origin-block"), (node) => node.getBoundingClientRect())
    const blocked = (y: number, x1: number, x2: number) =>
      others.some((r) => r.top < y && r.bottom > y && r.left >= x1 - 1 && r.right <= x2 + 1)
    const shift = to.left - from.left
    const x1 = (blocked(y1 + frame.top, a.right, from.right) ? from.right : a.right + 4) - frame.left
    const x2 = (blocked(y2 + frame.top, from.left, b.left - shift) ? to.left : b.left - 4) - frame.left
    const [g1, g2] = [from.right - frame.left + 8, to.left - frame.left - 8]
    const dot = (x: number, y: number) => `M${x - 1.5} ${y}a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0`
    link.setAttribute("d", dot(x1, y1) + `M${x1} ${y1}H${g1}L${g2} ${y2}H${x2}` + dot(x2, y2))
    parent.append(layer)
  }
  const highlight = (event: Event) => {
    const pair = find(event.target)
    if (!pair) return
    const on = event.type === "pointerover" || event.type === "focusin"
    pair.origin.classList.toggle("marked", on)
    pair.box.classList.toggle("marked", on)
    if (on) join(pair)
    else layer.remove()
  }
  const open = (event: Event) => {
    if (event instanceof KeyboardEvent && event.key !== "Enter" && event.key !== " ") return
    if (event.type === "click" && getSelection()?.isCollapsed === false) return
    const target = find(event.target)
    if (!target) return
    event.preventDefault()
    show(target.text, target.box.textContent ?? "")
  }
  for (const type of ["pointerover", "pointerout", "focusin", "focusout"])
    parent.addEventListener(type, highlight, { signal })
  parent.addEventListener("click", open, { signal })
  parent.addEventListener("keydown", open, { signal })
  return pairs
}
export async function mountSheet(args: SheetArgs) {
  const { doc, number, canvasWidth, parent, signal, prefs } = args
  const tr = localize(prefs.locale)
  const page = await doc.getPage(number)
  stop(signal)
  const base = page.getViewport({ scale: 1 })
  const width = base.width,
    height = base.height
  parent.style.setProperty("--ratio", String(width / height))
  const dpi = Math.min(
    3.2,
    (canvasWidth / width) * Math.max(2, window.devicePixelRatio),
    Math.sqrt(5_000_000 / (width * height)),
    8192 / Math.max(width, height),
  )
  const view = page.getViewport({ scale: dpi })
  const original = el("canvas", "sheet-image")
  original.width = Math.ceil(view.width)
  original.height = Math.ceil(view.height)
  const painting = page.render({ canvas: original, viewport: view })
  const cancel = () => painting.cancel()
  signal.addEventListener("abort", cancel, { once: true })
  const [content] = await Promise.all([page.getTextContent(), painting.promise]).finally(() =>
    signal.removeEventListener("abort", cancel),
  )
  stop(signal)
  const blocks = layout(content, base.transform, width, height)
  const image = el("canvas", "sheet-image")
  image.width = original.width
  image.height = original.height
  image.getContext("2d")?.drawImage(original, 0, 0)
  const left = div("sheet left", original)
  const masks = div("mask-layer")
  const right = div("sheet right", image, masks)
  const progress = div("sheet-progress")
  progress.role = "status"
  const layers = blocks.map((b, i) => {
    const region = div("origin-block")
    region.dataset.block = String(i)
    region.style.cssText = insets(b.x, b.y, b.w, b.h, width, height)
    for (const row of b.rows) {
      const line = div("origin-line", row.text)
      line.style.cssText =
        insets(row.x - b.x, row.y - b.y, row.w, row.h, b.w, b.h) + `font-size:${(row.font * 100) / width}cqw`
      region.append(line)
    }
    left.append(region)
    return region
  })
  parent.replaceChildren(left, right, progress)
  parent.dataset.rendered = "true"
  signal.addEventListener(
    "abort",
    () => {
      original.width = original.height = image.width = image.height = 0
      page.cleanup()
    },
    { once: true },
  )
  const queue: Fit[] = []
  let frame = 0
  function flush() {
    cancelAnimationFrame(frame)
    frame = 0
    if (!signal.aborted && queue.length) fitText(queue.splice(0))
  }
  function renderBlock(block: Block, id: number, text: string) {
    if (text === block.text) return
    const { x, y, maxWidth, maxHeight, font } = block
    const swatch = colors[id]
    const origin = layers[id]
    for (const row of block.rows) {
      const mask = div("mask")
      mask.style.cssText = insets(
        row.x - 0.7,
        row.y - row.font * 0.102,
        row.w + 1.4,
        row.h + row.font * 0.18,
        width,
        height,
      )
      mask.style.backgroundColor = swatch.background
      masks.append(mask)
    }
    const box = div("text-block", text)
    const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text)
    const em = ((font * 100) / width) * (font > 18 && cjk ? 0.9 : 0.98)
    const shift = cjk && block.rows.length === 1 ? font * 0.138 : font * 0.07
    box.classList.toggle("serif", block.serif && font > 17)
    box.style.cssText =
      insets(x, y - shift, maxWidth, maxHeight + shift, width, height) +
      `font-size:${em}cqw;color:${swatch.color};font-weight:${block.bold || font > 19 ? 600 : 400}`
    box.dir = "auto"
    box.lang = prefs.to
    box.tabIndex = 0
    box.dataset.block = String(id)
    box.title = tr("点击查看此段原文和译文", "Click to compare this passage")
    box.role = "button"
    pairs.set(id, { origin, box, text: block.text })
    right.append(box)
    queue.push({ box, em, size: em })
    if (!frame) frame = requestAnimationFrame(flush)
  }
  const indices = blocks
    .map((_, i) => i)
    .filter((i) => translateBlock(blocks[i]) && !isTarget(blocks[i].text, prefs))
  if (!args.service) {
    progress.append(button(tr("先设置翻译接口", "Set up translation"), "link", args.openSettings))
    return
  }
  if (!indices.length) {
    const hasText = blocks.some((block) => /\p{L}{2}/u.test(block.text))
    if (!hasText && args.service.protocol === "chat") {
      scanPage(args, original, right, progress)
      return
    }
    if (hasText) progress.textContent = tr("本页无需翻译", "Nothing to translate")
    else {
      progress.classList.add("scan-prompt")
      right.replaceChildren(progress)
      progress.append(
        el("p", "title", tr("此页没有可提取的文字", "No extractable text on this page")),
        el(
          "p",
          "hint",
          tr("识别扫描页需要支持图像的自定义 API。", "Scans require an image-capable custom API."),
        ),
        button(tr("设置接口", "Configure API"), "quiet", args.openSettings),
      )
    }
    return
  }
  if (args.confirmService) {
    const { protocol, url } = args.service
    const destination = isFree(protocol) ? freeSources[protocol].name : new URL(url).host
    progress.classList.add("scan-prompt", "provider-change")
    right.replaceChildren(progress)
    progress.append(
      el("p", "title", tr("翻译接口已更换", "Translation service changed")),
      el(
        "p",
        "hint",
        tr("继续后，本文档的待译文字将发往 ", "Continuing sends text from this PDF to ") +
          destination +
          tr("。", "."),
      ),
      button(tr("继续翻译此 PDF", "Continue translating this PDF"), "primary", args.confirmService),
    )
    return
  }
  const colors = swatches(original, blocks, width, height)
  const pairs = linkPassages(parent, signal, args.show)
  let counter = 0,
    failed = 0,
    err = "",
    next = 0
  progress.textContent = tr("翻译中…", "Translating…")
  async function run() {
    while (next < indices.length && !signal.aborted) {
      const i = indices[next++]
      try {
        const text = await translateText(blocks[i].text, prefs, "pdf", signal)
        if (signal.aborted) return
        renderBlock(blocks[i], i, text)
      } catch (e) {
        if (signal.aborted) return
        failed++
        err = codeOf(e)
      }
      progress.textContent = `${++counter} / ${indices.length}`
    }
  }
  await Promise.all(Array.from({ length: Math.min(indices.length, 18) }, run))
  if (signal.aborted) return
  flush()
  if (failed) {
    progress.replaceChildren(explain(err, prefs.locale), button(tr("重试", "Retry"), "link", args.retry))
  } else progress.remove()
  parent.dataset.translated = String(indices.length - failed)
}
