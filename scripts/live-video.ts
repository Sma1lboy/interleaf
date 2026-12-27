import { expect } from "@playwright/test"
import { mkdirSync, writeFileSync } from "node:fs"
import { floatControls } from "../tests/e2e/float-controls"
import { rig } from "../tests/e2e/rig"

// Explicit opt-in. Opens the real YouTube page of Sintel (Blender Foundation, CC BY 3.0) in a clean profile,
// imports the film's official subtitles and translates them live through Google's web API.
// YouTube returns an empty subtitle file to signed-out automated browsers, so its own CC cannot be used here.
// First: curl -o .local/promo/sintel_en.srt https://durian.blender.org/wp-content/content/subtitles/sintel_en.srt
const out = ".local/promo"
mkdirSync(out, { recursive: true })
const cues: [number, string][] = [
  [108.6, "This blade has a dark past."],
  [119.5, "You're a fool for traveling alone"],
]
async function capture(colorScheme: "light" | "dark") {
  const h = await rig()
  const t = h.page
  try {
    h.ctx.on("page", (p) => void p.emulateMedia({ colorScheme }).catch(() => {}))
    await t.emulateMedia({ colorScheme })
    let p = await h.open()
    await p.getByRole("button", { name: "免费接口", exact: true }).click()
    await p.getByRole("radio", { name: "Google", exact: true }).check()
    await p.getByRole("button", { name: "保存", exact: true }).click()
    await p.locator(".tools").waitFor()
    await p.close()
    const c = await h.ctx.newCDPSession(t)
    const metrics = { width: 1440, height: 810, deviceScaleFactor: 2, mobile: false }
    await c.send("Emulation.setDeviceMetricsOverride", metrics)
    const f = await floatControls(t)
    // The overlay lives in a closed shadow root. Read it from the browser's own snapshot.
    const caption = async () => {
      const { documents, strings } = await c.send("DOMSnapshot.captureSnapshot", { computedStyles: [] })
      const { nodes } = documents[0]
      const cls = (i: number) => {
        const list = nodes.attributes?.[i] ?? []
        const at = list.findIndex((v, k) => k % 2 === 0 && strings[v] === "class")
        return at < 0 ? "" : strings[list[at + 1]]
      }
      const parent = nodes.parentIndex!
      const read = (name: string) =>
        parent
          .flatMap((up, i) =>
            up >= 0 && cls(up) === name && /^caption( long)?$/.test(cls(parent[up]))
              ? [strings[nodes.nodeValue![i]] ?? ""]
              : [],
          )
          .join("")
      return { source: read("source"), target: read("target") }
    }
    const shoot = async (name: string) => {
      const box = (await t.locator("#movie_player").boundingBox())!
      for (const [suffix, clip] of [
        ["", undefined],
        ["-player", { ...box, scale: 1 }],
      ] as const) {
        const { data } = await c.send("Page.captureScreenshot", { format: "png", clip })
        writeFileSync(`${out}/${name}${suffix}-${colorScheme}.png`, Buffer.from(data, "base64"))
      }
    }
    await t.goto("https://www.youtube.com/watch?v=eRsGyueVLvQ&t=100s")
    const video = t.locator("video.html5-main-video")
    const ad = () => t.locator("#movie_player.ad-showing").count()
    for (let quiet = 0; quiet < 3;) {
      const ready = !(await ad()) && (await video.evaluate((v: HTMLVideoElement) => v.readyState)) > 2
      quiet = ready ? quiet + 1 : 0
      await t
        .locator(".ytp-skip-ad-button, .ytp-ad-skip-button-modern")
        .first()
        .click({ timeout: 300 })
        .catch(() => {})
      await t.waitForTimeout(900)
    }
    await t
      .getByRole("button", { name: "不用了，谢谢" })
      .click({ timeout: 1500 })
      .catch(() => {})
    await t.evaluate(() =>
      (document.querySelector("#movie_player") as any)?.setPlaybackQualityRange?.("hd1080"),
    )
    // Theatre mode keeps other people's thumbnails out of the frame.
    if (!(await t.locator("ytd-watch-flexy[theater]").count())) await t.keyboard.press("t")
    await expect(t.locator("ytd-watch-flexy[theater]")).toHaveCount(1)
    p = await h.open()
    await p.getByRole("button", { name: "视频字幕", exact: true }).click()
    await p.locator("input[type=file]").setInputFiles(out + "/sintel_en.srt")
    await expect(p.locator(".tools")).toContainText("sintel_en.srt")
    await p.locator("body").screenshot({ path: `${out}/youtube-popup-${colorScheme}.png` })
    await p.close()
    await t.bringToFront()
    await c.send("Emulation.setDeviceMetricsOverride", metrics)
    let failed = 0
    await t.waitForTimeout(4000)
    for (const [i, [at, source]] of cues.entries()) {
      await video.evaluate(async (v: HTMLVideoElement, at) => {
        v.currentTime = at
        // Hold the frame: the caption, not the clock, is what we wait for.
        v.pause()
      }, at)
      const start = Date.now()
      try {
        await expect
          .poll(
            async () => {
              const now = await caption()
              return now.source.includes(source) && /\p{Script=Han}/u.test(now.target)
            },
            { timeout: 9000, intervals: [60] },
          )
          .toBe(true)
        const ms = Date.now() - start
        await video.evaluate((v: HTMLVideoElement) => v.readyState > 2 && v.pause())
        await t.mouse.move(700, 805)
        // Let the player controls fade and any rate-limit message leave.
        await t.waitForTimeout(3600)
        await expect.poll(async () => (await f.visible()).includes("接口限流"), { timeout: 9000 }).toBe(false)
        console.log(colorScheme, at, ms + " ms", JSON.stringify(await caption()))
        await shoot(`youtube-${i + 1}`)
        if (i === 0) {
          await f.hover()
          await t.waitForTimeout(500)
          await shoot("youtube-dock")
          await t.mouse.move(700, 805)
          await t.waitForTimeout(400)
        }
      } catch (e) {
        failed++
        console.log(colorScheme, at, "FAILED", String(e).slice(0, 120), JSON.stringify(await caption()))
        await shoot("failed-" + (i + 1))
      }
    }
    if (failed) process.exitCode = 1
  } finally {
    await h.close(false)
  }
}
// Google answers about two requests from an automated browser before it returns 429, so only two lines are photographed.
// Usage: npm run live:video -- [light|dark]
const only = process.argv[2]
for (const scheme of ["light", "dark"] as const) if (!only || only === scheme) await capture(scheme)
