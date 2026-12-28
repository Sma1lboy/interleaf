import { temporarily } from "./inline"
import { isTarget, readable } from "../core/language"
import type { Preferences } from "../core/model"

export const own = "data-rove-translate"
const blockedTags = new Set(
  "SCRIPT STYLE TEMPLATE NOSCRIPT PRE KBD SAMP TEXTAREA INPUT SELECT OPTION BUTTON SVG MATH CANVAS VIDEO AUDIO PICTURE OBJECT EMBED IFRAME DATALIST METER PROGRESS NAV MENU FOOTER ASIDE FORM DIALOG".split(
    " ",
  ),
)
const inlines = new Set(
  "A ABBR B BDI BDO CITE CODE DATA DEL EM FONT I INS LABEL MARK Q RP RT RUBY S SMALL SPAN STRONG SUB SUP TIME U VAR WBR".split(
    " ",
  ),
)
// Wikipedia puts category links and template styles between the words of a sentence. They draw nothing.
const unseen = new Set("LINK META STYLE SCRIPT TEMPLATE".split(" "))
const format = new Set("A B EM I STRONG S DEL INS SUB SUP MARK U".split(" "))
const skip = [
  "[hidden]",
  "[inert]",
  '[aria-hidden="true"]',
  '[translate="no"]',
  ".notranslate",
  '[role="textbox"]',
  '[role="combobox"]',
  '[role="searchbox"]',
  '[role="button"]',
  "[data-slate-editor]",
  ".ProseMirror",
  ".monaco-editor",
  ".cm-editor",
  ".CodeMirror",
  "[data-gramm]",
  "[data-private]",
  "[data-ad-slot]",
  "[data-ad-client]",
  '[role="navigation"]',
  '[role="complementary"]',
  '[role="banner"]',
  '[role="contentinfo"]',
  '[role="toolbar"]',
  '[role="menu"]',
  '[role="menubar"]',
  '[role="menuitem"]',
  '[role="tablist"]',
  '[role="dialog"]',
  '[role="tooltip"]',
  '[role="search"]',
  '[role="progressbar"]',
  '[role="slider"]',
  '[role="switch"]',
  '[role="listbox"]',
  ".breadcrumbs",
  ".breadcrumb",
  ".sidebar",
  ".page-sidebar",
  ".table-of-contents",
  ".toc",
  ".mw-editsection",
  "#siteNotice",
  "#centralNotice",
  ".mw-portlet",
  ".mw-jump-link",
  ".vector-page-toolbar",
  ".vector-column-start",
  ".vector-column-end",
  ".advertisement",
  ".adsbygoogle",
  "[data-1p-ignore]",
  ".katex",
  ".MathJax",
  "mjx-container",
  ".sr-only",
  ".visually-hidden",
  "[data-rove-translate]",
  ".ytp-caption-window-container",
  ".ytp-caption-segment",
  ".ytp-chrome-bottom",
  ".vjs-text-track-display",
  ".able-wrapper",
  ".mejs__captions-text",
  ".bpx-player-subtitle-wrap",
  ".bpx-player-subtitle-panel",
  ".player-timedtext",
  ".plyr__captions",
  ".jw-captions",
  ".shaka-text-container",
].join(",")
const articleBody =
  'article, [role="article"], [itemprop="articleBody"], .markdown-body, .article-body, .post-content'
const mainBody = 'main, [role="main"]'
const selectorFor = (target: string) =>
  target
    .split(", ")
    .map((part) => part + " p")
    .join(",")
