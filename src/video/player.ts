import { translateText } from "../core/bridge"
import { codeOf, fail } from "../core/errors"
import { isTarget, readable } from "../core/language"
import type { Line, Preferences, Status } from "../core/model"
import { liveCaptions, Mask, playerScope, preferredTrack, primaryVideo, trackLines } from "./media"
import { SubtitleOverlay } from "./overlay"
import { Timeline } from "./timeline"

export class Captions {
  private abort = new AbortController()
  private mediaAbort?: AbortController
  private video?: HTMLVideoElement
  private track?: TextTrack
  private savedMode?: TextTrackMode
  private timeline?: Timeline
  private trackCount = -1
  private overlay?: SubtitleOverlay
  private cache = new Map<string, string>()
  private inFlight = new Set<string>()
  private failures = new Map<string, number>()
  private current = ""
  private active: string[] = []
  private hide: Mask = new Mask()
  private dom?: MutationObserver
  private domRoot?: ParentNode
  private delay?: ReturnType<typeof setTimeout>
  private prefetch?: ReturnType<typeof setTimeout>
  private audioTimer?: ReturnType<typeof setTimeout>
  private update: ReturnType<typeof setInterval>
  private lastSrc = ""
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
      this.attach(v)
      return
    }
    if (v && !this.audio && !this.options.lines) this.checkTrack()
    if (!this.track && !this.options.lines && !this.audio) this.readDOM()
  }
  private detach() {
    this.mediaAbort?.abort()
    this.dom?.disconnect()
    this.dom = undefined
    this.domRoot = undefined
    clearTimeout(this.delay)
    clearTimeout(this.prefetch)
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
      return
    }
    if (!video) return
    if (this.options.lines) {
      this.timeline = new Timeline(this.options.lines)
      this.source = "file"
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
    this.trackCount = -1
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
      this.timeline = undefined
      this.clear()
      if (track) this.useTrack(track)
      else this.releaseTrack()
    }
    if (track && (track.cues?.length ?? 0) !== this.trackCount) this.cueChanged()
    if (!track?.cues?.length) this.watchDOM()
  }
  private cueChanged = () => {
    if (!this.track || this.options.lines) return
    const size = this.track.cues?.length ?? 0
    if (size === this.trackCount && size > 12) {
      this.tick()
      return
    }
    this.trackCount = size
    if (!size) {
      this.timeline = undefined
      this.watchDOM()
      return
    }
    this.dom?.disconnect()
    this.dom = undefined
    this.hide.clear()
    this.timeline = new Timeline(trackLines(this.track))
    this.source = "track"
    this.tick()
  }
  private watchDOM() {
    if (!this.video || this.dom || this.options.lines || this.audio) return
    const scope = (this.domRoot = playerScope(this.video))
    this.dom = new MutationObserver((records) => {
      if (
        this.delay ||
        records.every((r) => r.target instanceof Element && r.target.closest("[data-rove-translate]"))
      )
        return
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
  private readDOM() {
    if (!this.dom || !this.domRoot || this.timeline || this.audio) return
    const { nodes, text } = liveCaptions(this.domRoot)
    this.hide.apply(nodes)
    if (text) this.source = "dom"
    else if (this.source !== "dom") this.source = "none"
    this.draw(text ? [text] : [])
  }
  private tick = () => {
    if (!this.timeline || !this.video || this.audio) return
    const { current, next } = this.timeline.window(this.video.currentTime)
    this.draw([...new Set(current.map((l) => l.text))])
    if (
      this.prefetch === undefined &&
      next.some((row) => !this.cache.has(row.text) && !this.inFlight.has(row.text))
    ) {
      this.prefetch = setTimeout(() => {
        this.prefetch = undefined
        if (!this.timeline || !this.video || this.abort.signal.aborted) return
        for (const row of this.timeline.window(this.video.currentTime).next) void this.translate(row.text)
      }, 95)
    }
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
    const target = this.active.map((text) => this.cache.get(text) ?? "")
    this.overlay?.show(this.current, target.every(Boolean) ? target.join("\n") : "")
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
    try {
      const value =
        !readable(text) || isTarget(text, this.prefs)
          ? text
          : await translateText(text, this.prefs, "caption", this.abort.signal)
      if (this.abort.signal.aborted) return
      this.cache.set(text, value)
      this.failures.delete(text)
      this.error = undefined
      if (this.cache.size > 900) this.cache.delete(this.cache.keys().next().value!)
      if (this.active.includes(text)) this.paint()
    } catch (e) {
      if (this.abort.signal.aborted) return
      this.failures.set(text, Date.now() + 15000)
      if (!this.error) this.notify(codeOf(e))
      this.error = codeOf(e)
    } finally {
      this.inFlight.delete(text)
    }
  }
  spoken(source: string, translation: string) {
    if (!this.audio) return
    clearTimeout(this.audioTimer)
    this.overlay?.show(source, translation)
    this.audioTimer = setTimeout(
      () => this.overlay?.show("", ""),
      Math.min(9000, Math.max(4000, source.length * 95)),
    )
  }
  reconfigure(prefs: Preferences) {
    this.stop()
    return new Captions(prefs, this.options, this.notify)
  }
  stop() {
    this.abort.abort()
    clearInterval(this.update)
    clearTimeout(this.audioTimer)
    this.detach()
  }
}
