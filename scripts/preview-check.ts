import { expect, type Page, type BrowserContext } from "@playwright/test"
import { mkdirSync } from "node:fs"
import { localService } from "../src/core/model"
export async function verify(ctx: BrowserContext, tab: Page, id: string, free = false) {
  const folder = ".local/demo-shots/"
  mkdirSync(folder, { recursive: true })
  const logs: string[] = []
  ctx.on("weberror", (e) => logs.push(e.error().message))
  const shot = async (page: Page, name: string) => {
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.allSettled(
        document
          .getAnimations()
          .filter((m) => m.effect?.getTiming().iterations !== Infinity)
          .map((m) => m.finished),
      )
    })
    await (page.url().endsWith("/popup.html") ? page.locator("body") : page).screenshot({
      path: folder + name + ".png",
      animations: "disabled",
    })
  }
  async function panel(button = "#open") {
    const popup = ctx.waitForEvent("page", {
      timeout: 12000,
      predicate: async (p: Page) => {
        return p.waitForURL("chrome-extension://" + id + "/popup.html", { timeout: 2400 }).then(
          () => true,
          () => false,
        )
      },
    })
    await tab.locator(button).click()
    const p = await popup
    await p.locator(".header").waitFor()
    return p
  }
  await tab.setViewportSize({ width: 1360, height: 875 })
  await shot(tab, "sample")
  let p = await panel()
  await shot(p, "setup")
  if (free) {
    await p.getByRole("button", { name: "免费接口", exact: true }).click()
    await p.getByRole("radio", { name: "Google", exact: true }).check()
  } else {
    await p.getByLabel("API Endpoint").fill(localService.url)
    await p.getByLabel("模型", { exact: true }).fill(localService.model)
  }
  await p.getByRole("button", { name: "保存", exact: true }).click()
  await expect(p.locator(".tools")).toBeVisible()
  if (free) await expect(p.locator(".status")).toContainText("Google")
  await shot(p, "main")
  await p.locator(".translate-action").click()
  await expect(tab.locator("article h1 [data-rove-translate=line]")).toHaveText(/[\u4e00-\u9fff]/, {
    timeout: 30000,
  })
  await expect(tab.locator("article p [data-rove-translate=line]").first()).toBeAttached({ timeout: 30000 })
  await expect(p.locator(".status")).toContainText(/[1-9]\d* 段/, { timeout: 15000 })
  await shot(tab, "sample-translated")
  await shot(p, "page-active")
  await p.locator(".translate-action").click()
  await expect(tab.locator("[data-rove-translate=line]")).toHaveCount(0)
  await p.close()
  await tab.locator("[data-tab=input]").click()
  const message = tab.locator("textarea")
  await expect(message).toBeFocused()
  for (let i = 0; i < 3; i++) await message.press("Space")
  await expect(message).toHaveValue(/train/i, { timeout: 30000 })
  await shot(tab, "input")
  await tab.locator("[data-tab=video]").click()
  await tab.locator("video").evaluate((v: HTMLVideoElement) => {
    v.currentTime = 2
  })
  p = await panel()
  await p.getByRole("switch", { name: "视频字幕" }).click()
  const cdp = await ctx.newCDPSession(tab)
  await expect
    .poll(
      async () => {
        const tree = await cdp.send("Accessibility.getFullAXTree")
        return tree.nodes.some(
          (n) => n.role?.value === "StaticText" && /列车|火车|日出/.test(n.name?.value || ""),
        )
      },
      { timeout: 30000 },
    )
    .toBe(true)
  await shot(tab, "film")
  await shot(p, "cc-active")
  await p.getByRole("switch", { name: "视频字幕" }).click()
  await p.close()
  await tab.locator("[data-tab=pdf]").click()
  await shot(tab, "document")
  p = await panel("#pdf")
  await expect(p.locator(".translate-action")).toContainText("对照翻译 PDF")
  await shot(p, "pdf-popup")
  const target = ctx.waitForEvent("page")
  await p.locator(".translate-action").click()
  const view = await target
  await view.waitForURL(/pdf\.html/)
  await view.setViewportSize({ width: 1360, height: 950 })
  await expect(view.locator('[data-n="1"]')).toHaveAttribute("data-translated", /[1-9]/, { timeout: 40000 })
  await shot(view, "pdf")
  await tab.setViewportSize({ width: 390, height: 844 })
  await tab.bringToFront()
  for (const mode of ["read", "input", "pdf", "video"]) {
    await tab.locator("[data-tab=" + mode + "]").click()
    await tab.locator("[data-page=" + mode + "]").waitFor()
    expect(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await shot(tab, mode + "-narrow")
  }
  expect(logs).toEqual([])
  console.log(
    "Preview verified through the toolbar, input shortcut, subtitle toggle and PDF viewer.",
    free ? "Google" : "Custom API",
    ctx.browser()?.version(),
  )
}