export function readingScope() {
  if (document.querySelector(selectorFor(articleBody))) return articleBody
  if (document.querySelector(selectorFor(mainBody))) return mainBody
  return ""
}
export function inReadingScope(element: HTMLElement, scope: string) {
  if (element.getRootNode() instanceof ShadowRoot) return true
  if (element.closest("header") && !element.closest(articleBody) && element.tagName !== "H1") return false
  if (!scope || element.tagName === "H1" || element.closest(scope)) return true
  // Single-page apps replace landmarks without a full document load.
  return !document.querySelector(scope)
}
export function blocked(el: Element) {
  return (
    !(el instanceof HTMLElement) || blockedTags.has(el.tagName) || el.isContentEditable || el.matches(skip)
  )
}
export function insideIgnored(node: Node) {
  let el = node instanceof Element ? node : node.parentElement
  while (el) {
    if (blocked(el) || el.tagName === "CODE") return true
    el = el.parentElement
  }
  return false
}
export function ownerOf(node: Node): HTMLElement | null {
  let el = node instanceof HTMLElement ? node : node.parentElement
  while (el && inlines.has(el.tagName) && el.parentElement && el.parentElement !== document.body) {
    const parent = el.parentElement
    if (
      parent.children.length > 1 &&
      (el.tagName === "A" || el.tagName === "LABEL") &&
      ["NAV", "HEADER", "FOOTER", "MENU", "UL"].includes(parent.tagName)
    )
      break
    el = parent
  }
  return el
}
export function* candidates(root: Node, onShadow: (s: ShadowRoot) => void) {
  if (insideIgnored(root)) return
  function visitShadow(e: HTMLElement) {
    if (e.shadowRoot) onShadow(e.shadowRoot)
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(item) {
      if (item.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT
      if (!(item instanceof HTMLElement) || blocked(item) || item.tagName === "CODE")
        return NodeFilter.FILTER_REJECT
      return NodeFilter.FILTER_ACCEPT
    },
  })
  for (let node: Node | null = root; node; node = walker.nextNode()) {
    if (node instanceof HTMLElement) {
      visitShadow(node)
      yield null
      continue
    }
    if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) yield ownerOf(node)
    else yield null
  }
}
type Token = { tag: string; link?: string; text?: string }
export interface Paragraph {
  owner: HTMLElement
  nodes: Node[]
  text: string
  tokens: Token[]
  prose?: boolean
}
function textFor(node: Node, tokens: Token[], depth = 0): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent || ""
  if (!(node instanceof HTMLElement) || depth > 24 || blocked(node)) return ""
  if (node.tagName === "BR") return "\n"
  if (node.tagName === "CODE") {
    const id = tokens.push({ tag: "code", text: node.textContent || "" })
    return "⟦" + id + "⟧"
  }
  if (
    !node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    getComputedStyle(node).display !== "contents"
  )
    return ""
  const isTag = format.has(node.tagName)
  let id = 0
  if (isTag) {
    let link: string | undefined
    if (node instanceof HTMLAnchorElement && /^(https?|mailto):$/.test(node.protocol)) link = node.href
    id = tokens.push({ tag: node.tagName.toLowerCase(), link })
  }
  let value = ""
  for (const n of node.childNodes) value += textFor(n, tokens, depth + 1)
  return id && value ? "⟦" + id + "⟧" + value + "⟦/" + id + "⟧" : value
}
function groupable(n: Node): boolean {
  if (n.nodeType === Node.TEXT_NODE || n.nodeType === Node.COMMENT_NODE) return true
  if (!(n instanceof HTMLElement) || !inlines.has(n.tagName) || blocked(n)) return false
  // A card link can wrap several complete paragraphs.
  if (
    n.childElementCount &&
    n.querySelector("p,div,h1,h2,h3,h4,h5,h6,ul,ol,article,section,button,input,textarea,[contenteditable]")
  )
    return false
  return true
}
export function paragraphs(owner: HTMLElement, prefs: Preferences) {
  const groups: Paragraph[] = []
  if (
    !owner.isConnected ||
    insideIgnored(owner) ||
    !owner.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  )
    return groups
  const proseTag =
    /^(?:P|H[1-6]|LI|BLOCKQUOTE|FIGCAPTION|SUMMARY|DT|DD|TH|TD|CAPTION|ARTICLE|SECTION|MAIN)$/.test(
      owner.tagName,
    )
  const style = getComputedStyle(owner)
  const constrained =
    !proseTag &&
    (style.display.includes("flex") ||
      style.display.includes("grid") ||
      style.position === "fixed" ||
      style.position === "sticky")
  // Only running text gets the bent line. Short labels, headings and centred or right-to-left copy stay plain.
  const prose =
    /^(?:P|BLOCKQUOTE|DD)$/.test(owner.tagName) &&
    style.direction === "ltr" &&
    /^(?:start|left|justify|-webkit-auto)$/.test(style.textAlign) &&
    !/^(?:ar|fa|he)$/.test(prefs.to)
  let nodes: Node[] = []
  function finish() {
    if (!nodes.length) return
    const tokens: Token[] = []
    const text = nodes
      .map((n) => textFor(n, tokens))
      .join("")
      .replace(/[\s\u200B]+/gu, " ")
      .trim()
    const plain = text.replace(/⟦\/?\d+⟧/g, "").trim()
    if (plain.length > 0 && text.length <= 32000 && readable(plain) && !isTarget(plain, prefs)) {
      const first = nodes.find((n) => n.nodeType === 1 || n.textContent?.trim())
      const solo = first instanceof HTMLElement && nodes.every((n) => n === first || !n.textContent?.trim())
      if (!constrained) groups.push({ nodes, text, tokens, owner, prose: prose && plain.length > 40 })
      else if (solo && (first.tagName !== "A" || plain.length > 24)) {
        // Keep a label and its translation in the same flex or grid cell.
        const nested = Array.from(first.childNodes)
        if (nested.length) {
          const parts: Token[] = []
          const label = nested
            .map((n) => textFor(n, parts))
            .join("")
            .replace(/\s+/g, " ")
            .trim()
          if (label) groups.push({ nodes: nested, text: label, tokens: parts, owner: first })
        }
      }
    }
    nodes = []
  }
  for (const child of owner.childNodes) {
    if (child instanceof Element && unseen.has(child.tagName)) continue
    if (groupable(child)) nodes.push(child)
    else finish()
  }
  finish()
  return groups
}
function appendTranslated(wrapper: HTMLElement, result: string, tokens: Token[]) {
  if (!tokens.length) {
    wrapper.textContent = result
    return
  }
  let at = 0,
    parent = wrapper
  const stack: { id: number; node: HTMLElement }[] = []
  const seen = new Set<number>()
  for (const match of result.matchAll(/⟦(\/?)(\d+)⟧/g)) {
    if (match.index! > at) parent.append(result.slice(at, match.index))
    at = match.index! + match[0].length
    const index = Number(match[2])
    const token = tokens[index - 1]
    if (!token) continue
    if (match[1]) {
      if (stack.at(-1)?.id === index) parent = stack.pop()!.node
    } else if (!seen.has(index)) {
      seen.add(index)
      const el = document.createElement(token.tag === "a" && !token.link ? "span" : token.tag)
      if (token.link && el instanceof HTMLAnchorElement) el.href = token.link
      parent.append(el)
      if (token.text !== undefined) el.textContent = token.text
      else {
        stack.push({ id: index, node: parent })
        parent = el
      }
    }
  }
  parent.append(result.slice(at))
}
// Everything is an inline style with gradients. Nothing is fetched, so a strict page CSP has nothing to block.
const bilingual =
  "display:block!important;min-width:0;white-space:normal;overflow-wrap:anywhere;font:inherit;color:inherit;letter-spacing:normal;text-indent:0;"
