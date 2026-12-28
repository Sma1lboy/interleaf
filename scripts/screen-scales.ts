import { chromium, expect } from "@playwright/test"
import { configure, server, popup, shot, useChinese } from "../tests/e2e/rig"
import { resolve } from "node:path"
import { mkdirSync, writeFileSync } from "node:fs"
process.env.PW_CHROMIUM_ATTACH_TO_OTHER = "1"
const host = await server()
const ext = resolve(process.env.EXTENSION_PATH || "dist")
mkdirSync(".local/metrics", { recursive: true })
const rows = []
try {
  for (const scale of [1, 1.25, 1.5, 2, 3]) {
    const ctx = await chromium.launchPersistentContext("", {
      executablePath: process.env.CFT_BIN,
      channel: "chromium",
      headless: true,
      viewport: null,
      locale: "zh-CN",
      args: [
        "--disable-extensions-except=" + ext,
        "--load-extension=" + ext,
        "--force-device-scale-factor=" + scale,
        "--screen-info={" +
          Math.round(1440 * scale) +
          "x" +
          Math.round(960 * scale) +
          " devicePixelRatio=" +
          scale +
          "}",
        "--window-size=1440,920",
        "--disable-audio-output",
      ],
    })
    try {
      const page = ctx.pages()[0]
      await page.goto(host.origin)
      const worker = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"))
      await useChinese(ctx, worker)
      await page.bringToFront()
      const p = await popup(ctx, worker, page)
      await configure(p, host.origin + "/v1")
      await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
      const popupSize = await p.evaluate(() => [
        devicePixelRatio,
        innerWidth,
        innerHeight,
        document.documentElement.scrollWidth,
        document.body.scrollHeight,
        screen.width,
        screen.height,
      ])
      expect(popupSize[0]).toBe(scale)
      expect(popupSize[5]).toBe(1440)
      expect(popupSize[6]).toBe(960)
      expect(popupSize[3]).toBeLessThanOrEqual(popupSize[1] + 1)
      expect(popupSize[4]).toBeLessThanOrEqual(600)
      expect(popupSize[4]).toBeLessThanOrEqual(popupSize[2] + 1)
      await p.locator(".translate-action").click()
      await expect(page.locator("[data-rove-translate=line]")).toHaveCount(6)
      await expect(p.locator(".status")).toContainText("6 段")
      await shot(p, "retina-popup-" + scale)
      await p.locator(".translate-action").click()
      await expect(page.locator("[data-rove-translate=line]")).toHaveCount(0)
      const waiting = ctx.waitForEvent("page")
      await p.getByRole("button", { name: "双页 PDF" }).click()
      const v = await waiting
      await v.locator(".empty").waitFor()
      await v
        .locator("#file")
        .setInputFiles({ name: "scale.pdf", mimeType: "application/pdf", buffer: host.pdf })
      await expect(v.locator('[data-n="1"]')).toHaveAttribute("data-translated", /[1-9]/, { timeout: 18000 })
      await v.getByLabel("放大").click()
      await expect(v.locator(".zoom")).toHaveText("115%")
      await v.locator(".zoom").click()
      const dims = await v.evaluate(() => {
        const a = document.querySelector(".sheet.left")!.getBoundingClientRect()
        const b = document.querySelector(".sheet.right")!.getBoundingClientRect()
        return {
          scale: devicePixelRatio,
          width: innerWidth,
          excess: document.documentElement.scrollWidth - innerWidth,
          y: Math.abs(a.y - b.y),
          height: Math.abs(a.height - b.height),
          clip: document.querySelectorAll(".text-block.clipped").length,
        }
      })
      expect(dims.clip).toBe(0)
      expect(dims.y).toBeLessThanOrEqual(0.5)
      expect(dims.height).toBeLessThanOrEqual(0.5)
      expect(dims.excess).toBeLessThanOrEqual(0)
      const row = { scale, popupSize, dims }
      rows.push(row)
      console.log(JSON.stringify(row))
    } finally {
      await ctx.close()
    }
  }
} finally {
  host.close()
  writeFileSync(".local/metrics/scales.json", JSON.stringify(rows, null, 2))
}
