import { expect, type Page } from "@playwright/test"
import { mkdirSync, writeFileSync } from "node:fs"
import { openSamples } from "../demo/server"
import { rig } from "../tests/e2e/rig"
import { words } from "../tests/e2e/sample"
import { scannedPDF } from "../tests/e2e/raster"
import { floatControls } from "../tests/e2e/float-controls"
import { freeSources, type FreeSource } from "../src/core/free"

// Only photograph the project's own examples. No saved browser profile, network service or private files.
const out = ".local/review-shots"
mkdirSync(out, { recursive: true })
const pictures: Record<string, { file: string; width: number; height: number }> = {}
const translations: Record<string, string> = {
  ...words,
  "The village on the hill": "山上的村庄",
  "A new beginning": "新的开始",
  "The morning train crosses the river at sunrise.": "清晨的列车在日出时分驶过河流。",
  "A thin line of mist still hangs above the water.": "河面上还浮着一层薄雾。",
  "All the windows are open.": "所有的车窗都敞开着。",
  "From here, the old road looks like a silver thread.": "从这里看，老路像一缕银线。",
  "In a moment, the mountains will be behind us.": "再过一会儿，群山就会被抛在身后。",
  "We left the station just before sunrise. A thin line of mist still hung above the river.":
    "日出前不久，我们离开了车站。河面上还笼着一层薄雾。",
  "At the first bend, a heron lifted from the reeds. We watched its shadow slip across the water until the train pulled ahead.":
    "列车驶过第一个弯道时，一只苍鹭从芦苇丛中飞起。我们看着它的影子掠过水面，直到列车驶向前方。",
  "All the windows were open. From our carriage, the old road looked like a silver thread running between the hills.":
    "车窗全都敞开着。从车厢里望出去，那条老路像一根银线，穿行在山丘之间。",
  "By the time we reached the next station, the mountains were behind us. Someone down the aisle had started making coffee.":
    "到下一站时，群山早已被我们抛在身后。过道那头有人开始煮咖啡。",
  "我明天一早坐火车去河边。我们在站台上见。":
    "I’m taking the train to the riverside first thing tomorrow morning. See you on the platform.",
  "A narrow trail led from the station to the village.": "一条小路从车站通向村庄。",
  "The smell of fresh bread drifted from a little shop by the road.": "路边的小店飘来刚出炉的面包香。",
  "On the porch, a man in a blue coat was reading yesterday’s paper.":
    "廊下，一位穿蓝外套的男人正在读昨天的报纸。",
  "He looked up, turned the page and waved.": "他抬头翻了页，朝我们挥了挥手。",
  "FIELD NOTES / 01": "实地笔记 / 01",
  "FIELD NOTES / 02": "实地笔记 / 02",
}
const get = (p: Page, name: string) => p.getByRole("button", { name, exact: true })
const desktop = { width: 1360, height: 875 },
  narrow = { width: 390, height: 844 }
