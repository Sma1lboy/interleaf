import { element, Surface } from "../content/surface"
import { localize, type Mood, type Preferences } from "../core/model"
const extra = `
 .caption{position:fixed;width:max-content;transform:translateX(-50%);text-align:center;line-height:1.34;font-weight:570;pointer-events:none;white-space:pre-line;text-wrap:balance;overflow-wrap:anywhere;color:#fff;text-shadow:0 1px 2px rgb(5 12 20/.4);border-radius:min(.5em,14px);padding:.3em .8em .4em;background:rgb(8 16 25/.68);backdrop-filter:blur(14px) saturate(1.3);box-shadow:inset 0 0 0 1px rgb(255 255 255/.1),0 8px 24px -8px rgb(5 12 20/.45)}
 .caption.long{overflow:auto;pointer-events:auto;overscroll-behavior:contain;scrollbar-width:thin}
 .source{color:rgb(255 255 255/.86);font-size:.72em;font-weight:450}
 .target:not(:empty){font-size:1em;font-weight:600;letter-spacing:.005em}
 .source:only-child,.source:has(+.target:empty){font-size:.9em;color:#fff}
 .source:not(:empty)+.target:not(:empty){margin-top:.1em}
 .caption.waiting .source{font-size:.72em;color:rgb(255 255 255/.86)}
 .caption.waiting .target{display:grid;place-items:center;height:1.34em;margin-top:.1em}
 .caption.waiting .source:empty+.target{height:.5em;margin:0}
 .waiting:not(.failed) .target{background:linear-gradient(rgb(140 196 255/.22) 0 0) center/3.4em 3px no-repeat}
 .waiting .target:after{content:"";width:3.4em;height:3px;border-radius:2px;background:#8cc4ff}
 .waiting.failed .target:after{content:attr(data-note);width:auto;height:auto;background:none;font-size:.62em;font-weight:450;color:#ffd08a}
 @media (prefers-reduced-motion:no-preference){.waiting:not(.failed) .target:after{animation:write 1.25s .25s cubic-bezier(.4,0,.2,1) infinite both}@keyframes write{0%{transform:scaleX(0);transform-origin:left}45%,55%{transform:none;transform-origin:left}56%{transform:none;transform-origin:right}100%{transform:scaleX(0);transform-origin:right}}}
 .control{position:fixed;pointer-events:auto;display:flex;align-items:center;gap:8px;font-size:13px;color:#fff;background:rgb(8 16 25/.68);backdrop-filter:blur(14px) saturate(1.3);box-shadow:inset 0 0 0 1px rgb(255 255 255/.12),0 6px 18px -6px rgb(5 12 20/.5);border-radius:var(--radius-sm);padding:4px 4px 4px 13px}
 .control:before{content:"";width:7px;height:7px;background:#8cc4ff;border-radius:50%}
 .control button{color:#fff;background:rgb(255 255 255/.14)}
 .control button:hover{background:rgb(255 255 255/.24)}
 .control button:focus-visible{outline-color:#fff}
 .control.trouble:before{background:#ffd08a}
 @media (prefers-reduced-motion:no-preference){.control:before{animation:listening 1.8s ease-in-out infinite}@keyframes listening{50%{opacity:.6}}}
 @media (prefers-reduced-transparency:reduce){.caption,.control{background:#0b131c;backdrop-filter:none}}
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
  private label = element("span", "")
  private noted = 0
  private calm?: ReturnType<typeof setTimeout>
  constructor(
    private prefs: Preferences,
    private video?: HTMLVideoElement,
    stopAudio?: () => void,
  ) {
    this.ui = new Surface(prefs, extra)
    this.original.dir = this.translation.dir = "auto"
    this.translation.lang = prefs.to
    this.translation.dataset.note = localize(prefs.locale)("译文暂时取不到", "Translation unavailable")
    this.box.append(this.original, this.translation)
    this.box.hidden = true
    this.ctrl.hidden = !stopAudio
    if (stopAudio) {
      const tr = localize(prefs.locale)
      const stop = element("button", "", tr("停止", "Stop"))
      stop.onclick = stopAudio
      this.label.setAttribute("role", "status")
      this.note("")
      this.ctrl.append(this.label, stop)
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
      const columns = Math.max(3, maxWidth / px - 1.7)
      const rows = Math.ceil((this.units[0] * 0.72) / columns) * 0.72 + Math.ceil(this.units[1] / columns)
      return px * (rows * 1.34 + 0.85)
    }
    while (px > 12 && estimate() > maxHeight * 0.83) px--
    this.box.classList.toggle("long", estimate() > maxHeight * 0.82)
    this.box.style.cssText = `left:${left + width * 0.5}px;bottom:${innerHeight - bottom + inset}px;max-width:${maxWidth}px;max-height:${maxHeight}px;font-size:${px}px`
    this.ctrl.style.top = Math.max(12, top + 12) + "px"
    this.ctrl.style.left = Math.max(12, left + 12) + "px"
  }
  // The empty line keeps its height while a translation is on the way, so the original does not jump.
  show(source: string, target: string, state: "" | "pending" | "failed" = "") {
    const from = this.prefs.display === "translated" && target ? "" : source
    const to = source === target && from ? "" : target
    if (
      this.original.textContent === from &&
      this.translation.textContent === to &&
      this.box.dataset.state === state
    )
      return
    this.box.dataset.state = state
    this.box.classList.toggle("waiting", !!state)
    this.box.classList.toggle("failed", state === "failed")
    this.units = [widthOf(from), state ? 1 : widthOf(to)]
    this.box.scrollTop = 0
    this.original.textContent = from
    this.translation.textContent = to
    this.box.hidden = !from && !to && !state
    if (!this.box.hidden) this.layout()
  }
  // What the listener has to report goes next to the Stop button, and stays long enough to be read.
  note(mood: Exclude<Mood, "hearing">) {
    clearTimeout(this.calm)
    const left = this.noted + 4000 - performance.now()
    if (!mood && this.noted && left > 0) {
      this.calm = setTimeout(() => this.note(""), left)
      return
    }
    const tr = localize(this.prefs.locale)
    this.noted = mood ? performance.now() : 0
    this.ctrl.classList.toggle("trouble", mood === "retry" || mood === "behind")
    this.label.textContent = {
      "": tr("标签页转写中", "Transcribing tab"),
      quiet: tr("没有听到人声", "No speech heard"),
      unclear: tr("这一段没有听出说话声", "No words in this part"),
      retry: tr("转写接口没有回应，正在重试", "The speech service didn’t answer. Retrying"),
      behind: tr("转写跟不上，跳过了一段", "Fell behind and skipped a part"),
    }[mood]
  }
  remove() {
    clearTimeout(this.calm)
    cancelAnimationFrame(this.raf)
    this.size.disconnect()
    this.stopped.abort()
    this.ui.remove()
  }
}
