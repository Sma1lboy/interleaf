import { expect, type Page } from "@playwright/test"
import { mkdirSync, writeFileSync } from "node:fs"
import { freeSources, type FreeSource } from "../src/core/free"
import { floatControls } from "../tests/e2e/float-controls"
import { rig, shot } from "../tests/e2e/rig"
import { html, createPDF } from "../tests/e2e/sample"

// Explicit opt-in, separate from automated tests. Only our own short fixtures go to public services.
const audio = process.argv.includes("--speech")
const full = process.argv.includes("--full")
const ids: FreeSource[] = ["google", "mymemory", "apertium"]
if (process.argv.includes("--index")) ids.push("index")
const folder = ".local/live-free"
mkdirSync(folder, { recursive: true })
const report: Record<string, unknown> = { date: new Date().toISOString(), ids }
const save = () => {
  writeFileSync(folder + "/report.json", JSON.stringify(report, null, 2) + "\n")
}
const btn = (p: Page, name: string) => p.getByRole("button", { name, exact: true })
const wait = { timeout: 32000, intervals: [50, 110, 200, 300] }
const output = "[data-rove-translate=line]"
const chinese = /\p{Script=Han}/u

async function verify(id: FreeSource) {
  const h = await rig("/", audio)
  const page = h.page
  const results: Record<string, unknown> = {}
  const record = (key: string, info: unknown) => {
    console.log(id, key, JSON.stringify(info))
    results[key] = info
    save()
  }
  report[id] = results
  report.browser = h.ctx.browser()?.version()
  try {
    h.host.pages.set(
      "/demo",
      html(
        "<main><h1>The train has arrived.</h1><p>All the windows were open.</p><p>We left before sunrise.</p></main>",
      ),
    )
    await h.goto("/demo")
    const p = await h.open()
    await btn(p, "免费接口").click()
    await p.getByRole("radio", { name: freeSources[id].name, exact: true }).check()
    await btn(p, "测试连接").click()
    await expect(p.locator(".test-api")).toBeEnabled(wait)
    record("test", await p.locator(".notice").innerText())
    await expect(p.locator(".notice.pass")).toContainText(id === "apertium" ? /buen/i : chinese)
    if (id === "google" && audio) {
      await p.locator("summary").first().click()
      await btn(p, "填入本机地址").click()
      await btn(p, "返回接口设置").click()
    }
    await btn(p, "保存").click()
    await expect(p.locator(".status")).toContainText(freeSources[id].name)
    await shot(p, id + "-main", folder)
    await p.close()
    const rail = await floatControls(page)
    const start = Date.now()
    await rail.click()
    await expect(page.locator(output)).toHaveCount(3, wait)
    const lines = await page.locator(output).allTextContents()
    record("reader", { ms: Date.now() - start, lines })
    if (id === "apertium") expect(lines[0]).toMatch(/tren/i)
    else expect(lines.every((s) => chinese.test(s))).toBe(true)
    await shot(page, id + "-web", folder)
    await rail.click()
    await expect(page.locator(output)).toHaveCount(0)
    if (!full && id !== "google") return
    await h.goto("/input")
    const area = page.locator("textarea")
    const sentence = id === "apertium" ? "The train has arrived." : "我明天一早坐火车去河边。"
    await area.fill(sentence)
    const typeTime = Date.now()
    for (let i = 0; i < 3; i++) await area.press("Space")
    await expect(area).toHaveValue(id === "apertium" ? /tren/i : /train|rail/i, wait)
    record("input", { ms: Date.now() - typeTime, translation: await area.inputValue() })
    await area.press("ControlOrMeta+z")
    await expect(area).toHaveValue(sentence)
    await h.goto("/watch?kind=native")
    const v = page.locator("video")
    await expect.poll(() => v.evaluate((video: HTMLVideoElement) => video.readyState)).toBeGreaterThan(1)
    const started = Date.now()
    await rail.click("双语字幕")
    const matches = id === "apertium" ? /primavera|aire/i : /春|气息|空氣/
    await expect.poll(rail.visible, wait).toMatch(matches)
    record("captions", {
      ms: Date.now() - started,
      line: (await rail.visible()).split("\n").find((row) => matches.test(row)),
    })
    await rail.click("关闭双语字幕")
    if (id === "google" && audio) {
      await h.goto("/watch?kind=bare")
      const popup = await h.open()
      await btn(popup, "视频字幕").click()
      await btn(popup, "转写本页音频").click()
      await expect(btn(popup, "停止转写")).toBeVisible()
      await popup.close()
      const begin = Date.now()
      await page.locator("video").evaluate(async (v: HTMLVideoElement) => {
        await v.play()
      })
      await expect.poll(rail.visible, wait).toMatch(/train|river|sunrise/i)
      await expect.poll(rail.visible, wait).toMatch(/日出|清晨|河流|火车|列车/)
      record("speech", {
        ms: Date.now() - begin,
        lines: (await rail.visible()).split("\n").filter((row) => /火车|列车|日出|train|sunrise/i.test(row)),
      })
      await rail.click("停止转写")
      await expect.poll(() => h.worker.evaluate(() => chrome.offscreen.hasDocument())).toBe(false)
    }
    await h.goto("/")
    const toolbar = await h.open()
    const [pdf] = await Promise.all([h.ctx.waitForEvent("page"), btn(toolbar, "双页 PDF").click()])
    await pdf.locator(".empty").waitFor()
    const pdfTime = Date.now()
    await pdf
      .locator("#file")
      .setInputFiles({ name: "Railway.pdf", mimeType: "application/pdf", buffer: await createPDF(1) })
    const sheet = pdf.locator('[data-n="1"]')
    await expect(sheet).toHaveAttribute("data-translated", /[1-9]/, wait)
    await expect(sheet.locator(".sheet-progress")).toHaveCount(0)
    const blocks = await sheet.locator(".text-block").allTextContents()
    expect(blocks.join("")).toMatch(id === "apertium" ? /tren/i : /列车|火车|班车|列車/)
    const heading = await sheet
      .locator(".origin-block")
      .filter({ hasText: "The morning train" })
      .first()
      .getAttribute("data-block")
    const title = await sheet.locator('.text-block[data-block="' + heading + '"]').innerText()
    record("pdf", { ms: Date.now() - pdfTime, count: blocks.length, title })
    await shot(pdf, id + "-pdf", folder)
  } finally {
    if (h.errors.length) record("errors", h.errors)
    await h.close()
  }
}

for (const id of ids) {
  try {
    await verify(id)
  } catch (e) {
    process.exitCode = 1
    console.error(id, "failed", e instanceof Error ? e.message.slice(0, 500) : "unknown")
  }
}
save()
