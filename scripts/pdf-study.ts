import { expect } from "@playwright/test"
import { mkdirSync, readFileSync, writeFileSync, appendFileSync } from "node:fs"
import { PDFDocument, StandardFonts, rgb } from "pdf-lib"
import { setTimeout as wait } from "node:timers/promises"
import { rig, configure } from "../tests/e2e/rig"

const pages = Number(process.argv[2] ?? 60)
const dwell = Number(process.argv[3] ?? 0)
const name = (process.argv[4] || "short").replace(/[^a-z0-9-]/gi, "")
if (!Number.isInteger(pages) || pages < 2 || pages > 5000 || !Number.isFinite(dwell) || dwell < 0)
  throw Error("Use 2–5000 pages and a nonnegative pause.")
const output = ".local/metrics/pdf-study-" + name + ".jsonl"
mkdirSync(".local/metrics", { recursive: true })
writeFileSync(output, "")
const log = (data: Record<string, unknown>) => {
  const s = JSON.stringify({ at: new Date().toISOString(), ...data })
  console.log(s)
  appendFileSync(output, s + "\n")
}
const doc = await PDFDocument.create()
const font = await doc.embedFont(StandardFonts.Helvetica)
const heading = await doc.embedFont(StandardFonts.TimesRomanBold)
const poster = await doc.embedPng(readFileSync(".local/demo/poster.png"))
for (let i = 1; i <= pages; i++) {
  const p = doc.addPage([560, 760])
  const ink = rgb(0.1, 0.1, 0.1)
  p.drawText("Railway log " + i, { x: 50, y: 680, font: heading, size: 26, color: ink })
  p.drawImage(poster, { x: 50, y: 390, width: 460, height: 258.75 })
  for (let n = 0; n < 6; n++) {
    p.drawText("Page " + i + ", note " + (n + 1) + ". We crossed the river just before sunrise.", {
      x: 50,
      y: 331 - n * 39,
      font,
      size: 13,
      color: ink,
    })
  }
  p.drawText("End of section " + i + ".", { x: 50, y: 45, font, size: 11, color: ink })
}
const data = Buffer.from(await doc.save())
const h = await rig()
let completed = 0
const start = Date.now()
try {
  h.host.state.custom = (s) => "译文 " + s
  h.host.state.delay = 30
  await configure(await h.open(), h.host.origin + "/v1")
  const v = await h.ctx.newPage()
  await v.setViewportSize({ width: 1340, height: 910 })
  await v.goto(h.base + "/pdf.html")
  await v.locator(".empty").waitFor()
  await v
    .locator("#file")
    .setInputFiles({ name: "Railway Log.pdf", mimeType: "application/pdf", buffer: data })
  await expect(v.locator('[data-n="1"] .text-block').first()).toBeVisible()
  log({
    browser: h.ctx.browser()?.version(),
    bundle: process.env.EXTENSION_PATH,
    bytes: data.length,
    pages,
    dwellMS: dwell,
  })
  const cdp = await h.ctx.newCDPSession(v)
  let maxBitmaps = 0,
    maxPixels = 0,
    total = 0
  for (let i = 1; i <= pages; i++) {
    const began = Date.now()
    if (i > 1) await v.getByLabel("下一页").click()
    const target = v.locator('[data-n="' + i + '"]')
    await expect(v.locator(".number")).toHaveValue(String(i))
    await expect(target.locator(".right")).toContainText("译文 End of section " + i + ".")
    await expect(target).toHaveAttribute("data-translated", "8")
    await expect(target.locator(".left")).toContainText("Railway log " + i)
    expect(await target.locator(".text-block").count()).toBe(8)
    const elapsed = Date.now() - began
    total += elapsed
    if (i % 11 === 7) {
      await v.getByLabel("放大").click()
      await expect(v.locator(".zoom")).toContainText("115%")
      await v.locator(".zoom").click()
      await expect(v.locator(".zoom")).toContainText("100%")
    }
    if (i % 17 === 0) {
      await target.locator(".text-block").filter({ hasText: "End of section" }).click()
      await expect(v.locator("dialog[open]")).toContainText("End of section " + i + ".")
      await v.keyboard.press("Escape")
    }
    await wait(dwell)
    const occupancy = await v.evaluate(() => {
      const list = Array.from(document.querySelectorAll("canvas.sheet-image"))
      return {
        bitmaps: list.length,
        pixels: list.reduce(
          (n, c) => n + (c as HTMLCanvasElement).width * (c as HTMLCanvasElement).height,
          0,
        ),
      }
    })
    maxBitmaps = Math.max(maxBitmaps, occupancy.bitmaps)
    maxPixels = Math.max(maxPixels, occupancy.pixels)
    expect(occupancy.bitmaps).toBeLessThanOrEqual(10)
    expect(h.errors).toEqual([])
    completed = i
    if (i % 10 === 0 || i === 1 || i === pages) {
      await cdp.send("HeapProfiler.collectGarbage")
      const { usedSize, backingStorageSize } = await cdp.send("Runtime.getHeapUsage")
      const dom = await cdp.send("Memory.getDOMCounters")
      log({
        page: i,
        readyMS: elapsed,
        jsKB: Math.round(usedSize / 1024),
        bufferKB: Math.round((backingStorageSize ?? 0) / 1024),
        nodes: dom.nodes,
        listeners: dom.jsEventListeners,
        ...occupancy,
      })
    }
  }
  await v.keyboard.press("Home")
  await expect(v.locator(".number")).toHaveValue("1")
  await expect(v.locator('[data-n="1"] .right')).toContainText("End of section 1.")
  log({
    passed: completed,
    durationMS: Date.now() - start,
    avgReadyMS: Math.round(total / pages),
    maxBitmaps,
    maxPixels,
    requests: h.host.calls.length,
    errors: h.errors.length,
  })
} catch (error) {
  log({
    failed: String(error).slice(0, 400),
    completed,
    durationMS: Date.now() - start,
    errors: h.errors.slice(0, 3),
  })
  process.exitCode = 1
} finally {
  await h.close(false)
}