const ray = "#2b7fe0"
const bentLine =
  `padding:.1em 0 .1em 24px;background:linear-gradient(to top right,transparent calc(50% - 1px),${ray} 50%,transparent calc(50% + 1px)) 1px 4px/9px 11px no-repeat,` +
  `linear-gradient(${ray},${ray}) 1px 0/1.5px 5px no-repeat,linear-gradient(${ray} 50%,transparent) 9px 14px/1.5px calc(100% - 16px) no-repeat;`
function rhythm({ owner, prose }: Paragraph, split: boolean) {
  const heading = /^H([1-6])$/.exec(owner.tagName)
  if (heading) return `margin:.25em 0 0;font-size:${heading[1] === "1" ? 0.7 : 0.82}em;line-height:1.4`
  if (prose && !split) return "margin:.4em 0 .1em;font-size:.95em;line-height:1.7;" + bentLine
  return "margin:.18em 0 .16em;font-size:.95em;line-height:1.5"
}
export class Rendered {
  private hidden = new Map<Node, () => void>()
  readonly output: HTMLElement
  private break?: HTMLBRElement
  constructor(
    readonly paragraph: Paragraph,
    translated: string,
    prefs: Preferences,
  ) {
    const box = document.createElement("span")
    box.setAttribute(own, "line")
    box.className = "notranslate"
    box.translate = false
    box.lang = prefs.to
    box.dir = "auto"
    appendTranslated(box, translated, paragraph.tokens)
    this.output = box
    const last = paragraph.nodes.at(-1)!
    if (last.nextSibling instanceof HTMLBRElement) {
      this.break = document.createElement("br")
      box.prepend(this.break)
    }
    last.parentNode?.insertBefore(box, last.nextSibling)
    this.display(prefs.display)
  }
  display(mode: Preferences["display"]) {
    const only = mode === "translated"
    const box = this.output
    box.style.cssText = only
      ? "display:inline!important;white-space:inherit;font:inherit;color:inherit;overflow-wrap:anywhere"
      : bilingual + rhythm(this.paragraph, !!this.break)
    if (this.break) {
      this.break.hidden = only
      box.style.setProperty("display", "inline", "important")
    }
    if (!only) {
      this.show()
      return
    }
    for (const n of this.paragraph.nodes) {
      if (this.hidden.has(n)) continue
      if (n instanceof Text) {
        const value = n.data
        this.hidden.set(n, () => {
          if (n.data === "") n.data = value
        })
        n.data = ""
      } else if (n instanceof HTMLElement) {
        this.hidden.set(n, temporarily(n, "display", "none"))
      }
    }
  }
  private show() {
    for (const restore of this.hidden.values()) restore()
    this.hidden.clear()
  }
  remove() {
    this.show()
    this.output.remove()
  }
}
