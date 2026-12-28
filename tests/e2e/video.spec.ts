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
test("YouTube's caption language notice is neither translated nor joined to the first line", async () => {
  const h = await rig()
  try {
    await configure(await h.open(), h.host.origin + "/v1")
    await h.goto("/watch?kind=youtube")
    // Markup recorded on youtube.com on 2026-12-27, right after CC is switched on.
    await h.page.locator(".ytp-caption-window-container").evaluate((box) =>
      box.insertAdjacentHTML(
        "afterbegin",
        `<div class="caption-window ytp-caption-window-top" lang="zh-CN"><span class="captions-text">
          <span class="caption-visual-line"><span class="ytp-caption-segment" id="notice">英语</span></span>
          <span class="caption-visual-line"><span class="ytp-caption-segment">点击 <svg width="9" height="9"></svg> 查看设置</span></span>
        </span></div>`,
      ),
    )
    const p = await h.open()
    await p.getByRole("switch", { name: "视频字幕" }).click()
    const screen = await visible(h.page)
    await expect.poll(screen).toContain("空气里有了春天的气息。")
    await expect(h.page.locator("#notice")).toHaveCSS("opacity", "1")
    expect(h.host.calls.flatMap((c) => c.texts).filter((t) => t.includes("查看设置"))).toEqual([])
  } finally {
    await h.close()
  }
})
test("a new native line is masked before the browser paints it", async () => {
  const h = await rig()
  try {
    await configure(await h.open(), h.host.origin + "/v1")
    await h.goto("/watch?kind=youtube")
    const p = await h.open()
    await p.getByRole("switch", { name: "视频字幕" }).click()
    await expect(h.page.locator(".ytp-caption-segment")).toHaveCSS("opacity", "0")
    await h.page.bringToFront()
    // YouTube replaces the whole caption window for every line, sometimes on several frames in a row.
    const opacity = await h.page.locator(".ytp-caption-window-container").evaluate(async (box) => {
      await new Promise((r) => setTimeout(r, 200))
      const seen: string[] = []
      for (let i = 0; i < 4; i++) {
        box.innerHTML = '<span class="ytp-caption-segment">A new season begins.</span>'
        await new Promise(requestAnimationFrame)
        seen.push(getComputedStyle(box.firstElementChild!).opacity)
      }
      return seen
    })
    expect(opacity).toEqual(["0", "0", "0", "0"])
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
for (const native of [false, true])
  test(
    "local subtitle import responds to seeks, gaps, fullscreen and stop · " + (native ? "video" : "player"),
    async () => {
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
        await p.close()
        await h.page.bringToFront()
        // Headless macOS Chrome 159 denies this even in a plain context. Grant it only to this local test origin.
        if (Number(h.ctx.browser()!.version().split(".")[0]) >= 159) {
          const chrome = await h.ctx.browser()!.newBrowserCDPSession()
          await chrome.send("Browser.setPermission", {
            permission: { name: "fullscreen", allowWithoutGesture: true },
            setting: "granted",
            origin: h.host.origin,
          })
          h.page.once("close", () => {
            void chrome.detach().catch(() => {})
          })
        }
        const full = async (selector: string) => {
          await h.page.evaluate((s) => {
            const button = document.createElement("button")
            button.id = "go-full"
            button.textContent = "Fullscreen"
            button.onclick = () => {
              void document.querySelector(s)!.requestFullscreen()
              button.remove()
            }
            document.body.prepend(button)
          }, selector)
          await h.page.locator("#go-full").click()
          await h.page.waitForFunction(
            (s) => document.fullscreenElement === document.querySelector(s),
            selector,
          )
        }
        if (!native) {
          await full(".player")
          await expect.poll(screen).toContain("最后一缕光渐渐消失。")
          await shot(h.page, "fullscreen")
        } else {
          await full("video")
          await expect(h.page.locator("html > [data-rove-translate=ui]:popover-open")).toHaveCount(1)
          // Native fullscreen trims the accessibility tree to the video, even for overlays painted above it.
          const session = await h.ctx.newCDPSession(h.page)
          const visibleText = async () => {
            const snapshot = await session.send("DOMSnapshot.captureSnapshot", {
              computedStyles: ["visibility"],
            })
            const { layout } = snapshot.documents[0]
            return layout.text.map((i) => snapshot.strings[i]).join(" ")
          }
          await expect.poll(visibleText).toContain("最后一缕光渐渐消失。")
          await session.detach()
          await shot(h.page, "fullscreen-native")
        }
        await h.page.evaluate(() => document.exitFullscreen())
        const reopened = await h.open()
        await expect(reopened.getByRole("switch", { name: "视频字幕" })).toHaveAttribute(
          "aria-checked",
          "true",
        )
        await reopened.getByRole("switch", { name: "视频字幕" }).click()
        await expect.poll(screen).not.toContain("最后一缕光渐渐消失。")
      } finally {
        await h.close()
      }
    },
  )
test("an imported file survives the player swapping its blob source and leaves with the page", async () => {
  const h = await rig("/watch?kind=bare")
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    const video = h.page.locator("video")
    const original = await video.evaluate((v: HTMLVideoElement) => v.currentSrc)
    // YouTube rebuilds its media source after long seeks and quality changes.
    const swap = () =>
      video.evaluate(async (v: HTMLVideoElement, original) => {
        const film = await (await fetch(original)).blob()
        const ready = new Promise((r) => v.addEventListener("loadeddata", r, { once: true }))
        v.src = URL.createObjectURL(film)
        await ready
        v.currentTime = 0.5
      }, original)
    await swap()
    await p.getByRole("button", { name: "视频字幕", exact: true }).click()
    await p.locator('input[type="file"]').setInputFiles({
      name: "captions.srt",
      mimeType: "text/plain",
      buffer: Buffer.from("1\n00:00:00,000 --> 00:00:05,000\nAll the windows were open.\n"),
    })
    const screen = await visible(h.page)
    await expect.poll(screen).toContain("所有的窗户都开着。")
    await swap()
    await h.page.waitForTimeout(1300)
    await expect.poll(screen).toContain("所有的窗户都开着。")
    await h.page.evaluate(() => history.pushState(null, "", "/watch?kind=bare&v=next"))
    await swap()
    await expect.poll(screen).not.toContain("所有的窗户都开着。")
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
test("timed transcript in the parent is synchronized with an embedded player", async () => {
  const h = await rig()
  try {
    h.host.pages.set(
      "/hosted",
      `<!doctype html><main data-video-player>
    <iframe width="760" height="560" src="${h.host.origin.replace("127.0.0.1", "localhost")}/watch?kind=bare"></iframe>
    <div hidden><span data-cue data-start="0" data-end="1">Spring is in the air.</span>
    <span data-cue data-start="1" data-end="3">A new season begins.</span></div>
  </main>`,
    )
    await h.goto("/hosted")
    await h.page.frameLocator("iframe").locator("video").waitFor()
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    await p.getByRole("switch", { name: "视频字幕" }).click()
    await expect(p.locator(".tools")).toContainText("CC")
    await expect.poll(() => h.host.calls.flatMap((c) => c.texts)).toContain("A new season begins.")
    expect(h.host.calls.flatMap((c) => c.texts)).toContain("Spring is in the air.")
    await p.getByRole("switch", { name: "视频字幕" }).click()
    await expect(p.getByRole("switch", { name: "视频字幕" })).toHaveAttribute("aria-checked", "false")
  } finally {
    await h.close()
  }
})

test("a user's new track remains selected after captions stop", async () => {
  const h = await rig("/watch?kind=bare")
  try {
    const v = h.page.locator("video")
    await v.evaluate((video: HTMLVideoElement) => {
      const english = video.addTextTrack("subtitles", "English", "en")
      const second = video.addTextTrack("subtitles", "French", "fr")
      english.mode = "showing"
      english.addCue(new VTTCue(0, 4, "Good morning."))
      second.mode = "disabled"
      second.addCue(new VTTCue(0, 4, "Bonjour à tous."))
    })
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    await p.getByRole("switch", { name: "视频字幕" }).click()
    const screen = await visible(h.page)
    await expect.poll(screen).toContain("早上好。")
    await v.evaluate((video: HTMLVideoElement) => {
      video.textTracks[1].mode = "showing"
    })
    await expect.poll(screen).toContain("Bonjour à tous.")
    await expect.poll(screen).not.toContain("早上好。")
    await p.getByRole("switch", { name: "视频字幕" }).click()
    await expect
      .poll(() => v.evaluate((video: HTMLVideoElement) => Array.from(video.textTracks).map((t) => t.mode)))
      .toEqual(["disabled", "showing"])
  } finally {
    await h.close()
  }
})
test("a caption that keeps growing keeps its translation, and a slow or failed one says so", async () => {
  const h = await rig("/watch?kind=youtube")
  try {
    await configure(await h.open(), h.host.origin + "/v1")
    h.host.state.custom = (s) => "译:" + s
    h.host.state.delay = 700
    const p = await h.open()
    await p.getByRole("switch", { name: "视频字幕" }).click()
    const screen = await visible(h.page)
    await expect.poll(screen).toContain("译:Spring is in the air.")
    // One more word every 250 ms: no answer ever matches the words that are on screen by then.
    await h.page.locator(".ytp-caption-segment").evaluate((n) => {
      const words =
        "today we will learn how the river moves the old mill and why it never stops at night".split(" ")
      let i = 0
      n.textContent = words[i]
      setInterval(() => i < words.length - 1 && (n.textContent += " " + words[++i]), 250)
    })
    await expect.poll(screen, { timeout: 3500, intervals: [50] }).toMatch(/译:today/)
    for (let i = 0; i < 6; i++) {
      expect(await screen()).toMatch(/译:today/)
      await h.page.waitForTimeout(150)
    }
    await expect.poll(screen).toMatch(/译:today .* at night/)
    h.host.state.status = 500
    await h.page.locator(".ytp-caption-segment").evaluate((n) => (n.textContent = "Someone closed the door."))
    await expect.poll(screen, { timeout: 15000 }).toContain("译文暂时取不到")
  } finally {
    await h.close(false)
  }
})
test("YouTube's control bar gets a captions switch that survives full screen", async () => {
  const h = await rig("/")
  try {
    await h.ctx.route("https://www.youtube.com/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><div id="movie_player" class="html5-video-player" style="position:relative;width:900px;height:500px;background:#333"><video src="${h.host.origin}/movie.webm" style="width:900px;height:500px"></video>
          <div class="ytp-caption-window-container"><span class="ytp-caption-segment">Spring is in the air.</span></div>
          <div class="ytp-right-controls" style="position:absolute;bottom:0;right:0;display:flex;height:40px"><button class="ytp-subtitles-button" aria-pressed="true">CC</button></div></div>`,
      }),
    )
    await configure(await h.open(), h.host.origin + "/v1")
    await h.page.goto("https://www.youtube.com/watch?v=test")
    await h.page.bringToFront()
    const bar = h.page.locator("[data-rove-translate=bar]")
    await expect(bar).toBeVisible()
    expect(await bar.evaluate((n) => n.nextElementSibling!.className)).toBe("ytp-subtitles-button")
    await h.page.locator("#movie_player").evaluate((n) => n.requestFullscreen())
    await expect(h.page.locator("[data-rove-translate=float]")).toHaveCount(0)
    const screen = await visible(h.page)
    await bar.click()
    await expect.poll(screen).toContain("空气里有了春天的气息。")
    await bar.click()
    await expect.poll(screen).not.toContain("空气里有了春天的气息。")
  } finally {
    await h.close(false)
  }
})
test("YouTube's automatic captions are shown a sentence at a time, ahead of the words on screen", async () => {
  const h = await rig("/")
  try {
    const seg = (utf8: string, tOffsetMs = 0) => ({ utf8, tOffsetMs })
    const events = [
      { tStartMs: 0, dDurationMs: 3000, segs: [seg("The river"), seg(" moves", 300)] },
      { tStartMs: 900, dDurationMs: 100, aAppend: 1, segs: [seg("\n")] },
      { tStartMs: 1000, dDurationMs: 3000, segs: [seg("the old mill."), seg(" It never", 1000)] },
      { tStartMs: 2500, dDurationMs: 3000, segs: [seg("stops at night.")] },
      ...Array.from({ length: 30 }, (_, i) => ({
        tStartMs: 60000 + i * 4000,
        dDurationMs: 3000,
        segs: [seg(`Much later the boat reaches town number ${i}.`)],
      })),
    ]
    const asked: string[] = []
    let broken = false
    await h.ctx.route("https://www.youtube.com/**", (route) => {
      const url = route.request().url()
      if (url.includes("/api/timedtext")) {
        asked.push(url)
        return route.fulfill(broken ? { body: "" } : { json: { events } })
      }
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><div id="movie_player" class="html5-video-player" style="position:relative;width:900px;height:500px;background:#333"><video src="${h.host.origin}/movie.webm" style="width:900px;height:500px"></video>
          <div class="ytp-caption-window-container"><span class="ytp-caption-segment">The</span></div>
          <div class="ytp-right-controls" style="position:absolute;bottom:0;right:0;display:flex;height:40px"><button class="ytp-subtitles-button" aria-pressed="true">CC</button></div></div>
          <script>fetch("/api/timedtext?v=" + new URLSearchParams(location.search).get("v") + "&kind=asr&lang=en&fmt=json3&tlang=fr&pot=x")</script>`,
      })
    })
    await configure(await h.open(), h.host.origin + "/v1")
    h.host.state.custom = (s) => "译:" + s
    await h.page.goto("https://www.youtube.com/watch?v=one")
    await h.page.bringToFront()
    const bar = h.page.locator("[data-rove-translate=bar]")
    const seek = (t: number) =>
      h.page.locator("video").evaluate((v: HTMLVideoElement, t) => void (v.currentTime = t), t)
    const screen = await visible(h.page)
    await bar.click()
    await expect.poll(screen).toContain("译:The river moves the old mill.")
    expect(new URL(asked.at(-1)!).searchParams.has("tlang")).toBe(false)
    // The next sentence is asked for before it is spoken, and no half sentence is ever sent.
    const sent = () => h.host.calls.flatMap((c) => c.texts)
    await expect.poll(sent).toContain("It never stops at night.")
    expect(sent()).not.toContain("The")
    // The rest of the film follows without playing it, eight lines to a request and each line once.
    await expect
      .poll(() => sent().filter((s) => s.startsWith("Much later")).length, { timeout: 25000 })
      .toBe(30)
    expect(new Set(sent()).size).toBe(sent().length)
    expect(h.host.calls.length).toBeLessThan(10)
    await seek(2.2)
    await expect.poll(screen).toContain("译:It never stops at night.")
    expect(await screen()).not.toContain("old mill")
    // YouTube resets a row's style when it scrolls up. The row must not come back under our caption.
    const native = h.page.locator(".ytp-caption-segment")
    await native.evaluate((n) => {
      n.setAttribute("style", "color: white")
      n.textContent += " river"
    })
    await expect(native).toHaveCSS("opacity", "0", { timeout: 500 })
    // An ad has its own clock, and CC off means no captions.
    const player = h.page.locator("#movie_player")
    await player.evaluate((n) => n.classList.add("ad-showing"))
    await expect.poll(screen).not.toContain("译:")
    await player.evaluate((n) => n.classList.remove("ad-showing"))
    await expect.poll(screen).toContain("译:It never")
    await h.page.locator(".ytp-subtitles-button").evaluate((n) => n.setAttribute("aria-pressed", "false"))
    await expect.poll(screen).not.toContain("译:")
    // Without a usable file the words on screen are translated, as on other sites.
    broken = true
    await h.page.goto("https://www.youtube.com/watch?v=two")
    await bar.click()
    await expect.poll(screen).toContain("译:The")
  } finally {
    await h.close(false)
  }
})
test("a rolling DOM caption settles before submission, even when many words arrive together", async () => {
  const h = await rig("/watch?kind=youtube")
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    await p.getByRole("switch", { name: "视频字幕" }).click()
    await h.page.locator(".ytp-caption-segment").evaluate(async (n) => {
      for (let i = 0; i < 25; i++) {
        n.textContent = "Word count " + i
        await new Promise(requestAnimationFrame)
      }
      n.textContent = "The last light fades."
    })
    const screen = await visible(h.page)
    await expect.poll(screen).toContain("最后一缕光渐渐消失。")
    expect(
      h.host.calls.flatMap((c) => c.texts).filter((s) => s.startsWith("Word count")).length,
    ).toBeLessThanOrEqual(1)
  } finally {
    await h.close()
  }
})
test("an ASR authentication failure clears the capture and reports a local error", async () => {
  const h = await rig("/watch?kind=bare")
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1", { speech: h.host.origin + "/v1/audio/transcriptions" })
    h.host.state.status = 401
    await p.getByRole("button", { name: "视频字幕", exact: true }).click()
    await p.getByRole("button", { name: "转写本页音频" }).click()
    await expect(p.getByRole("button", { name: "停止转写" })).toBeVisible()
    await h.page.locator("video").evaluate((video: HTMLVideoElement) => video.play())
    await expect
      .poll(() => h.worker.evaluate(() => chrome.offscreen.hasDocument()), { timeout: 13000 })
      .toBe(false)
    await expect(p.locator(".notice").first()).toContainText("API Key")
    expect(h.host.calls.map((c) => c.path)).toEqual(["/v1/audio/transcriptions"])
  } finally {
    await h.close()
  }
})

