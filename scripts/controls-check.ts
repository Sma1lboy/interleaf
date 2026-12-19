import { expect } from "@playwright/test"
import { rig, shot } from "../tests/e2e/rig"
const h = await rig("/watch?kind=bare")
try {
  const p = await h.open()
  const record = async (name: string) => {
    await p.mouse.move(0, 0)
    await p.evaluate(async () => {
      document.activeElement instanceof HTMLElement && document.activeElement.blur()
      await Promise.allSettled(document.getAnimations().map((m) => m.finished))
    })
    await shot(p, name, ".local/demo-shots")
  }
  await record("setup")
  await p.getByRole("button", { name: "保存", exact: true }).click()
  await expect(p.locator(".tools")).toBeVisible()
  await record("main")
  await p.getByRole("button", { name: "设置", exact: true }).click()
  await p.locator("summary").first().click()
  await expect(p.getByLabel("转写地址")).toBeVisible()
  await record("transcribe")
  await p.getByRole("button", { name: "填入本机地址" }).click()
  await p.getByRole("button", { name: "返回接口设置" }).click()
  await p.locator("summary").last().click()
  await expect(p.getByLabel("外观")).toBeVisible()
  await record("preferences")
  await p.getByLabel("外观").selectOption("light")
  await record("preferences-light")
  await p.getByRole("button", { name: "保存", exact: true }).click()
  await expect(p.locator(".tools")).toBeVisible()
  await record("light")
  await p.getByRole("button", { name: "视频字幕", exact: true }).click()
  await record("speech-settings")
  if (process.argv.includes("--offline")) {
    await p.getByRole("button", { name: "转写本页音频" }).click()
    await expect(p.getByRole("alert")).toContainText("Start-Speech.command")
    await expect.poll(() => h.worker.evaluate(() => chrome.offscreen.hasDocument())).toBe(false)
    await record("offline")
  }
  console.log("Control views captured", h.ctx.browser()?.version())
} finally {
  await h.close()
}
