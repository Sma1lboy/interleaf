import { send, translateText } from "../core/bridge"
import { codeOf, explain, fail } from "../core/errors"
import { blankStatus, defaults, localize, type Action, type PublicSettings, type Status } from "../core/model"
import { primaryVideo, videoScore } from "../video/media"
import { attachedTranscript, playerKey } from "../video/transcript"
import { Captions } from "../video/player"
import { InputTranslator } from "./input"
import { PageReader } from "./page"
import { dismiss, selectionCard, toast } from "./surface"

export function attach(initial?: PublicSettings) {
  let cached = initial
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
  const input = new InputTranslator(get, options)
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
  function privateSelection() {
    const selector =
      '[data-private], [data-1p-ignore], [contenteditable]:not([contenteditable="false"]), input, textarea, [role="textbox"]'
    const sel = getSelection()
    const anchor = sel?.anchorNode
    const el = anchor instanceof Element ? anchor : anchor?.parentElement
    return !!(el?.closest(selector) || document.activeElement?.closest(selector))
  }
  function selection(value: string | undefined, config: PublicSettings) {
    const { prefs } = config
    const sel = getSelection()
    if (privateSelection()) {
      if (!value && input.focused()) return
      fail("nothing")
    }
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
      video: !!v || !!player?.hasVideo,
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
    if (action.op === "selected-text")
      return privateSelection() ? "" : (getSelection()?.toString().trim().slice(0, 32000) ?? "")
    if (action.op === "player-key")
      return player || primaryVideo()?.textTracks.length ? "" : playerKey(location.href)
    if (action.op === "transcript") return attachedTranscript(action.key)
    if (action.op === "spoken") {
      player?.spoken(action.id, action.text, action.translated, action.failed)
      return
    }
    if (action.op === "mood") {
      player?.mood(action.mood)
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
  window.addEventListener("pagehide", (event) => {
    if (player?.audio) haltAudio()
    input.cancel()
    dismiss()
    if (!event.persisted) {
      stopPlayer()
      reader?.stop()
    }
  })
  return { perform, status, input }
}
