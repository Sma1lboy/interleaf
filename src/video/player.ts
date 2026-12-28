import { send, translateText } from "../core/bridge"
import { codeOf, fail } from "../core/errors"
import { isTarget, readable } from "../core/language"
import type { Line, Mood, Preferences, Status } from "../core/model"
import {
  liveCaptions,
  Mask,
  playerScope,
  preferredTrack,
  primaryVideo,
  trackLines,
  trackWindow,
} from "./media"
import { SubtitleOverlay } from "./overlay"
import { Reel } from "./speech"
import { Timeline } from "./timeline"
import { captionRequest, fetchCaptions, watchesCaptions } from "./youtube"

const pageURL = () => location.href.split("#")[0]

// Automatic captions grow word by word, then drop their first line. Is `next` still the same speech as `prev`?
export function continues(prev: string, next: string) {
  if (!prev) return false
  for (let at = 0; ;) {
    const tail = prev.slice(at)
    if (next.startsWith(tail) && (!at || tail.length >= 6)) return true
    const gap = prev.indexOf(" ", at)
    if (gap < 0) return false
    at = gap + 1
  }
}

export class Captions {
  private abort = new AbortController()
  private mediaAbort?: AbortController
  private video?: HTMLVideoElement
  private track?: TextTrack
  private savedMode?: TextTrackMode
  private timeline?: Timeline
  // The whole caption file of a YouTube video, once the player has asked for one.
  private script: { key: string; lines?: Line[]; busy?: boolean; waited?: boolean } = { key: "" }
  private pendingDOM?: ReturnType<typeof setTimeout>
  private pendingFrom = 0
  private overlay?: SubtitleOverlay
  private cache = new Map<string, string>()
  private inFlight = new Set<string>()
  private failures = new Map<string, number>()
  private current = ""
  private active: string[] = []
  // The latest translation of a line that is still growing. It stays up until a fuller one arrives.
  private carry = { source: "", target: "", serial: 0 }
  private serial = 0
  private hide: Mask = new Mask()
  private dom?: MutationObserver
  private domRoot?: ParentNode
  private delay?: ReturnType<typeof setTimeout>
  private aheadBusy = false
  private aheadAfter = 0
  private prefetch?: ReturnType<typeof setTimeout>
  private reel = new Reel(
    (source, target, state) => this.overlay?.show(source, target, state),
    (seconds, run) => {
      const timer = setTimeout(run, seconds * 1000)
      return () => clearTimeout(timer)
    },
    () => performance.now() / 1000,
  )
  private update: ReturnType<typeof setInterval>
  private lastSrc = ""
  private page = pageURL()
  private length = 0
  private controlledCC?: HTMLButtonElement
  source: Status["source"] = "none"
  error?: string
  constructor(
    private prefs: Preferences,
    private options: { lines?: Line[]; file?: string; stopAudio?: () => void },
    private notify: (error: string) => void,
  ) {
    const video = primaryVideo()
    if (!video && !options.stopAudio) fail("noVideo")
    this.attach(video)
    this.update = setInterval(this.refresh, 950)
    document.addEventListener("play", this.refresh, { capture: true, signal: this.abort.signal })
  }
  get hasVideo() {
    return !!this.video?.isConnected
  }
  get name() {
    return this.options.file
  }
  get audio() {
    return !!this.options.stopAudio
  }
  private refresh = () => {
    if (this.abort.signal.aborted) return
    let v = this.video
    if (!v?.isConnected || v.paused || v.ended || !v.clientWidth) {
      v = primaryVideo(!v?.isConnected) || (v?.isConnected ? v : undefined)
    }
    if (v !== this.video || (!this.audio && v?.currentSrc !== this.lastSrc)) {
      // Streaming players make a new blob: URL after a long seek or a quality change. That is still the same film.
      const src = v?.currentSrc
      const changed = src?.startsWith("blob:")
        ? pageURL() !== this.page
        : !!src && !!this.lastSrc && src !== this.lastSrc
      if (this.options.lines && changed) {
        this.options = { ...this.options, lines: undefined, file: undefined }
      }
      this.attach(v)
      return
    }
    if (v && !this.audio && !this.options.lines) this.checkTrack()
    if (this.dom) this.readDOM()
  }
  private detach() {
    this.mediaAbort?.abort()
    this.dom?.disconnect()
    this.dom = undefined
    this.domRoot = undefined
    clearTimeout(this.delay)
    this.clearPendingDOM()
    clearTimeout(this.prefetch)
    this.delay = undefined
    this.prefetch = undefined
    this.releaseTrack()
    this.hide.clear()
    this.overlay?.remove()
    this.timeline = undefined
    this.current = ""
    this.active = []
    this.source = "none"
    if (this.controlledCC?.isConnected && this.controlledCC.getAttribute("aria-pressed") === "true")
      this.controlledCC.click()
    this.controlledCC = undefined
  }
  private attach(video?: HTMLVideoElement) {
    this.detach()
    this.video = video
    this.lastSrc = video?.currentSrc ?? ""
    this.mediaAbort = new AbortController()
    const { signal } = this.mediaAbort
    if (!video && !this.audio) return
    this.overlay = new SubtitleOverlay(this.prefs, video, this.options.stopAudio)
    if (this.audio) {
      this.source = "audio"
      video?.addEventListener(
        "seeking",
        () => {
          this.reel.clear()
          void send({ kind: "seek-capture" }).catch(() => {})
        },
        { signal },
      )
      return
    }
    if (!video) return
    if (this.options.lines) {
      this.timeline = new Timeline(this.options.lines)
      this.source = this.options.file ? "file" : "track"
      const active = Array.from(video.textTracks).find(
        (t) => t.mode === "showing" && (t.kind === "captions" || t.kind === "subtitles"),
      )
      if (active) this.useTrack(active)
    } else {
      this.checkTrack()
      for (const event of ["change", "addtrack", "removetrack"])
        video.textTracks.addEventListener(event, this.checkTrack, { signal })
    }
    for (const event of ["timeupdate", "seeking", "seeked", "loadedmetadata", "playing", "ratechange"])
      video.addEventListener(event, this.tick, { signal })
    video.addEventListener("ended", this.clear, { signal })
    this.tick()
  }
  private releaseTrack() {
    if (this.track) {
      this.track.removeEventListener("cuechange", this.cueChanged)
      if (this.savedMode !== undefined && this.track.mode === "hidden") this.track.mode = this.savedMode
    }
    this.track = undefined
    this.savedMode = undefined
  }
  private useTrack(track: TextTrack) {
    this.releaseTrack()
    this.track = track
    this.savedMode = track.mode
    if (track.mode !== "hidden") track.mode = "hidden"
    if (!this.options.lines) track.addEventListener("cuechange", this.cueChanged)
  }
  private checkTrack = () => {
    if (!this.video || this.audio || this.options.lines) return
    const track = preferredTrack(this.video, this.prefs.from)
    if (track !== this.track) {
      this.clear()
      if (track) {
        if (track.mode === "showing" && this.savedMode === "showing") this.savedMode = "disabled"
        this.useTrack(track)
      } else this.releaseTrack()
    } else if (track && track.mode !== "hidden") {
      this.savedMode = track.mode
      track.mode = "hidden"
    }
    this.cueChanged()
  }
  private cueChanged = () => {
    if (this.options.lines || this.audio) return
    if (!this.track?.cues?.length) {
      if (this.source === "track" && !this.timeline) {
        this.clear()
        this.source = "none"
      }
      this.watchDOM()
      return
    }
    if (this.dom) {
      this.dom.disconnect()
      this.dom = undefined
      this.clearPendingDOM()
      this.hide.clear()
    }
    this.source = "track"
    this.tick()
  }
  private clearPendingDOM() {
    clearTimeout(this.pendingDOM)
    this.pendingFrom = 0
    this.pendingDOM = undefined
  }
  private watchDOM() {
    if (!this.video || this.dom || this.options.lines || this.audio) return
    const scope = (this.domRoot = playerScope(this.video))
    this.dom = new MutationObserver((records) => {
      if (records.every((r) => r.target instanceof Element && r.target.closest("[data-rove-translate]")))
        return
      // Mask new lines before they are painted. Reading them can wait for the rest of the change.
      this.hide.apply(liveCaptions(scope).nodes)
      if (this.delay) return
      this.delay = setTimeout(() => {
        this.delay = undefined
        this.readDOM()
      }, 72)
    })
    this.dom.observe(scope, { childList: true, characterData: true, subtree: true })
    const cc = scope.querySelector<HTMLButtonElement>(".ytp-subtitles-button[aria-pressed=false]")
    if (cc && cc.offsetWidth > 0 && !cc.disabled && cc.getAttribute("aria-disabled") !== "true") {
      this.controlledCC = cc
      cc.click()
    }
    this.readDOM()
  }
  // True when the caption file, and not the words on screen, decides what is shown.
  private readScript(speaking: boolean) {
    const live = this.video?.duration === Infinity || !!this.domRoot?.querySelector(".ytp-live")
    const request = live ? undefined : captionRequest()
    if ((request?.key ?? "") !== this.script.key) {
      const script: typeof this.script = (this.script = { key: request?.key ?? "", busy: !!request })
      if (this.timeline) {
        this.timeline = undefined
        this.source = "none"
        this.clear()
      }
      if (request)
        void fetchCaptions(request.url, this.abort.signal)
          .then((lines) => {
            script.lines = lines
          })
          .catch(() => {}) // The words on screen still work.
          .then(() => {
            script.busy = false
            if (!this.abort.signal.aborted) this.readDOM()
          })
    }
    // The first words can be on screen a moment before the browser reports the request behind them.
    if (speaking && !live && !request && watchesCaptions() && !this.script.waited) {
      const { script } = this
      script.waited = script.busy = true
      setTimeout(() => {
        script.busy = false
        if (!this.abort.signal.aborted) this.readDOM()
      }, 600)
    }
    if (this.script.lines?.length && !this.timeline) {
      this.clearPendingDOM()
      this.timeline = new Timeline(this.script.lines)
      this.source = "track"
    }
    return !!this.script.busy || !!this.timeline
  }
  private readDOM() {
    if (!this.dom || !this.domRoot || this.audio) return
    const { nodes, text } = liveCaptions(this.domRoot)
    this.hide.apply(nodes)
    if (this.readScript(!!text)) {
      this.tick()
      return
    }
    if (text) this.source = "dom"
    else if (this.source !== "dom") this.source = "none"
    if (this.current === text) {
      if (text && !this.pendingDOM) void this.translate(text)
      return
    }
    this.current = text
    this.active = text ? [text] : []
    this.paint()
    clearTimeout(this.pendingDOM)
    if (!text || this.cache.has(text)) {
      this.clearPendingDOM()
      return
    }
    // Live players can update a caption a word at a time.
    const now = performance.now()
    if (!this.pendingFrom) this.pendingFrom = now
    this.pendingDOM = setTimeout(
      () => {
        this.clearPendingDOM()
        if (this.source === "dom" && text === this.current) void this.translate(text)
      },
      Math.max(0, Math.min(155, this.pendingFrom + 900 - now)),
    )
  }
  private window() {
    if (!this.video || this.audio || this.abort.signal.aborted) return
    const t = this.video.currentTime
    if (this.timeline && !this.options.lines) {
      // The file knows nothing about YouTube's ads, or about a viewer who turned CC off.
      const off =
        this.video.closest(".ad-showing") ||
        this.domRoot?.querySelector(".ytp-subtitles-button[aria-pressed=false]")
      return off ? { current: [], next: [] } : this.timeline.window(t)
    }
    if (this.timeline) {
      // An ad borrows the player and is shorter than the film, so its clock means nothing to the file.
      const { duration } = this.video
      if (duration > this.length) this.length = duration
      return duration < this.length - 2 ? { current: [], next: [] } : this.timeline.window(t)
    }
    if (this.source === "track" && this.track) return trackWindow(this.track, t)
  }
  private tick = () => {
    const view = this.window()
    if (!view) return
    this.draw([...new Set(view.current.map((l) => l.text))])
    if (
      this.prefetch === undefined &&
      view.next.some((row) => !this.cache.has(row.text) && !this.inFlight.has(row.text))
    ) {
      this.prefetch = setTimeout(() => {
        this.prefetch = undefined
        const current = this.window()
        if (current) for (const row of current.next) void this.translate(row.text)
      }, 95)
    }
    if (view.next.length) void this.translateAhead()
  }
  // The words are all known in advance, so translate from here to the end, a few lines at a time.
  private async translateAhead() {
    if (this.aheadBusy || performance.now() < this.aheadAfter) return
    this.aheadBusy = true
    const { timeline, track } = this
    while (!this.abort.signal.aborted && timeline === this.timeline && track === this.track) {
      const now = this.video?.currentTime ?? 0
      const rows = new Set<string>()
      for (const { end, text } of timeline?.lines ?? trackLines(track)) {
        if (end <= now || this.cache.has(text) || this.inFlight.has(text)) continue
        if ((this.failures.get(text) ?? 0) > Date.now()) continue
        rows.add(text)
        if (rows.size === 8) break
      }
      if (rows.size) await Promise.all([...rows].map((text) => this.translate(text)))
      // Nothing left, or the service refused. Look again later instead of going down the whole list.
      if (!rows.size || this.error) {
        this.aheadAfter = performance.now() + (this.error ? 15000 : 2000)
        break
      }
      // An hour of speech is over a hundred requests. Free services refuse a burst of them.
      await new Promise((done) => setTimeout(done, 3000))
    }
    this.aheadBusy = false
  }
  private clear = () => {
    this.current = ""
    this.active = []
    this.overlay?.show("", "")
  }
  private draw(lines: string[]) {
    const key = lines.join("\n")
    if (key !== this.current) {
      this.current = key
      this.active = lines
      this.paint()
    }
    for (const text of lines) void this.translate(text)
  }
  private paint() {
    const missing = this.active.filter((text) => !this.cache.has(text))
    if (!missing.length) {
      this.overlay?.show(this.current, this.active.map((text) => this.cache.get(text)).join("\n"))
      return
    }
    if (this.source === "dom" && continues(this.carry.source, this.current)) {
      this.overlay?.show(this.current, this.carry.target)
      return
    }
    const waiting = missing.filter((text) => readable(text) && !isTarget(text, this.prefs))
    const failed = waiting.some((text) => (this.failures.get(text) ?? 0) > Date.now())
    this.overlay?.show(this.current, "", failed ? "failed" : waiting.length ? "pending" : "")
  }
  private async translate(text: string) {
    if (
      this.inFlight.has(text) ||
      this.cache.has(text) ||
      this.abort.signal.aborted ||
      (this.failures.get(text) ?? 0) > Date.now()
    )
      return
    this.inFlight.add(text)
    const serial = ++this.serial
    try {
      const value =
        !readable(text) || isTarget(text, this.prefs)
          ? text
          : await translateText(text, this.prefs, "caption", this.abort.signal)
      if (this.abort.signal.aborted) return
      this.cache.set(text, value)
      this.failures.delete(text)
      this.error = undefined
      const room = 900 + (this.timeline?.lines.length ?? this.track?.cues?.length ?? 0)
      if (this.cache.size > room) this.cache.delete(this.cache.keys().next().value!)
      if (this.source === "dom" && serial > this.carry.serial && continues(text, this.current))
        this.carry = { source: text, target: value, serial }
      if (this.active.includes(text) || this.carry.serial === serial) this.paint()
    } catch (e) {
      if (this.abort.signal.aborted) return
      this.failures.set(text, Date.now() + 15000)
      if (this.failures.size > 128) this.failures.delete(this.failures.keys().next().value!)
      if (!this.error) this.notify(codeOf(e))
      this.error = codeOf(e)
      if (this.active.includes(text)) this.paint()
    } finally {
      this.inFlight.delete(text)
    }
  }
  spoken(id: number, source: string, translation?: string, failed?: boolean) {
    if (!this.audio) return
    this.overlay?.note("")
    this.reel.line(id, source, translation, failed)
  }
  mood(mood: Mood) {
    // A paused video is quiet for a reason the viewer knows.
    if (!this.audio || (mood === "quiet" && this.video?.paused)) return
    this.reel.wait(mood === "hearing")
    this.overlay?.note(mood === "hearing" ? "" : mood)
  }
  reconfigure(prefs: Preferences) {
    this.stop()
    return new Captions(prefs, this.options, this.notify)
  }
  stop() {
    this.abort.abort()
    clearInterval(this.update)
    this.reel.clear()
    this.detach()
  }
}
