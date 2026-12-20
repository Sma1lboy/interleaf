import { send } from "../core/bridge"
import type { FloatConfig, FloatActivity, FloatIntent } from "../core/float"
import { localize, themeName, type PublicSettings } from "../core/model"
import { explainSurfaceError } from "../core/errors"
import { div, span, el, strokeIcon, compactPaths } from "../ui/controls"
import tokens from "../ui/tokens.css"
import styles from "./float.css"
import { observeReading } from "./reading-state"

const request = <T = void>(intent: FloatIntent) => send<T>({ kind: "float", intent })

function mark() {
  const picture = strokeIcon("M8 4H3v13m13 3h5V7", 22)
  const bracket = picture.firstElementChild!
  bracket.setAttribute("class", "brackets")
  bracket.setAttribute("stroke-width", "1.8")
  const lines = bracket.cloneNode() as SVGPathElement
  lines.setAttribute("class", "bars")
  lines.setAttribute("d", "M8 9h8m-8 6h5")
  picture.append(lines)
  return div("mark", picture)
}

// The idle script is top-frame only. It never imports the reader or touches the page's text.
function install() {
  let config: FloatConfig | undefined
  let activity: FloatActivity = {}
  let ui: ReturnType<typeof create> | undefined
  let stale = false,
    version = 0
  let pending = false
  observeReading((busy) => {
    pending = busy
    ui?.progress(busy)
  })
  function render() {
    if (
      !config?.enabled ||
      config.hidden ||
      document.fullscreenElement ||
      document.designMode === "on" ||
      document.body?.isContentEditable
    ) {
      ui?.destroy()
      ui = undefined
      return
    }
    ui ??= create()
    ui.render(config, activity)
    ui.progress(pending)
  }
  async function refresh() {
    if (document.visibilityState !== "visible") {
      stale = true
      return
    }
    stale = false
    const seq = ++version
    try {
      const next = await request<FloatConfig>({ op: "init" })
      if (seq !== version) return
      config = next
      render()
    } catch {
      if (seq === version && !chrome.runtime?.id) ui?.destroy()
    }
  }
  function sync(data: PublicSettings, reset = false) {
    if (reset) activity = {}
    if (!config) {
      void refresh()
      return
    }
    config = {
      ...config,
      enabled: data.prefs.floating,
      theme: data.prefs.theme,
      locale: data.prefs.locale,
      ready: data.ready,
    }
    render()
  }
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (!chrome.runtime.id || sender.id !== chrome.runtime.id) return
    if (message.kind === "perform" && message.action.op === "prefs")
      sync(message.action.settings, message.action.reset)
    if (message.kind === "float-activity") {
      activity = { ...activity, ...message.activity }
      render()
    }
    if (message.kind === "float-refresh") void refresh()
    if (message.kind === "float-site") {
      if (message.show) {
        void request({ op: "show" }).then(
          () => {
            if (config) config.hidden = false
            render()
            respond({ hidden: false })
          },
          () => respond({ hidden: true }),
        )
        return true
      }
      respond({ hidden: !!config?.hidden })
    }
  })
  document.addEventListener("fullscreenchange", render)
  const contrast = matchMedia("(prefers-color-scheme: dark)")
  contrast.addEventListener("change", () => {
    if (config?.theme === "system") render()
  })
  document.addEventListener("visibilitychange", () => {
    if (stale) void refresh()
  })
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) void refresh()
  })
  void refresh()

  function create() {
    const host = document.createElement("div")
    host.setAttribute("data-rove-translate", "float")
    host.translate = false
    const root = host.attachShadow({ mode: "closed" })
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(tokens + styles)
    root.adoptedStyleSheets = [sheet]
    const trigger = el("button", "trigger")
    trigger.type = "button"
    const word = span("word")
    trigger.append(word, mark())
    const control = (glyph: "captions" | "settings" | "exit", f: () => void) => {
      const b = el("button", "icon-btn", strokeIcon(compactPaths[glyph]))
      b.type = "button"
      b.onclick = (e) => {
        if (e.isTrusted) f()
      }
      return b
    }
    const cc = control("captions", () => void act("captions"))
    const panel = control("settings", () => void act("panel"))
    const hide = control("exit", () => void act("hide"))
    const tray = div("tray", cc, panel, hide)
    const tip = div("tip")
    tip.role = "status"
    const rail = div("rail", trigger, tray, tip)
    rail.role = "group"
    rail.ariaLabel = "Rove Translate"
    root.append(rail)
    document.documentElement.append(host)

    let dragging: { id: number; start: number; pos: number; moved: boolean } | undefined
    let stopClick = false,
      busy = false
    let notice = "",
      hover = ""
    let tipTimer: ReturnType<typeof setTimeout> | undefined
    let closeTimer: ReturnType<typeof setTimeout> | undefined
    let longPress: ReturnType<typeof setTimeout> | undefined
    let tr = localize(config!.locale)
    function position(value: number) {
      rail.style.setProperty("--y", value * 100 + "dvh")
      rail.toggleAttribute("data-bottom", value > 0.65)
    }
    function open() {
      clearTimeout(closeTimer)
      if (!dragging?.moved) rail.setAttribute("data-open", "")
    }
    function close() {
      clearTimeout(closeTimer)
      hover = ""
      tip.textContent = notice
      rail.removeAttribute("data-open")
    }
    function message(s: string) {
      clearTimeout(tipTimer)
      notice = s
      tip.textContent = s
      tipTimer = setTimeout(() => {
        notice = ""
        tip.textContent = hover
      }, 3800)
    }
    function deferClose(delay = 170) {
      clearTimeout(closeTimer)
      closeTimer = setTimeout(() => {
        if (!rail.matches(":focus-visible") && !root.activeElement?.matches(":focus-visible")) close()
      }, delay)
    }
    for (const b of [trigger, cc, panel, hide]) {
      const show = () => {
        if (dragging?.moved) return
        open()
        hover = b === trigger ? "" : b.ariaLabel || ""
        if (!notice) tip.textContent = hover
      }
      b.onpointerenter = (e) => {
        if (e.isTrusted && e.pointerType !== "touch") show()
      }
      b.onfocus = () => {
        if (b.matches(":focus-visible")) show()
      }
      b.onpointerleave = () => {
        hover = ""
        if (!notice) tip.textContent = ""
      }
    }
    rail.onpointerenter = (e) => {
      if (e.isTrusted && e.pointerType !== "touch") open()
    }
    rail.onpointermove = (e) => {
      if (!dragging && e.isTrusted && e.pointerType === "mouse" && !rail.hasAttribute("data-open")) open()
    }
    rail.onpointerleave = (e) => {
      if (e.pointerType !== "touch") deferClose()
    }
    rail.addEventListener("focusout", (e) => {
      if (!(e.relatedTarget instanceof Node) || !rail.contains(e.relatedTarget)) deferClose(0)
    })
    rail.oncontextmenu = (e) => {
      if (!e.isTrusted) return
      e.preventDefault()
      open()
      deferClose(4600)
    }
    rail.onkeydown = (e) => {
      if (!e.isTrusted) return
      if (e.key === "Escape") {
        e.preventDefault()
        trigger.focus({ preventScroll: true })
        close()
      } else if (e.target === trigger && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        e.preventDefault()
        const next = Math.max(0, Math.min(1, config!.position + (e.key === "ArrowUp" ? -0.05 : 0.05)))
        if (next !== config!.position) move(next)
      }
      e.stopPropagation()
    }
    function move(y: number) {
      config!.position = y
      position(y)
      void request({ op: "move", position: y }).catch((e) => message(explainSurfaceError(e, config!.locale)))
    }
    trigger.onpointerdown = (e) => {
      if (!e.isTrusted || !e.isPrimary || e.button !== 0) return
      if (e.pointerType === "mouse") open()
      stopClick = false
      const box = rail.getBoundingClientRect()
      dragging = { id: e.pointerId, start: e.clientY, pos: box.top + box.height / 2, moved: false }
      trigger.setPointerCapture(e.pointerId)
      if (e.pointerType === "touch") {
        longPress = setTimeout(() => {
          stopClick = true
          open()
          deferClose(4600)
        }, 470)
      }
    }
    trigger.onpointermove = (e) => {
      if (!e.isTrusted || !dragging || dragging.id !== e.pointerId) return
      const delta = e.clientY - dragging.start
      if (!dragging.moved && Math.abs(delta) < 5) return
      if (!dragging.moved) {
        clearTimeout(longPress)
        dragging.moved = true
        stopClick = true
        rail.setAttribute("data-drag", "")
        close()
      }
      position(Math.max(0, Math.min(1, (dragging.pos + delta) / Math.max(1, innerHeight))))
    }
    function end(e: PointerEvent) {
      if (!dragging || dragging.id !== e.pointerId) return
      clearTimeout(longPress)
      const d = dragging
      dragging = undefined
      rail.removeAttribute("data-drag")
      if (e.pointerType === "touch" && !d.moved && stopClick) deferClose(4600)
      if (!d.moved) return
      if (e.type === "pointerup")
        move(Math.max(0, Math.min(1, (d.pos + e.clientY - d.start) / Math.max(1, innerHeight))))
      else position(config!.position)
    }
    trigger.onpointerup = end
    trigger.onlostpointercapture = end
    trigger.onpointercancel = end
    trigger.onclick = (e) => {
      if (!e.isTrusted) return
      if (stopClick && e.detail) {
        stopClick = false
        return
      }
      void act("page")
    }

    async function act(op: "page" | "captions" | "panel" | "hide") {
      if (busy) return
      busy = true
      clearTimeout(tipTimer)
      notice = hover = tip.textContent = ""
      rail.ariaBusy = "true"
      try {
        const result = await request<(FloatActivity & { waiting?: boolean }) | undefined>({ op })
        if (op === "hide") {
          config!.hidden = true
          render()
          return
        }
        if (result) {
          activity = { ...activity, ...result }
          render()
          if (result.waiting)
            message(
              tr(
                "等待字幕。可在扩展面板导入字幕或开启转写。",
                "Waiting for captions. Import a file or start transcription in the panel.",
              ),
            )
        }
        if (
          op === "panel" ||
          !result ||
          (!rail.matches(":hover") && !root.activeElement?.matches(":focus-visible"))
        )
          close()
      } catch (e) {
        message(explainSurfaceError(e, config!.locale))
      } finally {
        busy = false
        rail.ariaBusy = "false"
      }
    }
    return {
      progress(active: boolean) {
        trigger.ariaBusy = String(active)
        rail.toggleAttribute("data-working", active)
      },
      render(c: FloatConfig, a: FloatActivity) {
        if (!host.isConnected) document.documentElement.append(host)
        tr = localize(c.locale)
        rail.lang = c.locale === "zh" ? "zh-CN" : "en"
        rail.dataset.theme = themeName(c.theme)
        if (!dragging) position(c.position)
        rail.toggleAttribute("data-video", !!a.captions)
        const label = !c.ready
          ? tr("选择翻译接口", "Choose service")
          : a.page
            ? tr("恢复原文", "Show original")
            : tr("翻译网页", "Translate page")
        if (word.textContent !== label) word.textContent = label
        trigger.ariaLabel = label
        trigger.ariaDescription = tr(
          "上下拖动或按方向键调整位置，长按展开。",
          "Drag or use arrow keys to move. Hold to expand.",
        )
        trigger.ariaPressed = String(!!a.page)
        cc.ariaPressed = String(!!a.captions)
        cc.ariaLabel = a.audio
          ? tr("停止转写", "Stop transcription")
          : a.captions
            ? tr("关闭双语字幕", "Turn off captions")
            : tr("双语字幕", "Bilingual captions")
        panel.ariaLabel = tr("打开扩展面板", "Open extension panel")
        hide.ariaLabel = tr("在本站隐藏", "Hide on this site")
      },
      destroy() {
        clearTimeout(tipTimer)
        clearTimeout(longPress)
        clearTimeout(closeTimer)
        host.remove()
      },
    }
  }
}

const world = globalThis as typeof globalThis & { roveFloatInstalled?: boolean }
if (
  window.top === window &&
  document.contentType === "text/html" &&
  document.documentElement &&
  !world.roveFloatInstalled
) {
  world.roveFloatInstalled = true
  install()
}
