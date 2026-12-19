import tokens from "../ui/tokens.css"
import { localize, themeName, type Preferences } from "../core/model"
import { own } from "./paragraphs"
const base = `
 :host{all:initial!important;position:fixed!important;inset:auto!important;z-index:2147483647!important;padding:0!important;margin:0!important;border:none!important;width:auto!important;height:auto!important;background:transparent!important;overflow:visible!important;pointer-events:none!important}
 *{box-sizing:border-box}
 .body{font:var(--fs-body)/1.55 var(--font-sans);color:var(--ink);font-variant-numeric:tabular-nums;letter-spacing:normal;text-align:start}
 .card{pointer-events:auto;position:fixed;max-width:min(360px,calc(100vw - 24px));background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow-popover);padding:8px 12px;overflow-wrap:anywhere}
 .message{display:flex;align-items:center;gap:8px;min-height:24px}
 .status{font:500 13px var(--font-mono);color:var(--accent);flex:none}
 .error{color:var(--error)}
 .answer{white-space:pre-wrap;max-height:min(290px,42vh);overflow:auto;font-size:14px;padding:4px 2px 8px;user-select:text}
 .spacer{flex:1}
 button{cursor:pointer;background:none;color:var(--muted);font:500 12px var(--font-sans);border:none;border-radius:var(--radius-xs);min-height:24px;min-width:24px;white-space:nowrap;padding-inline:4px}
 button:hover{color:var(--ink);background:var(--hover)}
 button:focus-visible{outline:1px solid var(--focus);outline-offset:1px}
 .name{font:700 12px var(--font-mono);color:var(--ink);letter-spacing:.02em}
 .toast{left:50%;bottom:max(22px,env(safe-area-inset-bottom));transform:translateX(-50%);width:max-content;max-width:calc(100vw - 24px)}
 @media (prefers-reduced-motion:no-preference){
   .card{animation:appear .14s cubic-bezier(.16,1,.3,1)}
   @keyframes appear {from{opacity:0;translate:0 4px}to{opacity:1;translate:0 0}}
 }
`
export function element<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string) {
  const el = document.createElement(tag)
  if (cls) el.className = cls
  if (text !== undefined) el.textContent = text
  return el
}
export class Surface {
  readonly host = document.createElement("div")
  readonly body = element("div", "body")
  private root = this.host.attachShadow({ mode: "closed" })
  constructor(prefs: Preferences, extra = "") {
    this.host.setAttribute(own, "ui")
    this.host.translate = false
    this.body.dataset.theme = themeName(prefs.theme)
    this.body.lang = prefs.locale
    this.body.dir = "ltr"
    this.root.append(this.body)
    const styles = new CSSStyleSheet()
    styles.replaceSync(tokens + base + extra)
    this.root.adoptedStyleSheets = [styles]
    this.mount()
  }
  mount() {
    const parent =
      (document.fullscreenElement instanceof HTMLVideoElement ? null : document.fullscreenElement) ??
      document.documentElement
    if (this.host.matches(":popover-open")) this.host.hidePopover()
    if (this.host.parentElement !== parent) parent.append(this.host)
    if ("showPopover" in this.host && !this.host.matches(":popover-open")) {
      this.host.popover = "manual"
      try {
        this.host.showPopover()
      } catch {}
    }
  }
  remove() {
    this.host.remove()
  }
}
interface Notice {
  error?: boolean
  action?: string
  click?: () => void
  duration?: number
  busy?: boolean
  cancel?: () => void
}
let previous: (() => void) | undefined
export function dismiss() {
  previous?.()
}
export function toast(
  prefs: Preferences,
  message: string,
  { error, action, click, duration = 3000, busy, cancel }: Notice = {},
) {
  dismiss()
  const ui = new Surface(prefs)
  const panel = element("div", "card toast message")
  const dot = element("span", "status" + (error ? " error" : ""), error ? "!" : busy ? "⠋" : "✓")
  dot.ariaHidden = "true"
  panel.setAttribute("role", error ? "alert" : "status")
  panel.append(dot, element("span", "", message))
  const lifecycle = new AbortController()
  const timer = duration ? setTimeout(close, duration) : undefined
  let frame = 0
  const anim =
    busy && !matchMedia("(prefers-reduced-motion: reduce)").matches
      ? setInterval(() => {
          dot.textContent = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"[++frame % 10]
        }, 92)
      : undefined
  function close() {
    if (previous !== close) return
    previous = undefined
    clearTimeout(timer)
    clearInterval(anim)
    lifecycle.abort()
    ui.remove()
  }
  if (action && click) {
    const button = element("button", "", action)
    button.onpointerdown = (e) => e.preventDefault()
    button.onclick = () => {
      close()
      click()
    }
    panel.append(button)
  }
  if (cancel) {
    const button = element("button", "", "Esc")
    button.title = localize(prefs.locale)("取消", "Cancel")
    button.onpointerdown = (e) => e.preventDefault()
    button.onclick = () => {
      close()
      cancel()
    }
    panel.append(button)
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape") {
          e.preventDefault()
          e.stopPropagation()
          close()
          cancel()
        }
      },
      { capture: true, signal: lifecycle.signal },
    )
  }
  ui.body.append(panel)
  previous = close
  return close
}

