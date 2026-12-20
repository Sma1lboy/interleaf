import { expect } from "@playwright/test"
import { once } from "node:events"
import { createServer } from "node:http"
import { mkdirSync, appendFileSync, writeFileSync } from "node:fs"
import { setTimeout as wait } from "node:timers/promises"
import { performance } from "node:perf_hooks"
import { openSamples } from "../demo/server"
import { browser, popup, configure } from "../tests/e2e/rig"

const goal = Number(process.argv[2] ?? 10)
const name = (process.argv[3] || "quick").replace(/[^a-z0-9-]/gi, "")
if (!Number.isInteger(goal) || goal <= 0) throw Error("Specify a positive number of speech segments")
const out = ".local/metrics/audio-playback-" + name + ".jsonl"
mkdirSync(".local/metrics", { recursive: true })
writeFileSync(out, "")
function log(row: Record<string, unknown>) {
  const line = JSON.stringify({ at: new Date().toISOString(), ...row })
  appendFileSync(out, line + "\n")
  console.log(line)
}
let seen = 0,
  captured = 0,
  translations = 0,
  peak = 0,
  seconds = 0
const invalid: string[] = []
const sent = new Map<number, number>()
const api = createServer(async (req, res) => {
  res.setHeader("Content-Type", "application/json")
  try {
    if (req.method !== "POST") throw Error("unexpected request")
    if (req.url === "/v1/audio/transcriptions") {
      const input = new Request("http://127.0.0.1/", {
        method: "POST",
        headers: { "Content-Type": req.headers["content-type"]! },
        body: req as unknown as BodyInit,
        duplex: "half",
      } as RequestInit)
      const wav = (await input.formData()).get("file")
      if (!(wav instanceof Blob)) throw Error("missing WAV")
      const b = Buffer.from(await wav.arrayBuffer())
      if (
        b.toString("ascii", 0, 4) !== "RIFF" ||
        b.toString("ascii", 8, 12) !== "WAVE" ||
        b.readUInt32LE(24) !== 16000 ||
        b.readUInt16LE(22) !== 1 ||
        b.readUInt16LE(34) !== 16 ||
        b.readUInt32LE(40) !== b.length - 44
      )
        throw Error("wrong PCM framing")
      let loudest = 0
      for (let offset = 44; offset < b.length; offset += 16)
        loudest = Math.max(loudest, Math.abs(b.readInt16LE(offset)))
      if (loudest < 200) throw Error("unexpected silent audio")
      seconds += (b.length - 44) / 32000
      peak = Math.max(peak, b.length)
      const seq = ++captured
      sent.set(seq, performance.now())
      await wait(90)
      res.end(JSON.stringify({ text: "Test segment number " + seq + "." }))
      return
    }
    if (req.url !== "/v1/chat/completions") throw Error("unknown path")
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c)
    const body = JSON.parse(Buffer.concat(chunks).toString())
    const messages: string[] = JSON.parse(body.messages.at(-1).content)
    const outputs = messages.map((s) => {
      const m = /^Test segment number (\d+)\.$/.exec(s)
      if (!m) throw Error("unexpected message")
      translations++
      return "第 " + m[1] + " 段测试译文。"
    })
    await wait(140)
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(outputs) } }] }))
  } catch (e) {
    invalid.push(String(e))
    res.statusCode = 400
    res.end("{}")
  }
})
api.listen(0, "127.0.0.1")
await once(api, "listening")
const addr = api.address()
if (!addr || typeof addr === "string") throw Error("test server unavailable")
const origin = "http://127.0.0.1:" + addr.port + "/v1"
const site = await openSamples()
const { ctx, worker, page, errors } = await browser({ width: 1000, height: 780 })
const times: number[] = []
const start = Date.now()
try {
  await page.goto(site.origin + "/#video")
  await page.locator("#speech").click()
  await expect(page.locator("video track")).toHaveCount(0)
  const p = await popup(ctx, worker, page)
  await configure(p, origin, { speech: origin })
  await p.getByRole("button", { name: "视频字幕", exact: true }).click()
  await p.getByRole("button", { name: "转写本页音频" }).click()
  await expect(p.getByRole("button", { name: "停止转写" })).toBeVisible()
  await p.close()
  await page.bringToFront()
  const video = page.locator("video")
  const cdp = await ctx.newCDPSession(page)
  log({ version: ctx.browser()?.version(), target: goal, bundle: process.env.EXTENSION_PATH })
  await video.evaluate(async (el: HTMLVideoElement) => {
    el.loop = true
    el.playbackRate = 1
    await el.play()
  })
  for (let seq = 1; seq <= goal; seq++) {
    await expect
      .poll(() => translations, { timeout: 19000, intervals: [175, 210, 250, 375] })
      .toBeGreaterThanOrEqual(seq)
    await expect
      .poll(
        async () => {
          const dom = await cdp.send("DOMSnapshot.captureSnapshot", { computedStyles: ["display"] })
          const content = dom.documents[0].layout.text.map((k) => dom.strings[k]).join(" ")
          return (
            content.includes("Test segment number " + seq + ".") &&
            content.includes("第 " + seq + " 段测试译文。")
          )
        },
        { timeout: 5000, intervals: [30, 60, 110] },
      )
      .toBe(true)
    seen = seq
    times.push(Math.round(performance.now() - sent.get(seq)!))
    sent.delete(seq)
    if (seq === 1 || seq % 25 === 0 || seq === goal) {
      const mem = await cdp.send("Runtime.getHeapUsage")
      const dom = await cdp.send("Memory.getDOMCounters")
      log({
        seen,
        captured,
        translations,
        seconds: Math.round(seconds),
        peak,
        latencyMS: times.at(-1),
        listeners: dom.jsEventListeners,
        jsKiB: Math.round(mem.usedSize / 1024),
        elapsedMS: Date.now() - start,
      })
      expect(invalid).toEqual([])
      expect(errors).toEqual([])
    }
  }
  await video.evaluate((el: HTMLVideoElement) => el.pause())
  const last = await popup(ctx, worker, page)
  const toggle = last.getByRole("switch", { name: "视频字幕" })
  await expect(toggle).toHaveAttribute("aria-checked", "true")
  await toggle.click()
  await expect.poll(() => last.evaluate(() => chrome.offscreen.hasDocument())).toBe(false)
  await expect
    .poll(() =>
      last.evaluate(
        async () => (await chrome.tabCapture.getCapturedTabs()).filter((t) => t.status === "active").length,
      ),
    )
    .toBe(0)
  await expect(page.locator("[data-rove-translate]:not([data-rove-translate=float])")).toHaveCount(0)
  await expect(page.locator("[data-rove-translate=float]")).toHaveCount(1)
  expect(invalid).toEqual([])
  expect(errors).toEqual([])
  times.sort((a, b) => a - b)
  log({
    passed: seen,
    durationMS: Date.now() - start,
    captured,
    translations,
    peakBytes: peak,
    medianMS: times[Math.floor(times.length / 2)],
    p95MS: times[Math.floor(times.length * 0.95)],
    stopped: true,
    errors: 0,
  })
} catch (e) {
  log({
    failed: String(e).slice(0, 370),
    errors: errors.slice(0, 4),
    invalid: invalid.slice(0, 4),
    seen,
    captured,
    translations,
    durationMS: Date.now() - start,
  })
  process.exitCode = 1
} finally {
  await ctx.close()
  site.close()
  api.closeAllConnections()
  api.close()
}
