import { temporarily } from "../content/inline"
import { cleanCue } from "./timeline"
import type { Line } from "../core/model"

const captionSelectors = [
  ".ytp-caption-window-container .ytp-caption-segment",
  ".caption-window .ytp-caption-segment",
  ".bpx-player-subtitle-panel-text",
  ".bpx-player-subtitle-panel-text-group",
  ".bilibili-player-video-subtitle-panel-text",
  ".bpx-player-subtitle-wrap .subtitle-item",
  ".player-timedtext-text-container",
  ".vjs-text-track-display .vjs-text-track-cue",
  ".plyr__caption",
  ".able-captions",
  ".mejs__captions-text",
  ".mejs-captions-text",
  ".dmp_Subtitle",
  ".vjs-text-track-cue",
  ".xgplayer-subtitle",
  ".caption-visual-line .caption-visual-text",
  ".jw-text-track-cue",
  ".shaka-text-wrapper",
  ".vp-captions .captions-text",
  ".dplayer-subtitle",
  ".art-subtitle .art-subtitle-line",
  ".vjs-text-track-cue-en",
  "[data-a-target=player-overlay-caption]",
  "[data-purpose=captions-cue-text]",
  ".vjs-text-track-display [data-vtt]",
  ".svelte-caption-container .caption-line",
  ".xgplayer-subtitles .xgplayer-subtitles-item",
]
const players = [
  ".html5-video-player",
  ".bpx-player-container",
  ".bilibili-player",
  ".video-js",
  ".player-view",
  ".watch-video--player-view",
  ".plyr",
  ".able-wrapper",
  ".mejs__container",
  ".jwplayer",
  ".shaka-video-container",
  ".vp-player",
  ".dplayer",
  ".art-video-player",
  ".xgplayer",
  "[data-a-target=video-player]",
]
export function videoScore(video: HTMLVideoElement) {
  const rect = video.getBoundingClientRect()
  if (
    rect.width < 48 ||
    rect.height < 28 ||
    !video.checkVisibility({ visibilityProperty: true, opacityProperty: true })
  )
    return 0
  const visible =
    Math.max(0, Math.min(innerHeight, rect.bottom) - Math.max(rect.top, 0)) *
    Math.max(0, Math.min(innerWidth, rect.right) - Math.max(rect.left, 0))
  return (
    Math.min(visible / 100, 100000) +
    (!video.paused && !video.ended ? 200000 : 0) +
    (video.muted ? 0 : 1500) +
    (document.fullscreenElement?.contains(video) ? 500000 : 0) +
    1
  )
}
export function primaryVideo(deep = true): HTMLVideoElement | undefined {
  let best: HTMLVideoElement | undefined,
    score = 0
  const find = (root: Document | ShadowRoot) => {
    for (const v of root.querySelectorAll("video")) {
      const n = videoScore(v)
      if (n > score) {
        score = n
        best = v
      }
    }
    if (!best && deep) {
      for (const el of root.querySelectorAll("*")) if (el.shadowRoot) find(el.shadowRoot)
    }
  }
  find(document)
  return best
}
export function playerScope(video: HTMLVideoElement): ParentNode {
  return (
    video.closest(players.join(",")) ??
    video.parentElement?.parentElement ??
    video.parentElement ??
    (video.getRootNode() as ParentNode)
  )
}
export function liveCaptions(scope: ParentNode) {
  for (const selector of captionSelectors) {
    const nodes = Array.from(scope.querySelectorAll<HTMLElement>(selector)).filter(
      // YouTube announces the caption language in a caption window of its own, marked by a gear icon.
      (node) =>
        node.offsetHeight > 0 && node.isConnected && !node.closest(".caption-window")?.querySelector("svg"),
    )
    if (!nodes.length) continue
    const text = nodes
      .map((n) => n.innerText)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim()
    if (text && text.length < 4000) return { nodes, text }
  }
  return { nodes: [], text: "" }
}
const choices = "subtitles captions".split(" ")
export function preferredTrack(video: HTMLVideoElement, locale: string) {
  const valid = Array.from(video.textTracks).filter(
    (t) => choices.includes(t.kind) && t.label !== "Interleaf",
  )
  const requested =
    valid.find((t) => t.language === locale) ||
    valid.find((t) => t.language && t.language.split("-")[0] === locale.split("-")[0])
  return (
    valid.find((t) => t.mode === "showing") || requested || valid.find((t) => t.mode === "hidden") || valid[0]
  )
}
export function* trackLines(track?: TextTrack): Generator<Line> {
  for (const cue of (track?.cues ?? []) as Iterable<VTTCue>) {
    const text = typeof cue.text === "string" && cue.text.length <= 12000 ? cleanCue(cue.text) : ""
    if (text) yield { start: cue.startTime, end: cue.endTime, text }
  }
}
// Keep native live tracks in the player. Copy only the active lines and the next few cues.
export function trackWindow(track: TextTrack, time: number) {
  const current: Line[] = [],
    next: Line[] = []
  const cues = track.cues
  if (!cues?.length) return { current, next }
  let lo = 0,
    hi = cues.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (cues[mid].startTime <= time) lo = mid + 1
    else hi = mid
  }
  function include(item: TextTrackCue, group: Line[]) {
    const cue = item as VTTCue
    if (typeof cue.text !== "string" || cue.endTime <= cue.startTime || cue.text.length > 12000) return
    const text = cleanCue(cue.text)
    if (text) group.push({ start: cue.startTime, end: cue.endTime, text })
  }
  const active = track.activeCues
  if (active)
    for (let i = 0; i < Math.min(active.length, 16); i++) {
      const cue = active[i]
      if (cue.startTime <= time && time < cue.endTime) include(cue, current)
    }
  // activeCues can lag by one event during a seek or when a live manifest rotates its window.
  if (!current.length)
    for (let i = Math.max(0, lo - 16); i < lo; i++) {
      if (cues[i].endTime > time) include(cues[i], current)
    }
  for (let i = lo; i < Math.min(cues.length, lo + 24) && next.length < 6; i++) {
    if (cues[i].startTime > time + 18) break
    include(cues[i], next)
  }
  return { current, next }
}
export class Mask {
  private hidden = new Map<HTMLElement, () => void>()
  apply(list: HTMLElement[]) {
    for (const [el, restore] of this.hidden) {
      if (list.includes(el)) continue
      restore()
      this.hidden.delete(el)
    }
    for (const el of list) {
      // YouTube rewrites the style of a row when it scrolls up, which would bring the row back.
      if (!this.hidden.has(el) || el.style.opacity !== "0")
        this.hidden.set(el, temporarily(el, "opacity", "0"))
    }
  }
  clear() {
    this.apply([])
  }
}
