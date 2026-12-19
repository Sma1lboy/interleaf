import { writeFileSync, mkdirSync } from "node:fs"
import { expect } from "@playwright/test"
import { openSamples } from "../demo/server"
import { browser, configure, popup, shot } from "../tests/e2e/rig"
import { localService } from "../src/core/model"
const site = await openSamples()
const { ctx, worker, page, errors } = await browser({ width: 1360, height: 912 })
const output = ".local/demo-shots"
mkdirSync(output, { recursive: true })
const record: { time: number; source: string; target: string; position: number }[] = []
const tag = (process.argv[2] || "latest").replace(/[^-a-z0-9]/gi, "")
const history: Record<string, unknown> = {
  version: ctx.browser()?.version(),
  date: new Date().toISOString(),
  pairs: record,
}
try {
  await page.goto(site.origin + "/#video")
  await page.locator("#speech").click()
  await expect(page.locator("video track")).toHaveCount(0)
  const open = () => popup(ctx, worker, page)
  let p = await open()
  await configure(p, localService.url, { model: localService.model })
  await p.getByRole("button", { name: "视频字幕", exact: true }).click()
  await p.getByRole("button", { name: "设置语音转写", exact: true }).click()
  await p.getByRole("button", { name: "填入本机地址" }).click()
  await p.getByRole("button", { name: "保存" }).click()
  await p.getByRole("button", { name: "转写本页音频" }).click()
  await expect(p.getByRole("button", { name: "停止转写" })).toBeVisible()
  await shot(p, "audio-popup", output)
  await p.close()
  const video = page.locator("video")
  const session = await ctx.newCDPSession(page)
  const now = Date.now()
  await video.evaluate((el: HTMLVideoElement) => el.play())
  let last = "",
    paired = false
  while (Date.now() - now < 34500) {
    const data = await session.send("DOMSnapshot.captureSnapshot", { computedStyles: ["display"] })
    const doc = data.documents[0]
    const { nodes, layout } = doc
    let source = "",
      target = ""
    for (let i = 0; i < layout.text.length; i++) {
      const text = data.strings[layout.text[i]]
      if (!text) continue
      const parent = nodes.parentIndex?.[layout.nodeIndex[i]] ?? -1
      const attributes = nodes.attributes?.[parent]?.map((n) => data.strings[n])
      if (!attributes?.includes("class")) continue
      if (attributes.includes("source")) source += text
      if (attributes.includes("target")) target += text
    }
    const time = Date.now() - now
    const position = await video.evaluate((el: HTMLVideoElement) => el.currentTime)
    if (source && source + "|" + target !== last) {
      last = source + "|" + target
      record.push({ time, source, target, position })
      if (!paired && target) {
        await shot(page, "speech", output)
        paired = true
      }
    }
    if (time > 27700 && record.some((c) => c.position > 23 && c.target)) break
    await new Promise((r) => setTimeout(r, 125))
  }
  p = await open()
  await expect(p.getByRole("switch", { name: "视频字幕" })).toHaveAttribute("aria-checked", "true")
  await p.getByRole("switch", { name: "视频字幕" }).click()
  await expect.poll(() => worker.evaluate(() => chrome.offscreen.hasDocument())).toBe(false)
  history.stopped = true
  history.errors = errors
  const pairs = record.filter((c) => c.target)
  expect(pairs.length).toBeGreaterThanOrEqual(4)
  expect(pairs.some((c) => /河|火车|列车/.test(c.target))).toBe(true)
  expect(errors).toEqual([])
} finally {
  await ctx.close()
  site.close()
  writeFileSync(".local/metrics/live-speech-" + tag + ".json", JSON.stringify(history, null, 2) + "\n")
  console.log(JSON.stringify(history))
}
