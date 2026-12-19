import { reply, send, translateText } from "../core/bridge"
import { codeOf, explain, fail } from "../core/errors"
import { blankStatus, defaults, localize, type Action, type PublicSettings, type Status } from "../core/model"
import { primaryVideo, videoScore } from "../video/media"
import { Captions } from "../video/player"
import { InputTranslator } from "./input"
import { PageReader } from "./page"
import { dismiss, selectionCard, toast } from "./surface"

function boot() {
  let cached: PublicSettings | undefined
  let loading: Promise<PublicSettings> | undefined
  let reader: PageReader | undefined
  let player: Captions | undefined
  let lastError: string | undefined
  const options = () => void send({ kind: "options" }).catch(() => {})
  async function get() {
    if (cached) return cached
    loading ??= send<PublicSettings>({ kind: "public" }).finally(() => {
      loading = undefined
    })
    const prefs = await loading
    return (cached ??= prefs)
  }
  const input = new InputTranslator(get, options, () => cached)
  function notify(code?: string) {
    if (!code || code === "canceled") return
    const prefs = cached?.prefs ?? defaults.prefs
    const tr = localize(prefs.locale)
    toast(prefs, explain(code, prefs.locale), {
      error: true,
      duration: 5000,
      action: tr("设置", "Settings"),
      click: options,
    })
  }
  const problem = (err: string) => {
    lastError = err
    notify(err)
  }
  function stopPlayer() {
    player?.stop()
    player = undefined
    lastError = undefined
  }
  const haltAudio = () => {
    stopPlayer()
    void send({ kind: "end-capture" }).catch(() => {})
  }
  function selection(value: string | undefined, config: PublicSettings) {
    const { prefs } = config
    const sel = getSelection()
    if (!value && !sel?.toString().trim() && input.focused()) return
    const source = (value || sel?.toString() || "").trim()
    if (!source) fail("nothing")
    const rect = sel?.rangeCount ? sel.getRangeAt(0).getBoundingClientRect() : undefined
    const controller = new AbortController()
    const result = translateText(source, prefs, "selection", controller.signal).catch((error) => {
      throw new Error(explain(error, prefs.locale))
    })
    selectionCard(prefs, rect, result, controller)
  }
  function status(deep = false): Status & { score: number } {
    const v = primaryVideo(deep)
    return {
      ...blankStatus,
      ...reader?.state,
      page: !!reader,
      video: !!v,
      source: player?.source ?? "none",
      captions: !!player,
      audio: !!player?.audio,
      score: v ? videoScore(v) : 0,
      ccError: lastError || player?.error,
      mediaName: player?.name,
    }
  }
  function sync(config: PublicSettings, reset = false) {
    const old = cached?.prefs
    const { prefs } = config
    cached = config
    if (reset) {
      input.cancel()
      reader?.stop()
      reader = undefined
      stopPlayer()
      dismiss()
      return
    }
    const languages = old?.from !== prefs.from || old.to !== prefs.to
    if (reader) {
      if (languages) {
        reader.stop()
        reader = new PageReader(prefs, notify)
      } else if (old.display !== prefs.display) reader.mode(prefs)
    }
    if (
      player &&
      (languages ||
        old.display !== prefs.display ||
        old.captionSize !== prefs.captionSize ||
        old.theme !== prefs.theme)
    ) {
      if (player.audio && languages) haltAudio()
      else {
        try {
          player = player.reconfigure(prefs)
        } catch (e) {
          stopPlayer()
          problem(codeOf(e))
        }
      }
    }
    if (!prefs.input) input.cancel()
  }
  async function perform(action: Action) {
    if (action.op === "prefs") {
      sync(action.settings, action.reset)
      return
    }
    if (action.op === "status") return status()
    if (action.op === "spoken") {
      player?.spoken(action.text, action.translated)
      return
    }
    if (action.op === "problem") {
      problem(action.error)
      return
    }
    if (action.op === "audio" && !action.on) {
      stopPlayer()
      return
    }
    const info = await get()
    if (!info.ready) fail("config")
    const { prefs } = info
    switch (action.op) {
      case "page": {
        const on = action.on ?? !reader
        if (on && !reader) reader = new PageReader(prefs, notify)
        if (!on) {
          reader?.stop()
          reader = undefined
          dismiss()
        }
        break
      }
      case "retry":
        reader?.retry()
        break
      case "selection":
        selection(action.value, info)
        break
      case "captions": {
        const on = action.on ?? !player
        if (player?.audio) haltAudio()
        else stopPlayer()
        if (on) player = new Captions(prefs, { lines: action.lines, file: action.file }, problem)
        break
      }
      case "audio":
        stopPlayer()
        player = new Captions(prefs, { stopAudio: haltAudio }, problem)
        break
    }
    return status()
  }
  chrome.runtime.onMessage.addListener((msg, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return
    if (msg?.kind === "perform") return reply(perform(msg.action), respond)
    if (msg?.kind === "probe") {
      const data = status(true)
      if (window.top === window || data.captions || data.video)
        void send({ kind: "frame", ticket: msg.ticket, data }).catch(() => {})
      return
    }
    if (msg?.kind === "child-page" && window.top !== window) {
      try {
        if (window.top?.location.origin === location.origin && innerWidth > 60 && innerHeight > 60)
          void perform(msg.action).catch(() => {})
      } catch {}
    }
  })
  window.addEventListener("pagehide", (event) => {
    if (player?.audio) haltAudio()
    input.cancel()
    dismiss()
    if (!event.persisted) {
      stopPlayer()
      reader?.stop()
    }
  })
}
const entry = globalThis as typeof globalThis & { roveTranslateBooted?: boolean }
if (!entry.roveTranslateBooted) {
  entry.roveTranslateBooted = true
  boot()
}
