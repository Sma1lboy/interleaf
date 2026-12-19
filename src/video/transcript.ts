import type { Line } from "../core/model"
import { cleanCue } from "./timeline"

export function playerKey(url: string): string {
  try {
    const value = new URL(url)
    if (!["http:", "https:"].includes(value.protocol)) return ""
    return value.origin + value.pathname
  } catch {
    return ""
  }
}
export function attachedTranscript(key: string) {
  if (!key) return
  // Some embedded players render their timed transcript in the parent, outside the media frame.
  for (const frame of document.querySelectorAll<HTMLIFrameElement>(
    ".able-wrapper iframe[src],[data-video-player] iframe[src]",
  )) {
    if (!frame.clientWidth || !frame.clientHeight || playerKey(frame.src) !== key) continue
    const root = frame.closest(".able-wrapper,[data-video-player]")!
    const lines: Line[] = []
    const cues = root.querySelectorAll<HTMLElement>(
      ".able-transcript-caption[data-start][data-end],[data-cue][data-start][data-end]",
    )
    let total = 0
    for (const cue of cues) {
      if (cue.isContentEditable || cue.closest("[data-private],[data-rove-translate],textarea")) continue
      const start = Number(cue.dataset.start),
        end = Number(cue.dataset.end)
      const text = cleanCue(cue.textContent ?? "")
      if (
        !Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start < 0 ||
        end <= start ||
        !text ||
        text.length > 3000
      )
        continue
      if ((total += text.length) > 1_000_000 || lines.length >= 20000) return
      lines.push({ start, end, text })
    }
    if (lines.length) return lines.sort((a, b) => a.start - b.start)
  }
}