export function selectionCard(
  prefs: Preferences,
  rect: DOMRect | undefined,
  result: Promise<string>,
  controller: AbortController,
) {
  dismiss()
  const tr = localize(prefs.locale)
  const ui = new Surface(prefs)
  const box = element("div", "card")
  box.style.width = "324px"
  box.setAttribute("role", "dialog")
  box.ariaLabel = tr("划词翻译", "Selection")
  const head = element("div", "message")
  const title = element("span", "name")
  title.append(element("span", "status", "[ "), "rove", element("span", "status", " ]"))
  const copy = element("button", "", tr("复制", "Copy"))
  copy.hidden = true
  const close = element("button", "", "×")
  close.ariaLabel = tr("关闭", "Close")
  close.style.fontSize = "16px"
  head.append(title, element("span", "spacer"), copy, close)
  const body = element("div", "answer", tr("翻译中…", "Translating…"))
  body.dir = "auto"
  body.setAttribute("aria-live", "polite")
  box.append(head, body)
  ui.body.append(box)
  function place() {
    const w = box.offsetWidth,
      h = box.offsetHeight
    const x = rect?.left ?? innerWidth / 2 - w / 2
    let y = rect ? rect.bottom + 8 : innerHeight / 2 - h / 2
    if (rect && y + h + 10 > innerHeight) y = rect.top - 8 - h
    box.style.left = Math.max(12, Math.min(innerWidth - w - 12, x)) + "px"
    box.style.top = Math.max(12, Math.min(innerHeight - h - 12, y)) + "px"
  }
  place()
  const { signal } = controller
  function finish() {
    if (previous === finish) previous = undefined
    controller.abort()
    ui.remove()
  }
  previous = finish
  close.onclick = finish
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (!e.composedPath().includes(ui.host)) finish()
    },
    { capture: true, signal },
  )
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape") finish()
    },
    { capture: true, signal },
  )
  window.addEventListener("resize", place, { signal })
  window.addEventListener("scroll", finish, { signal, once: true })
  void result.then(
    (text) => {
      if (signal.aborted) return
      body.textContent = text
      copy.hidden = false
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(text)
          copy.textContent = tr("已复制", "Copied")
        } catch {
          const range = document.createRange()
          range.selectNodeContents(body)
          const s = ui.body.ownerDocument.getSelection()
          s?.removeAllRanges()
          s?.addRange(range)
        }
      }
      place()
    },
    (e) => {
      if (signal.aborted) return
      body.classList.add("error")
      body.textContent = e.message
      place()
    },
  )
}
