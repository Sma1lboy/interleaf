import { chromium, expect } from "@playwright/test"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { unzipSync } from "fflate"
import { readFileSync, mkdirSync } from "node:fs"

const browser = await chromium.launch({
  headless: true,
  channel: "chromium",
  executablePath: process.env.CFT_BIN || undefined,
})
const publicURL = "https://personal.sma1lboy.me/s/rove-translate"
const remote = process.argv.includes("--public")
const out = remote ? ".local/guide-public/" : ".local/guide/"
mkdirSync(out, { recursive: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 930 }, acceptDownloads: true })
  const errors: string[] = []
  const hosting = new Set<string>()
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("request", (r) => {
    if (!/^https?:/.test(r.url())) return
    const u = new URL(r.url())
    // The server adds its notes toolbar and Cloudflare's RUM script to the online copy.
    // Neither resource is present in the packaged, offline review.
    const reviewHost =
      u.origin === new URL(publicURL).origin &&
      (u.pathname === "/s/rove-translate" ||
        /^\/share\/[\da-f]+\/notes$/.test(u.pathname) ||
        u.pathname === "/cdn-cgi/rum")
    const beacon =
      r.resourceType() === "script" &&
      u.origin === "https://static.cloudflareinsights.com" &&
      u.pathname.startsWith("/beacon.min.js/")
    if (remote && (reviewHost || beacon)) hosting.add(u.origin)
    else errors.push("unexpected network request to " + u.origin)
  })
  const result = await page.goto(remote ? publicURL : pathToFileURL(resolve("artifacts/preview.html")).href)
  expect(result?.status()).toBe(200)
  if (remote) await expect(page.locator("#bs-top")).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const screens = page.locator("[data-picture]")
  await expect(screens).toHaveCount(43)
  const checkPhotos = async () =>
    page.evaluate(async () => {
      const images = [...document.querySelectorAll<HTMLImageElement>("img[src]")]
      await Promise.all(images.map((i) => i.decode()))
      return images.every((i) => i.naturalWidth > 0 && i.naturalHeight > 0)
    })
  expect(await checkPhotos()).toBe(true)
  await page.screenshot({ path: out + "first.png" })
  await page.locator("#pages").click()
  await page.screenshot({ path: out + "all.png" })
  await screens.first().click()
  const titles = new Set()
  for (let i = 0; i < 43; i++) {
    await page.locator("#rt-frame img").evaluate((img: HTMLImageElement) => img.decode())
    titles.add(await page.locator("#rt-caption").innerText())
    await page.keyboard.press("ArrowRight")
  }
  expect(titles.size).toBe(43)
  await page.keyboard.press("Escape")
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width > 740 ? 930 : 844 })
    await page.locator("#screens").click()
    await page.locator("[data-scene='0']").click()
    if (width === 390) await page.screenshot({ path: out + "mobile.png", fullPage: true })
    await page.locator("#toggle-page").click()
    await expect(page.locator("#before")).toHaveAttribute("aria-pressed", "true")
    await page.locator("#toggle-page").click()
    await expect(page.locator("#after")).toHaveAttribute("aria-pressed", "true")
    if (width > 740) {
      await page.locator("#hide-rail").click()
      await expect(page.locator("#rt-rail")).toBeHidden()
      await page.locator("#restore-rail").click()
      await expect(page.locator("#rt-rail")).toBeVisible()
    }
    await page.locator("#free").click()
    for (const b of await page.locator("[data-source]").all()) {
      await b.click()
      await expect(b).toHaveAttribute("aria-pressed", "true")
      await page.locator("#popup").evaluate((img: HTMLImageElement) => img.decode())
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
    await page.locator("[data-source=google]").click()
    await page.locator("#hit-custom").click()
    await page.locator("#hit-free").click()
    await page.locator("#see-all").click()
    for (const btn of await page.locator("[data-filter]").all()) {
      await btn.click()
      expect(await page.locator("[data-group]:visible").count()).toBe(
        (await btn.getAttribute("data-filter")) === "all" ? 8 : 1,
      )
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
    await page.locator("[data-filter=all]").click()
    await page.locator("#theme").click()
    expect(await checkPhotos()).toBe(true)
    await page.locator("#theme").click()
    await page.locator("#screens").click()
    for (const b of await page.locator(".chooser button").all()) {
      await b.click()
      await page.evaluate(async () => {
        await Promise.all(
          [...document.querySelectorAll<HTMLImageElement>(".current img")].map((img) => img.decode()),
        )
      })
      await expect(b).toHaveAttribute("aria-pressed", "true")
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
    await page.locator(".chooser button").first().click()
    await page.locator("#before").click()
    await page.locator("#after").click()
    await page.locator("#config").click()
    await page.locator("#action").click()
    await page.locator("#zoom").click()
    await expect(page.locator("dialog")).toBeVisible()
    await page.keyboard.press("Escape")
    await page.screenshot({ path: out + "ui-" + width + ".png", fullPage: true })
    await page.locator("#assets").click()
    await expect(page.locator(".symbol")).toHaveCount(25)
    await page.locator("#theme").click()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: out + "assets-" + width + ".png", fullPage: true })
    await page.locator("#theme").click()
  }
  const zip = page.waitForEvent("download")
  await page.locator("a.download").click()
  const file = await zip
  const files = unzipSync(readFileSync(await file.path()))
  expect(Object.keys(files).filter((name) => name.startsWith("svg/")).length).toBe(25)
  expect(Object.keys(files).filter((name) => name.startsWith("png/")).length).toBe(7)
  const svg = page.waitForEvent("download")
  await page.locator(".symbol").first().click()
  expect((await svg).suggestedFilename()).toBe("parallel.svg")
  expect(errors).toEqual([])
  if (remote) console.log("Hosting resources", Array.from(hosting))
  console.log(
    remote ? "Public review" : "Offline gallery",
    "43 screens, 6 scenes × 5 widths, free selector, floating button, zoom, themes and downloads verified.",
  )
} finally {
  await browser.close()
}