test("a long caption fits a narrow player after resizing and leaves room for its controls", async () => {
  const h = await rig("/watch?kind=youtube")
  try {
    await h.page.setViewportSize({ width: 390, height: 844 })
    await h.page
      .locator(".ytp-caption-segment")
      .evaluate(
        (el) =>
          (el.textContent =
            "An unusually long caption still needs to leave room for the controls below the picture. ".repeat(
              3,
            )),
      )
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    await p.getByRole("switch", { name: "视频字幕" }).click()
    const text = await visible(h.page)
    await expect.poll(text).toContain("译文")
    const session = await h.ctx.newCDPSession(h.page)
    for (const width of [390, 920, 320]) {
      await h.page.setViewportSize({ width, height: 820 })
      await h.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
      const snap = await session.send("DOMSnapshot.captureSnapshot", { computedStyles: ["display"] })
      const { nodes, layout } = snap.documents[0]
      const box = layout.nodeIndex.findIndex((i) =>
        nodes.attributes?.[i]
          ?.map((k) => snap.strings[k])
          .some((v) => v === "caption" || v === "caption long"),
      )
      expect(box).toBeGreaterThanOrEqual(0)
      const [x, y, w, height] = layout.bounds[box]
      const media = await h.page.locator("video").boundingBox()
      expect(media).not.toBeNull()
      expect(x).toBeGreaterThanOrEqual(media!.x - 1)
      expect(x + w).toBeLessThanOrEqual(media!.x + media!.width + 1)
      expect(y).toBeGreaterThanOrEqual(media!.y)
      expect(y + height).toBeLessThanOrEqual(media!.y + media!.height - 30)
    }
    await session.detach()
  } finally {
    await h.close()
  }
})
