import { test, expect } from "@playwright/test"
import { PDFDocument } from "pdf-lib"
import { configure, rig, shot, type Rig } from "./rig"
import { createPDF } from "./sample"

async function load(h: Rig, pdf: Buffer) {
  const view = await h.ctx.newPage()
  await view.setViewportSize({ width: 1280, height: 850 })
  await view.goto(h.base + "/pdf.html")
  await expect(view.locator(".empty")).toBeVisible()
  await view.locator("#file").setInputFiles({ name: "Notes.pdf", mimeType: "application/pdf", buffer: pdf })
  return view
}
test("PDF viewed in the browser opens directly as a bilingual document", async () => {
  const h = await rig()
  try {
    const pop = await h.open()
    await configure(pop, h.host.origin + "/v1")
    await h.goto("/field-notes.pdf")
    const popup = await h.open()
    await expect(popup.locator(".translate-action")).toContainText("对照翻译 PDF")
    const target = h.ctx.waitForEvent("page")
    await popup.locator(".translate-action").click()
    const viewer = await target
    await expect(viewer.locator('[data-n="1"] .right')).toContainText("清晨的列车")
    expect(viewer.url()).toBe(h.base + "/pdf.html")
    const state = await h.worker.evaluate(() => chrome.storage.session.get(null))
    expect(JSON.stringify(state)).not.toContain("field-notes.pdf")
  } finally {
    await h.close()
  }
})
test("a long PDF keeps a bounded number of bitmaps, translates on demand and reflows on mobile", async () => {
  const h = await rig()
  try {
    await configure(await h.open(), h.host.origin + "/v1")
    const viewer = await load(h, await createPDF(126))
    await expect(viewer.locator('[data-n="1"]')).toHaveAttribute("data-translated", /\d+/)
    expect(await viewer.locator(".sheet-image").count()).toBeLessThanOrEqual(8)
    await viewer.locator(".number").fill("88")
    await viewer.locator(".number").press("Enter")
    await expect(viewer.locator('[data-n="88"] .right')).toContainText("第二次渡河")
    await expect(viewer.locator('[data-n="1"] canvas')).toHaveCount(0)
    await viewer.keyboard.press("End")
    await expect(viewer.locator('[data-n="126"] .right')).toContainText("第二次渡河")
    expect(h.host.calls.flatMap((c) => c.texts).length).toBeLessThan(32)
    await viewer.setViewportSize({ width: 390, height: 795 })
    await expect(viewer.getByRole("button", { name: "原文", exact: true })).toBeVisible()
    await viewer.getByRole("button", { name: "原文", exact: true }).click()
    await expect(viewer.locator('[data-n="126"] .left')).toBeVisible()
    await viewer.getByRole("button", { name: "译文", exact: true }).click()
    await expect(viewer.locator('[data-n="126"] .right')).toBeVisible()
    await expect
      .poll(() =>
        viewer.evaluate(() => ({
          toolbar: document.querySelector("header")!.scrollWidth,
          document: document.documentElement.scrollWidth,
        })),
      )
      .toEqual({ toolbar: 390, document: 390 })
    await shot(viewer, "pdf-narrow")
  } finally {
    await h.close()
  }
})
test("no PDF document or raster content leaves the browser; a corrupted file reports an error", async () => {
  const h = await rig()
  try {
    await configure(await h.open(), h.host.origin + "/v1")
    const doc = await PDFDocument.create()
    doc.addPage([400, 500]).drawCircle({ x: 40, y: 45, size: 20 })
    const v = await load(h, Buffer.from(await doc.save()))
    await expect(v.locator(".sheet-progress")).toHaveText(/没有可提取/)
    expect(h.host.calls.length).toBe(0)
    await v
      .locator("#file")
      .setInputFiles({ name: "corrupt.pdf", mimeType: "application/pdf", buffer: Buffer.from("broken") })
    await expect(v.locator(".empty .error")).toContainText("无法打开")
    expect(h.host.calls.length).toBe(0)
    await v
      .locator("#file")
      .setInputFiles({ name: "book.pdf", mimeType: "application/pdf", buffer: h.host.pdf })
    await expect(v.locator('[data-n="1"] .right')).toContainText("清晨的列车")
    expect(h.host.calls.flatMap((c) => c.texts).some((s) => s.includes("%PDF"))).toBe(false)
  } finally {
    await h.close()
  }
})
test("switch translation target and retry a failed PDF page without reopening the file", async () => {
  const h = await rig()
  try {
    await configure(await h.open(), h.host.origin)
    h.host.state.status = 503
    const v = await load(h, h.host.pdf)
    await expect(v.locator('[data-n="1"] .sheet-progress')).toContainText("重试")
    h.host.state.status = 200
    await v.locator('[data-n="1"] .sheet-progress button').click()
    await expect(v.locator('[data-n="1"] .right')).toContainText("清晨的列车")
    await v.getByLabel("译文语言").selectOption("ja")
    await expect(v.locator('[data-n="1"] .right [lang=ja]').first()).toBeVisible()
  } finally {
    await h.close()
  }
})
test("scanned pages require a separate action and only send a single page image", async () => {
  const h = await rig()
  try {
    await configure(await h.open(), h.host.origin + "/v1")
    const { scannedPDF } = await import("./raster")
    const v = await load(h, await scannedPDF(h.page))
    await expect(v.locator(".scan-prompt")).toContainText(new URL(h.host.origin).host)
    expect(h.host.calls).toHaveLength(0)
    await v.getByRole("button", { name: "识别并翻译本页" }).click()
    await expect(v.locator(".scan-reading")).toContainText("清晨的列车")
    expect(h.host.calls).toHaveLength(1)
    expect(h.host.calls[0].length).toBeGreaterThan(1000)
    await v.locator(".scan-reading p").first().click()
    await expect(v.locator("dialog")).toContainText("The morning train")
    await v.keyboard.press("Escape")
    await v.getByRole("button", { name: "放大" }).click()
    await expect(v.locator(".scan-reading")).toContainText("清晨的列车")
    expect(h.host.calls).toHaveLength(1)
  } finally {
    await h.close()
  }
})

test("paragraph controls stay paired on hover, keyboard focus and pointer clicks after zoom", async () => {
  const h = await rig()
  try {
    await configure(await h.open(), h.host.origin + "/v1")
    const v = await load(h, h.host.pdf)
    const sheet = v.locator('[data-n="1"]')
    const to = sheet.locator(".text-block").filter({ hasText: "清晨的列车" })
    const from = sheet.locator(".origin-block").filter({ hasText: "The morning train" })
    await to.hover()
    await expect(from).toHaveClass(/marked/)
    await v.getByRole("button", { name: "放大" }).click()
    await from.hover()
    await expect(to).toHaveClass(/marked/)
    await from.click()
    await expect(v.locator("dialog[open]")).toContainText("清晨的列车")
    await v.keyboard.press("Escape")
    await to.focus()
    await v.keyboard.press("Space")
    await expect(v.locator("dialog[open]")).toContainText("The morning train")
    await v.keyboard.press("Escape")
    await expect(v.locator("dialog")).not.toBeVisible()
  } finally {
    await h.close()
  }
})
