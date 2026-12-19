import { test, expect, type Page } from "@playwright/test"
import { rig, configure, shot } from "./rig"
import { watchHTML } from "./sample"
async function visible(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  return async () =>
    (await cdp.send("Accessibility.getFullAXTree")).nodes
      .filter((n) => n.role?.value === "StaticText")
      .map((n) => n.name?.value || "")
      .join("\n")
}
test("YouTube, Bilibili and Netflix caption markup: update text, suppress stale results, restore native CC", async () => {
  const h = await rig()
  try {
    await configure(await h.open(), h.host.origin + "/v1")
    for (const platform of ["youtube", "bili", "netflix"]) {
      await h.goto("/watch?kind=" + platform)
      const p = await h.open()
      await p.getByRole("switch", { name: "视频字幕" }).click()
      const screen = await visible(h.page)
      await expect.poll(screen).toContain("空气里有了春天的气息。")
      const captions = h.page.locator(
        ".ytp-caption-segment,.bpx-player-subtitle-panel-text,.player-timedtext-text-container",
      )
      await expect(captions).toHaveCSS("opacity", "0")
      await captions.evaluate((node) => (node.textContent = "A new season begins."))
      await expect.poll(screen).toContain("新的季节开始了。")
      await expect.poll(screen).not.toContain("空气里有了春天的气息。")
      await p.getByRole("switch", { name: "视频字幕" }).click()
      await expect(captions).toHaveCSS("opacity", "1")
      await expect.poll(screen).not.toContain("新的季节开始了。")
    }
  } finally {
    await h.close()
  }
})
test("find a player in a cross-origin frame and translate there", async () => {
  const h = await rig("/embed")
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    await p.getByRole("switch", { name: "视频字幕" }).click()
    await expect(h.page.frameLocator("iframe").locator(".ytp-caption-segment")).toHaveCSS("opacity", "0")
    await expect.poll(() => h.host.calls.flatMap((c) => c.texts)).toContain("Spring is in the air.")
    await expect(p.locator(".tools")).toContainText("CC")
    await p.getByRole("switch", { name: "视频字幕" }).click()
    await expect(h.page.frameLocator("iframe").locator(".ytp-caption-segment")).toHaveCSS("opacity", "1")
  } finally {
    await h.close()
  }
})
test("local subtitle import responds to seeks, gaps, fullscreen and stop", async () => {
  const h = await rig("/watch?kind=bare")
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    await p.getByRole("button", { name: "视频字幕", exact: true }).click()
    const file = p.locator('input[type="file"]')
    await file.setInputFiles({
      name: "test.srt",
      mimeType: "text/plain",
      buffer: Buffer.from("nothing here"),
    })
    await expect(p.getByRole("alert")).toContainText("WebVTT")
    await file.setInputFiles({
      name: "captions.srt",
      mimeType: "text/plain",
      buffer: Buffer.from(
        "1\r\n00:00:00,000 --> 00:00:01,000\r\nAll the windows were open.\r\n\r\n2\r\n00:00:03,000 --> 00:00:05,000\r\nThe last light fades.\r\n",
      ),
    })
    await expect(p.locator(".tools")).toContainText("captions.srt")
    const screen = await visible(h.page)
    await expect.poll(screen).toContain("所有的窗户都开着。")
    const seek = async (t: number) =>
      h.page.locator("video").evaluate((v, t) => {
        ;(v as HTMLVideoElement).currentTime = t
      }, t)
    await seek(2)
    await expect.poll(screen).not.toContain("所有的窗户都开着。")
    await seek(3.5)
    await expect.poll(screen).toContain("最后一缕光渐渐消失。")
    await h.page.locator(".player").evaluate((el) => el.requestFullscreen())
    await expect.poll(screen).toContain("最后一缕光渐渐消失。")
    await shot(h.page, "fullscreen")
    await h.page.evaluate(() => document.exitFullscreen())
    await h.page.locator("video").evaluate((el) => el.requestFullscreen())
    await expect(h.page.locator("html > [data-rove-translate=ui]:popover-open")).toHaveCount(1)
    // Native fullscreen trims the accessibility tree to the video, even for overlays painted above it.
    const session = await h.ctx.newCDPSession(h.page)
    const visibleText = async () => {
      const snapshot = await session.send("DOMSnapshot.captureSnapshot", { computedStyles: ["visibility"] })
      const { layout } = snapshot.documents[0]
      return layout.text.map((i) => snapshot.strings[i]).join(" ")
    }
    await expect.poll(visibleText).toContain("最后一缕光渐渐消失。")
    await session.detach()
    await shot(h.page, "fullscreen-native")
    await h.page.evaluate(() => document.exitFullscreen())
    await p.getByRole("switch", { name: "视频字幕" }).click()
    await expect.poll(screen).not.toContain("最后一缕光渐渐消失。")
  } finally {
    await h.close()
  }
})
test("a delayed answer must not cover the next timestamp", async () => {
  const h = await rig("/watch?kind=native")
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    h.host.state.delay = 380
    await p.getByRole("switch", { name: "视频字幕" }).click()
    await expect.poll(() => h.host.calls.length).toBeGreaterThan(0)
    await h.page.locator("video").evaluate((video) => {
      ;(video as HTMLVideoElement).currentTime = 3
    })
    const screen = await visible(h.page)
    await expect.poll(screen).toContain("新的季节开始了。")
    await expect.poll(screen).not.toContain("空气里有了春天的气息。")
    await h.page.locator("video").evaluate((video) => {
      ;(video as HTMLVideoElement).currentTime = 0.5
    })
    await expect.poll(screen).toContain("空气里有了春天的气息。")
    expect(h.host.calls.flatMap((c) => c.texts).filter((t) => t === "A new season begins.")).toHaveLength(1)
  } finally {
    await h.close()
  }
})
test("a page transition stops an explicitly started capture even after the popup closes", async () => {
  const h = await rig("/watch?kind=bare")
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1", { speech: h.host.origin + "/v1/audio/transcriptions" })
    await p.getByRole("button", { name: "视频字幕", exact: true }).click()
    expect(await h.worker.evaluate(() => chrome.offscreen.hasDocument())).toBe(false)
    await p.getByRole("button", { name: "转写本页音频" }).click()
    await expect(p.getByRole("button", { name: "停止转写" })).toBeVisible()
    await p.close()
    await expect.poll(() => h.worker.evaluate(() => chrome.offscreen.hasDocument())).toBe(true)
    await h.page.goto(h.host.origin + "/input")
    await expect.poll(() => h.worker.evaluate(() => chrome.offscreen.hasDocument())).toBe(false)
    expect(
      await h.worker.evaluate(async () => (await chrome.storage.session.get("audio")).audio),
    ).toBeUndefined()
    expect(h.host.calls.length).toBe(0)
  } finally {
    await h.close()
  }
})
test("a SPA video replacement can change from cue tracks to DOM subtitles", async () => {
  const h = await rig("/watch?kind=native")
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    await p.getByRole("switch", { name: "视频字幕" }).click()
    const screen = await visible(h.page)
    await expect.poll(screen).toContain("空气里有了春天的气息。")
    await h.page.evaluate((next) => {
      const root = new DOMParser().parseFromString(next, "text/html")
      document.querySelector("main")!.replaceWith(root.querySelector("main")!)
      document.querySelector(".ytp-caption-segment")!.textContent = "All the windows were open."
    }, watchHTML("youtube"))
    await expect.poll(screen).toContain("所有的窗户都开着。")
    await expect.poll(screen).not.toContain("空气里有了春天的气息。")
  } finally {
    await h.close()
  }
})