async function capture(light: boolean) {
  const site = await openSamples()
  const h = await rig()
  const t = h.page
  const snap = async (p: Page, key: string) => {
    const name = key + (light ? "-light" : "")
    await p.evaluate(async () => {
      await Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, 800))])
      for (const animation of document.getAnimations())
        if (animation.playbackRate && animation.effect?.getTiming().iterations !== Infinity)
          animation.finish()
    })
    const popup = p.url().endsWith("/popup.html")
    let bytes: Buffer
    const file = name + (popup ? ".png" : ".webp")
    let [width, height] = await p.evaluate(() => [innerWidth, innerHeight])
    if (popup) {
      await p.mouse.move(1, 1)
      await p.evaluate(() => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      })
      bytes = await p.locator("body").screenshot({ animations: "disabled" })
      width = bytes.readUInt32BE(16)
      height = bytes.readUInt32BE(20)
    } else {
      const session = await h.ctx.newCDPSession(p)
      const { data } = await session.send("Page.captureScreenshot", {
        format: "webp",
        quality: 95,
        captureBeyondViewport: false,
      })
      await session.detach()
      bytes = Buffer.from(data, "base64")
    }
    pictures[name] = { width, height, file }
    writeFileSync(out + "/" + file, bytes)
    console.log(name, width, height, bytes.length)
  }
  try {
    // The provider receives short sample strings in the normal extension formats. Decode known samples locally.
    await h.worker.evaluate(
      ({ dict, origin }) => {
        const localFetch = fetch.bind(globalThis)
        globalThis.fetch = async (input, init) => {
          const url = new URL(input instanceof Request ? input.url : String(input))
          if (url.origin === origin) return localFetch(input, init)
          if (url.hostname !== "translate.googleapis.com") throw new Error("Unexpected destination")
          const q = new URLSearchParams(String(init?.body)).get("q")!
          const trans = q
            .split("\n")
            .map((text) => dict[text.replace(/\s+/g, " ").trim()] ?? text)
            .join("\n")
          return Response.json({ sentences: [{ trans }] })
        }
      },
      { dict: translations, origin: h.host.origin },
    )
    await t.setViewportSize(desktop)
    await t.goto(site.origin + "/")
    await t.locator("[data-rove-translate=float]").waitFor({ state: "attached" })
    const f = await floatControls(t)
    let p = await h.open()
    if (light) {
      await p.locator("summary").last().click()
      await p.getByLabel("外观", { exact: true }).selectOption("light")
      await get(p, "返回接口设置").click()
    }
    await snap(p, "setup")
    for (const protocol of ["list", "deeplx"]) {
      await p.getByLabel("接口协议").selectOption(protocol)
      await p.getByLabel("API Endpoint", { exact: true }).fill("https://api.example.com/translate")
      await snap(p, protocol)
    }
    await get(p, "免费接口").click()
    for (const key of Object.keys(freeSources) as FreeSource[]) {
      await p.getByRole("radio", { name: freeSources[key].name, exact: true }).check()
      await snap(p, "free-" + key)
    }
    await p.getByRole("radio", { name: "Google" }).check()
    await p.locator("summary").first().click()
    await expect(p.getByLabel("转写地址")).toBeVisible()
    await snap(p, "transcribe")
    await get(p, "返回接口设置").click()
    await p.locator("summary").last().click()
    await expect(p.getByLabel("外观", { exact: true })).toBeVisible()
    await snap(p, "preferences")
    await get(p, "保存").click()
    await expect(p.locator(".status")).toContainText("Google")
    await snap(p, "main")
    await get(p, "文本翻译").click()
    await p.locator("textarea").fill("At the first bend, a heron lifted from the reeds.")
    await get(p, "翻译").click()
    await expect(p.locator(".translation")).toContainText("苍鹭")
    await snap(p, "text")
    await p.close()
    await t.bringToFront()
    await t.mouse.move(20, 106)
    await expect.poll(f.names).toContain("翻译网页")
    await t.waitForTimeout(380)
    await snap(t, "sample")
    await f.hover()
    await t.waitForTimeout(240)
    await snap(t, "float-open")
    await f.click()
    await expect(t.locator("article h1 [data-rove-translate=line]")).toHaveText("清晨的列车")
    await expect(t.locator("article p [data-rove-translate=line]").first()).toContainText("日出")
    await expect.poll(f.names).toContain("恢复原文")
    await f.hover()
    await t.waitForTimeout(260)
    await snap(t, "float-active")
    await t.mouse.move(20, 106)
    await t.waitForTimeout(380)
    await snap(t, "sample-translated")
    p = await h.open()
    await expect(p.locator(".status")).toContainText("6 段")
    await snap(p, "page-active")
    if (!light) {
      await get(p, "仅译文").click()
      await expect(t.locator("article h1")).toHaveText("清晨的列车")
      await snap(t, "translated")
      await get(p, "双语").click()
      await t.setViewportSize(narrow)
      await t.waitForTimeout(250)
      await snap(t, "read-narrow")
      await t.setViewportSize(desktop)
    }
    await p.locator(".translate-action").click()
    await expect(t.locator("[data-rove-translate=line]")).toHaveCount(0)
    if (!light) {
      await t.locator("article h1").evaluate((el) => {
        const r = document.createRange()
        r.selectNodeContents(el)
        getSelection()!.removeAllRanges()
        getSelection()!.addRange(r)
      })
      await p.evaluate(async () => {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
        await chrome.runtime.sendMessage({
          kind: "action",
          tabId: tab.id,
          action: { op: "selection", value: "The morning train" },
        })
      })
      await expect.poll(f.visible).toContain("清晨的列车")
      await t.waitForTimeout(280)
      await snap(t, "selection")
      await t.keyboard.press("Escape")
      await t.evaluate(() => getSelection()?.removeAllRanges())
    }
    if (!p.isClosed()) await p.close()
    await t.bringToFront()
    await f.click("在本站隐藏")
    await expect(t.locator("[data-rove-translate=float]")).toHaveCount(0)
    if (!light) await snap(t, "sample-hidden")
    p = await h.open()
    await expect(get(p, "在本站显示悬浮按钮")).toBeVisible()
    await snap(p, "restore")
    await get(p, "设置").click()
    await p.locator("summary").last().click()
    await expect(get(p, "全部恢复")).toBeVisible()
    await snap(p, "hidden-sites")
    await get(p, "全部恢复").click()
    await expect(t.locator("[data-rove-translate=float]")).toHaveCount(1)
    await p.close()
    await t.bringToFront()
    await t.mouse.move(10, 110)
    if (!light) {
      await t.locator("[data-tab=input]").click()
      const field = t.locator("#message")
      await expect(field).toBeFocused()
      await t.mouse.move(2, 90)
      await snap(t, "input-start")
      for (let k = 0; k < 3; k++) await field.press("Space")
      await expect(field).toHaveValue(/riverside/)
      await t.waitForTimeout(260)
      await snap(t, "input")
      await t.setViewportSize(narrow)
      await snap(t, "input-narrow")
      await t.setViewportSize(desktop)
      await t.locator("[data-tab=pdf]").click()
      await t.mouse.move(2, 90)
      await t.locator(".pdf-offer").waitFor()
      await expect(t.locator('[data-rove-translate="ui"]')).toHaveCount(0)
      await snap(t, "document")
    }
    await t.locator("[data-tab=video]").click()
    const video = t.locator("video")
    await video.evaluate((v: HTMLVideoElement) => {
      v.currentTime = 0.8
    })
    await t.mouse.move(10, 110)
    p = await h.open()
    await get(p, "视频字幕").click()
    await expect(get(p, "导入字幕")).toBeEnabled()
    await snap(p, "video-open")
    await p.locator("input[type=file]").setInputFiles(".local/demo/captions.vtt")
    await expect(p.locator(".tools")).toContainText("captions.vtt")
    await snap(p, "import")
    const toggle = p.getByRole("switch", { name: "视频字幕" })
    await toggle.click()
    await get(p, "视频字幕").click()
    await toggle.click()
    await expect(p.locator(".tools")).toContainText("CC")
    await snap(p, "cc-active")
    if (!light) {
      await expect.poll(f.visible).toContain("日出时分")
      for (const [name, size] of [
        ["film", desktop],
        ["video-narrow", narrow],
      ] as const) {
        await t.setViewportSize(size)
        await video.evaluate(async (v: HTMLVideoElement) => {
          v.currentTime = 0.45
          await v.play()
        })
        await t.waitForTimeout(2820)
        await expect.poll(f.visible).toContain("日出时分")
        await snap(t, name)
        await video.evaluate((v: HTMLVideoElement) => v.pause())
      }
      await t.setViewportSize(desktop)
    }
    await toggle.click()
    await get(p, "设置").click()
    await p.locator("summary").first().click()
    await p.getByLabel("转写地址", { exact: true }).fill(h.host.origin + "/v1")
    await get(p, "保存").click()
    await p.locator(".tools").waitFor()
    await p.close()
    await t.bringToFront()
    await t.locator("#speech").click()
    await t.mouse.move(5, 120)
    p = await h.open()
    await get(p, "视频字幕").click()
    await get(p, "转写本页音频").click()
    await expect(get(p, "停止转写")).toBeVisible()
    await snap(p, "audio-popup")
    if (!light) {
      await video.evaluate(async (v: HTMLVideoElement) => {
        v.currentTime = 0
        await v.play()
      })
      await expect.poll(f.visible, { timeout: 14000 }).toContain("日出时分")
      await snap(t, "speech")
      await video.evaluate((v: HTMLVideoElement) => v.pause())
    }
    await get(p, "停止转写").click()
    await expect.poll(() => h.worker.evaluate(() => chrome.offscreen.hasDocument())).toBe(false)
    await h.goto("/field-notes.pdf")
    p = await h.open()
    await expect(p.locator(".translate-action")).toContainText("对照翻译 PDF")
    await snap(p, "pdf-popup")
    await p.close()
    const opts = await h.ctx.newPage()
    await opts.setViewportSize({ width: 1040, height: 685 })
    await opts.goto(h.base + "/settings.html")
    await opts.getByRole("radio", { name: "Google" }).waitFor()
    await snap(opts, "options")
    if (!light) {
      const reader = await h.ctx.newPage()
      await reader.setViewportSize({ width: 1360, height: 950 })
      await reader.goto(h.base + "/pdf.html")
      await reader.locator(".empty").waitFor()
      await snap(reader, "empty")
      await reader.locator("#file").setInputFiles(".local/demo/field-notes.pdf")
      const first = reader.locator('[data-n="1"]')
      await expect(first.locator(".right")).toContainText("清晨的列车")
      await expect(first).toHaveAttribute("data-translated", /[1-9]/)
      await snap(reader, "pdf")
      await first.locator(".text-block").filter({ hasText: "苍鹭" }).first().click()
      await expect(reader.locator("dialog[open]")).toContainText("苍鹭")
      await snap(reader, "paragraph")
      await reader.keyboard.press("Escape")
      await reader.mouse.move(0, 0)
      await reader.setViewportSize(narrow)
      await get(reader, "译文").click()
      await snap(reader, "reader-narrow")
      await reader.setViewportSize({ width: 1360, height: 950 })
      const buffer = await scannedPDF(reader)
      const limited = await h.ctx.newPage()
      await limited.setViewportSize({ width: 1360, height: 950 })
      await limited.goto(h.base + "/pdf.html")
      await limited.locator(".empty").waitFor()
      await limited
        .locator("#file")
        .setInputFiles({ name: "Scanned.pdf", mimeType: "application/pdf", buffer })
      await expect(limited.locator(".scan-prompt")).toContainText("自定义 API")
      await snap(limited, "scan-limited")
      await limited.close()
      await opts.bringToFront()
      await chooseManual(opts, h.host.origin)
      await reader.bringToFront()
      await expect(first.locator(".provider-change")).toContainText("翻译接口已更换")
      await snap(reader, "pdf-confirm")
      await reader.route(h.host.origin + "/v1/chat/completions", async (route) => {
        const blocks = [
          "The morning train",
          "We left the station just before sunrise.",
          "The fields were still covered in mist.",
          "We watched the hills turn gold.",
        ].map((text) => [text, words[text]])
        await route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(blocks) } }] } })
      })
      await reader
        .locator("#file")
        .setInputFiles({ name: "Scanned.pdf", mimeType: "application/pdf", buffer })
      await expect(reader.locator(".scan-prompt")).toContainText("没有可提取")
      await snap(reader, "scan-prompt")
      await get(reader, "识别并翻译本页").click()
      await expect(reader.locator(".scan-reading")).toContainText("清晨的列车")
      await reader.mouse.move(0, 0)
      await snap(reader, "scan")
    }
  } finally {
    site.close()
    await h.close()
  }
}
async function chooseManual(p: Page, origin: string) {
  await get(p, "我的 API").click()
  await p.getByLabel("API Endpoint", { exact: true }).fill(origin + "/v1")
  await get(p, "保存").click()
  await expect(p.locator(".notice.pass")).toBeVisible()
}
await capture(false)
await capture(true)
writeFileSync(out + "/index.json", JSON.stringify(pictures, null, 2) + "\n")
