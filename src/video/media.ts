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
      (node) => node.offsetHeight > 0 && node.isConnected,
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
    (t) => choices.includes(t.kind) && t.label !== "Rove Translate",
  )
  return (
    valid.find((t) => t.mode === "showing") ||
    valid.find((t) => t.language === locale && t.mode !== "disabled") ||
    valid.find((t) => t.mode === "hidden") ||
    valid.find((t) => t.language === locale) ||
    valid[0]
  )
}
export function trackLines(track: TextTrack) {
  const lines: Line[] = []
  if (track.cues)
    for (let i = 0; i < track.cues.length; i++) {
      const cue = track.cues[i] as VTTCue
      if (typeof cue.text !== "string") continue
      const text = cleanCue(cue.text)
      if (text && cue.endTime > cue.startTime) lines.push({ start: cue.startTime, end: cue.endTime, text })
    }
  return lines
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
      if (!this.hidden.has(el)) this.hidden.set(el, temporarily(el, "opacity", "0"))
    }
  }
  clear() {
    this.apply([])
  }
}
