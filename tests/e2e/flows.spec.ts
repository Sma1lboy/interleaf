import { test, expect } from "@playwright/test"
import { rig, configure, shot } from "./rig"
import { words } from "./sample"
const output = '[data-rove-translate="line"]'
const show = '[data-rove-translate="ui"]'
test("new install → endpoint → translate, switch display and restore", async () => {
  const h = await rig()
  try {
    const p = await h.open()
    await shot(p, "initial")
    await p.getByRole("button", { name: "我的 API", exact: true }).click()
    await p.getByLabel("API Endpoint").fill(h.host.origin + "/v1")
    await p.getByLabel("模型", { exact: true }).fill("sample-translator")
    await p.getByRole("button", { name: "测试连接" }).click()
    await expect(p.locator(".notice")).toContainText("早上好")
    await p.getByRole("button", { name: "保存", exact: true }).click()
    await expect(p.locator(".tools")).toBeVisible()
    await shot(p, "main")
    const before = await h.page.locator("main").innerHTML()
    await p.locator(".translate-action").click()
    await expect(h.page.locator(output)).toHaveCount(6)
    await expect(h.page.locator("h1 " + output)).toHaveText(words["The morning train"])
    await expect(h.page.locator("p").first()).toContainText("We left")
    await shot(h.page, "dual")
    await p.getByRole("button", { name: "仅译文" }).click()
    await expect(h.page.locator("h1")).toHaveText("清晨的列车")
    await p.getByRole("button", { name: "双语" }).click()
    await expect(h.page.locator("h1")).toContainText("The morning train")
    await p.locator(".translate-action").click()
    await expect(h.page.locator(output)).toHaveCount(0)
    expect(await h.page.locator("main").innerHTML()).toBe(before)
    expect(h.host.calls.length).toBeLessThanOrEqual(3)
  } finally {
    await h.close()
  }
})
test("three spaces translate native text fields, undo and guard private fields", async () => {
  const h = await rig("/input")
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    await h.page.bringToFront()
    const field = h.page.getByLabel("Message")
    await field.fill("明天见。")
    for (let i = 0; i < 3; i++) await field.press("Space")
    await expect(field).toHaveValue("See you tomorrow.")
    await shot(h.page, "input")
    await field.press("ControlOrMeta+z")
    await expect(field).toHaveValue("明天见。")
    const subject = h.page.getByLabel("Subject")
    await subject.fill("I will be there soon.")
    for (let i = 0; i < 3; i++) await subject.press("Space")
    await expect(subject).toHaveValue("我很快就到。")
    const edit = h.page.locator(".editable")
    await edit.fill("你好，世界。")
    await edit.press("End")
    for (let i = 0; i < 3; i++) await edit.press("Space")
    await expect(edit).toHaveText("Hello, world.")
    for (const target of ["input[type=password]", "input[name=otp]", "input[placeholder]"]) {
      const el = h.page.locator(target)
      await el.fill("Sensitive value")
      for (let i = 0; i < 3; i++) await el.press("Space")
      await expect(el).toHaveValue("Sensitive value   ")
    }
    expect(h.host.calls.flatMap((c) => c.texts)).toEqual([
      "明天见。",
      "I will be there soon.",
      "你好，世界。",
    ])
  } finally {
    await h.close()
  }
})
test("PDF renders and translates real text side by side, jumps and zooms", async () => {
  const h = await rig()
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    const next = h.ctx.waitForEvent("page")
    await p.getByRole("button", { name: "双页 PDF" }).click()
    const view = await next
    await view.setViewportSize({ width: 1440, height: 1024 })
    await expect(view.locator(".empty h1")).toBeVisible()
    await shot(view, "empty")
    await view
      .locator("#file")
      .setInputFiles({ name: "Railway.pdf", mimeType: "application/pdf", buffer: h.host.pdf })
    const sheet = view.locator('[data-n="1"]')
    await expect(sheet.locator(".sheet")).toHaveCount(2)
    await expect(sheet.locator(".origin-block").filter({ hasText: "The morning train" })).toContainText(
      "The morning train",
    )
    await expect(sheet.locator(".right")).toContainText("清晨的列车")
    await expect(sheet).toHaveAttribute("data-translated", /\d+/)
    await shot(view, "pdf")
    await sheet.locator(".text-block").filter({ hasText: "清晨的列车" }).first().click()
    await expect(view.locator("dialog[open]")).toContainText("The morning train")
    await view.keyboard.press("Escape")
    await view.getByLabel("下一页").click()
    await expect(view.locator(".number")).toHaveValue("2")
    await view.getByLabel("放大").click()
    await expect(view.locator(".zoom")).toHaveText("115%")
    await expect(view.locator('[data-n="2"] .right')).toContainText("第二次渡河")
    await view.keyboard.press("End")
    await expect(view.locator(".number")).toHaveValue("4")
  } finally {
    await h.close()
  }
})
test("native captions translate, follow current time and restore track", async () => {
  const h = await rig("/watch?kind=native")
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    const video = h.page.locator("video")
    await expect.poll(() => video.evaluate((v) => (v as HTMLVideoElement).readyState)).toBeGreaterThan(1)
    const initial = await video.evaluate((v) => (v as HTMLVideoElement).textTracks[0].mode)
    await p.getByRole("switch", { name: "视频字幕" }).click()
    await expect(h.page.locator(show)).toHaveCount(1)
    await expect.poll(() => h.host.calls.flatMap((c) => c.texts)).toContain("Spring is in the air.")
    await expect(p.locator(".tools")).toContainText("CC")
    await expect.poll(() => video.evaluate((v) => (v as HTMLVideoElement).textTracks[0].mode)).toBe("hidden")
    await video.evaluate((v) => {
      ;(v as HTMLVideoElement).currentTime = 2.7
    })
    await expect.poll(() => h.host.calls.flatMap((c) => c.texts)).toContain("A new season begins.")
    await shot(h.page, "native")
    await p.getByRole("switch", { name: "视频字幕" }).click()
    await expect(h.page.locator(show)).toHaveCount(0)
    await expect.poll(() => video.evaluate((v) => (v as HTMLVideoElement).textTracks[0].mode)).toBe(initial)
  } finally {
    await h.close()
  }
})
test("user-started tab audio → multipart transcription → translation, then stop", async () => {
  const h = await rig("/watch?kind=bare")
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1", { speech: h.host.origin + "/v1/audio/transcriptions" })
    await p.getByRole("button", { name: "视频字幕", exact: true }).click()
    await p.getByRole("button", { name: "转写本页音频" }).click()
    await expect(p.getByRole("button", { name: "停止转写" })).toBeVisible()
    await h.page.locator("video").evaluate((v) => (v as HTMLVideoElement).play())
    await expect
      .poll(() => h.host.calls.map((c) => c.path), { timeout: 14000 })
      .toContain("/v1/audio/transcriptions")
    await expect
      .poll(() => h.host.calls.flatMap((c) => c.texts))
      .toContain("The early train crosses the river at sunrise.")
    await shot(h.page, "audio")
    await p.getByRole("button", { name: "停止转写" }).click()
    await expect(h.page.locator(show)).toHaveCount(0)
    await expect.poll(() => h.worker.evaluate(() => chrome.offscreen.hasDocument())).toBe(false)
  } finally {
    await h.close()
  }
})
