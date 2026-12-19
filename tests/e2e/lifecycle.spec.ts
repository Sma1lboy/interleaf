import { test, expect } from "@playwright/test"
import { configure, rig, type Rig } from "./rig"

async function suspend(h: Rig) {
  const cdp = await h.ctx.newCDPSession(h.page)
  let version: string | undefined,
    stopped = false
  cdp.on("ServiceWorker.workerVersionUpdated", ({ versions }) => {
    for (const candidate of versions) {
      if (candidate.scriptURL !== h.base + "/worker.js") continue
      if (candidate.status === "activated") version = candidate.versionId
      if (candidate.runningStatus === "stopped") stopped = true
    }
  })
  try {
    await cdp.send("ServiceWorker.enable")
    await expect.poll(() => version).toBeTruthy()
    await cdp.send("ServiceWorker.stopWorker", { versionId: version! })
    await expect.poll(() => stopped).toBe(true)
  } finally {
    await cdp.detach()
  }
}

test("new paragraphs and restore work after the MV3 worker was stopped", async () => {
  const h = await rig()
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    await p.locator(".translate-action").click()
    await expect(h.page.locator("[data-rove-translate=line]")).toHaveCount(6)
    await p.close()
    await suspend(h)
    await h.page.evaluate(() =>
      document
        .querySelector("main")!
        .prepend(
          Object.assign(document.createElement("p"), { id: "resumed", textContent: "A new season begins." }),
        ),
    )
    await expect(h.page.locator("#resumed [data-rove-translate=line]")).toHaveText("新的季节开始了。")
    const again = await h.open()
    await expect(again.locator(".translate-action")).toContainText("恢复原文")
    await again.locator(".translate-action").click()
    await expect(h.page.locator("[data-rove-translate=line]")).toHaveCount(0)
    await expect(h.page.locator("#resumed")).toHaveText("A new season begins.")
  } finally {
    await h.close()
  }
})
test("a running capture can translate, then stop cleanly after worker suspension", async () => {
  const h = await rig("/watch?kind=bare")
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1", { speech: h.host.origin + "/v1/audio/transcriptions" })
    await p.getByRole("button", { name: "视频字幕", exact: true }).click()
    await p.getByRole("button", { name: "转写本页音频" }).click()
    await expect(p.getByRole("button", { name: "停止转写" })).toBeVisible()
    await p.close()
    await suspend(h)
    await h.page.locator("video").evaluate((v: HTMLVideoElement) => v.play())
    await expect
      .poll(() => h.host.calls.flatMap((c) => c.texts), { timeout: 12000 })
      .toContain("The early train crosses the river at sunrise.")
    const panel = await h.open()
    await expect(panel.getByRole("switch", { name: "视频字幕" })).toHaveAttribute("aria-checked", "true")
    await panel.getByRole("switch", { name: "视频字幕" }).click()
    await expect.poll(() => panel.evaluate(() => chrome.offscreen.hasDocument())).toBe(false)
    await expect
      .poll(() => panel.evaluate(async () => !!(await chrome.storage.session.get("audio")).audio))
      .toBe(false)
    await expect(h.page.locator("[data-rove-translate=ui]")).toHaveCount(0)
  } finally {
    await h.close()
  }
})
test("changing appearance while the provider is responding does not lose queued translations", async () => {
  const h = await rig()
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    h.host.state.delay = 1100
    await p.locator(".translate-action").click()
    await expect.poll(() => h.host.calls.length).toBeGreaterThan(0)
    await p.getByRole("button", { name: "设置", exact: true }).click()
    await p.locator("summary").last().click()
    await p.getByLabel("外观", { exact: true }).selectOption("light")
    await p.getByRole("button", { name: "保存", exact: true }).click()
    await expect(h.page.locator("[data-rove-translate=line]")).toHaveCount(6)
    expect(h.host.calls.flatMap((call) => call.texts)).toHaveLength(6)
  } finally {
    await h.close()
  }
})
