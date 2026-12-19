import { element, Surface } from "../content/surface"
import { localize, type Preferences } from "../core/model"
const extra = `
 .caption{position:fixed;width:max-content;transform:translateX(-50%);text-align:center;line-height:1.34;font-weight:570;pointer-events:none;white-space:pre-line;text-wrap:balance;overflow-wrap:anywhere;color:#faf9f5;text-shadow:0 1px 2px rgb(0 0 0/.65);border-radius:6px;padding:.21em .57em .25em;background:rgb(15 15 14/.86)}
 .caption.long{overflow:auto;pointer-events:auto;overscroll-behavior:contain;scrollbar-width:thin}
 .source{color:#e7e4de;font-size:.8em;font-weight:450;}
 .target:not(:empty){font-size:1em;letter-spacing:.01em}
 .source:not(:empty)+.target:not(:empty){margin-top:.1em}
 .control{position:fixed;pointer-events:auto;display:flex;align-items:center;gap:6px;font-size:12px;background:var(--paper);color:var(--ink);border:1px solid var(--line);border-radius:var(--radius-sm);padding:2px 4px 2px 10px}
 .control:before{content:"";width:6px;height:6px;background:var(--accent);border-radius:100%}
 .control button{color:var(--ink)}
 .caption[hidden], .control[hidden]{display:none!important}
`
const widthOf = (text: string) => {
  let em = 0
  for (const ch of text) em += ch === " " ? 0.3 : ch.charCodeAt(0) < 256 ? 0.54 : 1
  return em
}
export class SubtitleOverlay {
  private ui: Surface
  private box = element("div", "caption")
  private original = element("div", "source")
  private translation = element("div", "target")
  private ctrl = element("div", "control")
  private stopped = new AbortController()
  private size = new ResizeObserver(() => this.place())
  private raf = 0
  private units = [0, 0]
  constructor(
    private prefs: Preferences,
    private video?: HTMLVideoElement,
    stopAudio?: () => void,
  ) {
    this.ui = new Surface(prefs, extra)
    this.original.dir = this.translation.dir = "auto"
    this.translation.lang = prefs.to
    this.box.append(this.original, this.translation)
    this.box.hidden = true
    this.ctrl.hidden = !stopAudio
    if (stopAudio) {
      const tr = localize(prefs.locale)
      const stop = element("button", "", tr("停止", "Stop"))
      stop.onclick = stopAudio
      this.ctrl.append(element("span", "", tr("标签页转写中", "Transcribing tab")), stop)
    }
    this.ui.body.append(this.box, this.ctrl)
    const { signal } = this.stopped
    window.addEventListener("resize", this.layout, { signal })
    document.addEventListener("scroll", this.layout, { passive: true, capture: true, signal })
    document.addEventListener(
      "fullscreenchange",
      () => {
        this.ui.mount()
        this.layout()
      },
      { signal },
    )
    if (video) this.size.observe(video)
    this.size.observe(document.documentElement)
    this.place()
  }
  private layout = () => {
    if (!this.raf)
      this.raf = requestAnimationFrame(() => {
        this.raf = 0
        this.place()
      })
  }
  private place() {
    const v = this.video
    const rect = v?.isConnected ? v.getBoundingClientRect() : new DOMRect(0, 0, innerWidth, innerHeight)
    const { width, height, left, bottom, top } = rect
    const k = this.prefs.captionSize === "lg" ? 1.22 : this.prefs.captionSize === "sm" ? 0.82 : 1
    let px = Math.round(Math.max(14, Math.min(width / 35, height / 17.8, 44)) * k)
    const inset = Math.min(height * 0.255, Math.max(47, height * 0.105))
    const maxWidth = Math.max(60, width * 0.9)
    const maxHeight = Math.max(28, height * 0.54)
    const estimate = () => {
      const columns = Math.max(3, maxWidth / px - 1.25)
      const rows = Math.ceil((this.units[0] * 0.8) / columns) * 0.8 + Math.ceil(this.units[1] / columns)
      return px * (rows * 1.34 + 0.62)
    }
    while (px > 12 && estimate() > maxHeight * 0.83) px--
    this.box.classList.toggle("long", estimate() > maxHeight * 0.82)
    this.box.style.cssText = `left:${left + width * 0.5}px;bottom:${innerHeight - bottom + inset}px;max-width:${maxWidth}px;max-height:${maxHeight}px;font-size:${px}px`
    this.ctrl.style.top = Math.max(12, top + 12) + "px"
    this.ctrl.style.left = Math.max(12, left + 12) + "px"
  }
  show(source: string, target: string) {
    const from = this.prefs.display === "translated" && target ? "" : source
    const to = source === target && from ? "" : target
    if (this.original.textContent === from && this.translation.textContent === to) return
    this.units = [widthOf(from), widthOf(to)]
    this.box.scrollTop = 0
    this.original.textContent = from
    this.translation.textContent = to
    this.box.hidden = !from && !to
    if (!this.box.hidden) this.layout()
  }
  remove() {
    cancelAnimationFrame(this.raf)
    this.size.disconnect()
    this.stopped.abort()
    this.ui.remove()
  }
}
