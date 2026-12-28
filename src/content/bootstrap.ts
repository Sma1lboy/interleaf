import { blankStatus, type Action, type PublicSettings } from "../core/model"
import { primaryVideo, videoScore } from "../video/media"
import { watchCaptionRequests } from "../video/youtube"

type Module = typeof import("./index")
type Client = ReturnType<Module["attach"]>
function boot() {
  let engine: Client | undefined
  let pending: Promise<Client> | undefined
  let prefs: PublicSettings | undefined
  async function load() {
    if (engine) return engine
    // Dynamic extension URLs keep the reader out of the startup path on ordinary pages.
    pending ??= import(chrome.runtime.getURL("engine.js"))
      .then((m: Module) => (engine = m.attach(prefs)))
      .finally(() => {
        pending = undefined
      })
    return pending
  }
  function status(deep = false) {
    if (engine) return engine.status(deep)
    const video = primaryVideo(deep)
    return { ...blankStatus, video: !!video, score: video ? videoScore(video) : 0 }
  }
  async function perform(action: Action) {
    if (action.op === "status") return { ...status(), frames: window.length }
    if (action.op === "prefs") {
      prefs = action.settings
      return engine?.perform(action)
    }
    if (action.op === "page" && action.on === false && !engine) return status()
    return (await load()).perform(action)
  }
  chrome.runtime.onMessage.addListener((msg, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return
    if (msg?.kind === "perform") {
      void perform(msg.action).then(
        (value) => respond({ ok: true, value }),
        (err) => respond({ ok: false, error: engine ? err?.message : "disconnected" }),
      )
      return true
    }
    if (msg?.kind === "probe") {
      const data = status(true)
      if (window.top === window || data.captions || data.video)
        void chrome.runtime.sendMessage({ kind: "frame", ticket: msg.ticket, data }).catch(() => {})
      return
    }
    if (msg?.kind === "child-page" && window.top !== window) {
      try {
        if (window.top?.location.origin === location.origin && innerWidth > 60 && innerHeight > 60)
          void perform(msg.action).catch(() => {})
      } catch {}
    }
  })
  let count = 0,
    epoch = 0,
    last = 0,
    composition = false
  let owner: WeakRef<HTMLElement> | undefined
  function reset() {
    count = 0
    epoch++
  }
  window.addEventListener(
    "compositionstart",
    () => {
      composition = true
      reset()
      engine?.input.cancel()
    },
    true,
  )
  window.addEventListener(
    "compositionend",
    () => {
      composition = false
      reset()
    },
    true,
  )
  window.addEventListener("blur", reset, true)
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape" && event.isTrusted && engine?.input.cancel()) {
        event.preventDefault()
        event.stopPropagation()
        reset()
        return
      }
      if (
        event.key !== " " ||
        event.repeat ||
        event.altKey ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        composition ||
        event.isComposing ||
        event.keyCode === 229 ||
        !event.isTrusted ||
        event.defaultPrevented ||
        !chrome.runtime?.id ||
        prefs?.prefs.input === false
      ) {
        reset()
        return
      }
      const target = event.composedPath()[0]
      if (
        !(target instanceof HTMLElement) ||
        !(
          target instanceof HTMLTextAreaElement ||
          (target instanceof HTMLInputElement && ["text", "search"].includes(target.type)) ||
          target.isContentEditable
        )
      ) {
        reset()
        return
      }
      const now = performance.now()
      if (owner?.deref() !== target || now - last > 350) {
        reset()
        owner = new WeakRef(target)
      }
      last = now
      if (++count < 3) return
      reset()
      const version = epoch
      // Wait for the trusted key's edit. Keep regular spaces untouched when the gesture is disabled.
      setTimeout(() => {
        if (version !== epoch || event.defaultPrevented) return
        void load()
          .then((client) => client.input.trigger(target, () => version === epoch))
          .catch(() => {})
      }, 0)
    },
    true,
  )
}
const entry = globalThis as typeof globalThis & { roveTranslateBooted?: boolean }
if (!entry.roveTranslateBooted) {
  entry.roveTranslateBooted = true
  watchCaptionRequests()
  boot()
}
