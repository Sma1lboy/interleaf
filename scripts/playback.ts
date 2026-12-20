import { expect } from "@playwright/test"
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { setTimeout as wait } from "node:timers/promises"
import { parseSubtitle } from "../src/video/timeline"
import { browser, configure, popup, server } from "../tests/e2e/rig"
import { openSamples } from "../demo/server"

const loops = Number(process.argv[2] || 2)
const speed = Number(process.argv[3] || 2)
const tag = (process.argv[4] || "latest").replace(/[^a-z0-9-]/gi, "")
if (!Number.isInteger(loops) || loops < 1 || speed < 0.5 || speed > 3)
  throw Error("Use a positive loop count and a playback rate from 0.5 to 3.")
const cues = parseSubtitle(readFileSync(".local/demo/captions.vtt", "utf8"))
const site = await openSamples()
const provider = await server()
const h = await browser({ width: 1060, height: 760 })
const { page, ctx, worker } = h
const started = Date.now()
const output = ".local/metrics/playback-" + tag + ".jsonl"
let ok = 0
mkdirSync(".local/metrics", { recursive: true })
writeFileSync(output, "")
function log(sample: Record<string, unknown>) {
  const line = JSON.stringify({ date: new Date().toISOString(), ...sample })
  appendFileSync(output, line + "\n")
  console.log(line)
}
try {
  const targets = new Map(cues.map((c, i) => [c.text, "测试行 " + (i + 1)]))
  provider.state.custom = (s) => targets.get(s) ?? "unexpected"
  await page.goto(site.origin + "/#video")
  const video = page.locator("video")
  const panel = await popup(ctx, worker, page)
  await configure(panel, provider.origin + "/v1")
  await panel.getByRole("switch", { name: "视频字幕" }).click()
  await expect(panel.getByRole("switch", { name: "视频字幕" })).toHaveAttribute("aria-checked", "true")
  await panel.close()
  await page.bringToFront()
  const cdp = await ctx.newCDPSession(page)
  const duration = await video.evaluate((v: HTMLVideoElement) => v.duration)
  await video.evaluate(async (v: HTMLVideoElement, s) => {
    v.loop = true
    v.playbackRate = s
    await v.play()
  }, speed)
  const start = Date.now()
  log({ version: ctx.browser()?.version(), duration, loops, speed })
  for (let n = 0; n < loops; n++) {
    for (const cue of cues) {
      const limit = Date.now() + Math.max(18000, 13000 / speed)
      const middle = cue.start + Math.min(0.7, (cue.end - cue.start) * 0.3)
      let time = 0
      for (;;) {
        time = await video.evaluate((v: HTMLVideoElement) => v.currentTime)
        if (time > middle && time < cue.end - 0.12) break
        if (Date.now() > limit) throw Error("No playback at " + middle + "s; position " + time)
        await wait(Math.max(90, Math.min(1200, (Math.max(0.1, middle - time) * 920) / speed)))
      }
      const snapshot = await cdp.send("DOMSnapshot.captureSnapshot", { computedStyles: ["display"] })
      const doc = snapshot.documents[0]
      const { layout } = doc
      const text = layout.text.map((i) => snapshot.strings[i]).join(" ")
      if (!text.includes(cue.text) || !text.includes(targets.get(cue.text)!))
        throw Error("Wrong line at " + time + "s, loop " + (n + 1))
      ok++
    }
    if (n === 0 || (n + 1) % 10 === 0 || n + 1 === loops) {
      await cdp.send("HeapProfiler.collectGarbage")
      const heap = await cdp.send("Runtime.getHeapUsage")
      const dom = await cdp.send("Memory.getDOMCounters")
      log({
        round: n + 1,
        paired: ok,
        seconds: (Date.now() - start) / 1000,
        api: provider.calls.length,
        items: provider.calls.flatMap((c) => c.texts).length,
        jsKB: Math.round(heap.usedSize / 1024),
        nodes: dom.nodes,
        events: dom.jsEventListeners,
      })
    }
  }
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  const last = await popup(ctx, worker, page)
  const toggle = last.getByRole("switch", { name: "视频字幕" })
  await expect(toggle).toHaveAttribute("aria-checked", "true")
  await toggle.click()
  await expect(page.locator("[data-rove-translate]:not([data-rove-translate=float])")).toHaveCount(0)
  await expect(page.locator("[data-rove-translate=float]")).toHaveCount(1)
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.textTracks[0].mode)).toBe("showing")
  expect(provider.calls.flatMap((c) => c.texts).length).toBe(cues.length)
  expect(h.errors).toEqual([])
  log({ ok, restored: true, elapsedMS: Date.now() - started, errors: h.errors.length })
} catch (e) {
  log({ ok, elapsedMS: Date.now() - started, failed: String(e).slice(0, 320), errors: h.errors.slice(0, 5) })
  process.exitCode = 1
} finally {
  await ctx.close()
  provider.close()
  site.close()
}
