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
const out = ".local/guide/"
mkdirSync(out, { recursive: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 930 }, acceptDownloads: true })
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("request", (r) => {
    if (/^https?:/.test(r.url())) errors.push("network")
  })
  await page.goto(pathToFileURL(resolve("artifacts/preview.html")).href)
  await page.evaluate(() => document.fonts.ready)
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width > 740 ? 930 : 844 })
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
  console.log("Offline design gallery: 6 views × 5 widths, theme switch, zoom and both downloads verified.")
} finally {
  await browser.close()
}
