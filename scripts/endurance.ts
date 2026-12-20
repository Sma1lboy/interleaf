import { expect, type Page } from "@playwright/test"
import { mkdirSync, writeFileSync, appendFileSync } from "node:fs"
import { setTimeout as wait } from "node:timers/promises"
import { rig, configure } from "../tests/e2e/rig"
import { html, createPDF, words } from "../tests/e2e/sample"
const runs = Number(process.argv[2] || 4)
const idle = Number(process.argv[3] || 38) * 1000
const name = (process.argv[4] || "test").replace(/[^-a-z0-9]/gi, "")
if (!Number.isInteger(runs) || runs < 1 || !Number.isFinite(idle) || idle < 0)
  throw Error("expected a cycle count and idle seconds")
const dir = ".local/metrics"
mkdirSync(dir, { recursive: true })
const file = dir + "/endurance-" + name + ".jsonl"
writeFileSync(file, "")
const log = (row: Record<string, unknown>) => {
  const line = JSON.stringify({ at: new Date().toISOString(), ...row })
  appendFileSync(file, line + "\n")
  console.log(line)
}
const h = await rig()
const main = h.page
const turn = Date.now()
h.host.pages.set(
  "/combined",
  html(`<main style="padding:12px 26px">
  <video style="width:480px" controls preload="auto" src="/movie.webm"><track label="English" kind="subtitles" srclang="en" src="/captions.vtt" default></video>
  <textarea aria-label="Message"></textarea>
  <article><h1>The morning train</h1><p id="live">Along the river</p>
  ${Array.from({ length: 620 }, (_, i) => "<p id='row-" + i + "'>Paragraph " + i + ". All the windows were open.</p>").join("")}</article>
 </main>`),
)
const output = '[data-rove-translate="line"]'
async function sample(page: Page) {
  const session = await h.ctx.newCDPSession(page)
  try {
    await session.send("HeapProfiler.collectGarbage")
    const data = await session.send("Runtime.getHeapUsage")
    const dom = await session.send("Memory.getDOMCounters")
    return { kb: Math.round(data.usedSize / 1024), nodes: dom.nodes, events: dom.jsEventListeners }
  } finally {
    await session.detach()
  }
}
const sizes: number[] = []
try {
  await h.goto("/combined")
  await configure(await h.open(), h.host.origin + "/v1", {
    speech: h.host.origin + "/v1/audio/transcriptions",
  })
  const pdf = await createPDF(150)
  const document = await h.ctx.newPage()
  await document.goto(h.base + "/pdf.html")
  await document.locator(".empty").waitFor()
  await document
    .locator("#file")
    .setInputFiles({ name: "test.pdf", mimeType: "application/pdf", buffer: pdf })
  await expect(document.locator('[data-n="1"] .text-block').first()).toBeAttached()
  await main.bringToFront()
  log({ runs, idle, browser: h.ctx.browser()?.version(), fresh: await sample(main) })
  for (let i = 0; i < runs; i++) {
    const now = Date.now()
    if (i % 7 === 6) await h.goto("/combined")
    await main.evaluate(() => scrollTo(0, 0))
    const p = await h.open()
    await expect(p.locator(".translate-action")).toContainText("翻译网页")
    await p.locator(".translate-action").click()
    await expect(main.locator("h1 " + output)).toHaveText("清晨的列车")
    await p.getByRole("switch", { name: "视频字幕", exact: true }).click()
    await expect(p.getByRole("switch", { name: "视频字幕", exact: true })).toHaveAttribute(
      "aria-checked",
      "true",
    )
    await p.close()
    const live = "Live paragraph #" + i
    await main.locator("#live").evaluate((n, text) => {
      n.firstChild!.textContent = text
    }, live)
    await expect(main.locator("#live " + output)).toContainText(live)
    const input = main.locator("textarea")
    await input.fill("明天见。")
    for (let n = 0; n < 3; n++) await input.press("Space")
    await expect(input).toHaveValue("See you tomorrow.")
    await main.locator("video").evaluate((v) => (v as HTMLVideoElement).play())
    await main.locator("video").evaluate(async (v) => {
      const video = v as HTMLVideoElement
      if (!video.ended) await new Promise((r) => video.addEventListener("ended", r, { once: true }))
    })
    const index = (i * 71 + 124) % 610
    const row = main.locator("#row-" + index)
    await row.scrollIntoViewIfNeeded()
    await expect(row.locator(output)).toHaveCount(1)
    const page = ((i * 17) % 149) + 1
    await document.bringToFront()
    await document.locator(".number").fill(String(page))
    await document.locator(".number").press("Enter")
    await expect(document.locator('[data-n="' + page + '"] .right')).toContainText(
      words["We watched the hills turn gold."],
    )
    await main.bringToFront()
    // Leave the popup closed long enough for normal service-worker idle suspension.
    const startIdle = Date.now()
    const idleRequestCount = h.host.calls.length
    await wait(idle)
    const extra = h.host.calls.length - idleRequestCount
    await row.evaluate((n, i) => {
      n.firstChild!.textContent = "Resumed with content " + i
    }, i)
    await expect(row.locator(output)).toContainText("Resumed with content " + i)
    const resume = await h.open()
    await expect(resume.locator(".translate-action")).toContainText("恢复原文")
    await resume.getByRole("switch", { name: "视频字幕" }).click()
    await expect(resume.getByRole("switch", { name: "视频字幕" })).toHaveAttribute("aria-checked", "false")
    await resume.locator(".translate-action").click()
    await expect(main.locator(output)).toHaveCount(0)
    await resume.close()
    await expect(main.locator("[data-rove-translate]:not([data-rove-translate=float])")).toHaveCount(0)
    await expect(main.locator("[data-rove-translate=float]")).toHaveCount(1)
    await expect(main.locator("#row-" + index)).toHaveText("Resumed with content " + i)
    const mem = await sample(main)
    sizes.push(mem.kb)
    const imageCount = await document.locator(".sheet-image").count()
    expect(imageCount).toBeLessThanOrEqual(10)
    log({
      round: i + 1,
      elapsed: Date.now() - now,
      idleElapsed: Date.now() - startIdle,
      extra,
      mem,
      bitmaps: imageCount,
      api: h.host.calls.length,
      errors: h.errors.length,
    })
    if (h.errors.length) throw Error(h.errors.join(","))
    h.host.calls.length = 0
  }
  log({
    passed: runs,
    durationMS: Date.now() - turn,
    minKB: Math.min(...sizes),
    maxKB: Math.max(...sizes),
    errors: h.errors.length,
  })
} catch (err) {
  log({
    failedAfter: sizes.length,
    durationMS: Date.now() - turn,
    reason: String(err).slice(0, 450),
    errors: h.errors.slice(0, 4),
  })
  process.exitCode = 1
} finally {
  await h.close(false)
}
