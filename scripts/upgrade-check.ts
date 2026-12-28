import { chromium, expect } from "@playwright/test"
import { mkdtempSync, cpSync, rmSync, readFileSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { resolve, join, dirname, sep } from "node:path"
import { unzipSync } from "fflate"
import { server, popup, configure } from "../tests/e2e/rig"
import { floatControls } from "../tests/e2e/float-controls"
import type { Settings } from "../src/core/model"

const root = mkdtempSync(join(tmpdir(), "rove-upgrade-"))
const path = join(root, "extension")
const profile = join(root, "profile")
const host = await server()
const oldArchive = process.argv[2] || "artifacts/rove-translate-0.1.0.zip"
const release = resolve(process.env.EXTENSION_PATH || "dist")
const newVersion = JSON.parse(readFileSync(join(release, "manifest.json"), "utf8")).version
process.env.PW_CHROMIUM_ATTACH_TO_OTHER = "1"
let extensionID = ""
async function visit(phase: "install" | "upgrade" | "restart") {
  const ctx = await chromium.launchPersistentContext(profile, {
    headless: true,
    locale: "zh-CN",
    channel: "chromium",
    executablePath: process.env.CFT_BIN || undefined,
    viewport: null,
    args: ["--load-extension=" + path, "--disable-extensions-except=" + path, "--disable-audio-output"],
  })
  ctx.setDefaultTimeout(10000)
  try {
    const tab = ctx.pages()[0] || (await ctx.newPage())
    if (phase === "upgrade") {
      await tab.goto("chrome://extensions/")
      const dev = tab.locator("extensions-toolbar #devMode")
      if (!(await dev.evaluate((el) => el.hasAttribute("checked")))) await dev.click()
      await expect(dev).toHaveJSProperty("checked", true)
      const item = tab.locator('extensions-item[id="' + extensionID + '"]')
      await expect(item).toBeVisible()
      await item.locator("#dev-reload-button").click()
      await expect(item.locator("#enableToggle")).toHaveJSProperty("checked", true)
      await expect(item.locator("#dev-reload-button")).toBeVisible()
      await expect.poll(() => ctx.serviceWorkers().length).toBeGreaterThan(0)
    }
    await tab.goto(host.origin + "/")
    const sw = ctx.serviceWorkers().at(-1) || (await ctx.waitForEvent("serviceworker"))
    const id = new URL(sw.url()).hostname
    const version = await sw.evaluate(() => chrome.runtime.getManifest().version)
    const p = await popup(ctx, sw, tab)
    if (phase === "install") {
      extensionID = id
      expect(version).toBe("0.1.0")
      await configure(p, host.origin + "/v1", { key: "demo-upgrade-key", model: "demo-upgrade-model" })
      await p.getByRole("switch", { name: "输入框翻译" }).click()
      await expect
        .poll(() =>
          sw.evaluate(
            async () => ((await chrome.storage.local.get("settings")).settings as Settings).prefs.input,
          ),
        )
        .toBe(false)
      expect(
        await sw.evaluate(
          async () => ((await chrome.storage.local.get("settings")).settings as Settings).prefs.floating,
        ),
      ).toBeUndefined()
    } else {
      expect(version).toBe(newVersion)
      expect(id).toBe(extensionID)
      await expect(p.getByRole("switch", { name: "输入框翻译" })).toHaveAttribute("aria-checked", "false")
      if (phase === "upgrade") {
        await expect(p.locator(".status")).toContainText("demo-upgrade-model")
        await p.close()
        await tab.bringToFront()
        const f = await floatControls(tab)
        await f.click()
        await expect(tab.locator("[data-rove-translate=line]")).toHaveCount(6)
        expect(host.calls[0]?.auth).toBe("Bearer demo-upgrade-key")
        await f.click()
        await expect(tab.locator("[data-rove-translate=line]")).toHaveCount(0)
        const q = await popup(ctx, sw, tab)
        await q.getByRole("button", { name: "设置", exact: true }).click()
        await q.getByRole("button", { name: "免费接口" }).click()
        await q.getByRole("radio", { name: "MyMemory" }).check()
        await q.getByRole("button", { name: "保存", exact: true }).click()
        await expect(q.locator(".status")).toContainText("MyMemory")
        await q.close()
        await f.click("隐藏悬浮按钮")
        await f.click("在本站隐藏")
        await expect(tab.locator("[data-rove-translate=float]")).toHaveCount(0)
      } else {
        await expect(p.locator(".status")).toContainText("MyMemory")
        await p.getByRole("button", { name: "在本站显示悬浮按钮" }).click()
        await expect(tab.locator("[data-rove-translate=float]")).toHaveCount(1)
        await p.getByRole("button", { name: "设置", exact: true }).click()
        await p.getByRole("button", { name: "我的 API" }).click()
        await expect(p.getByLabel("API Endpoint", { exact: true })).toHaveValue(host.origin + "/v1")
        await expect(p.getByLabel("API Key", { exact: true })).toHaveValue("demo-upgrade-key")
        await expect(p.getByLabel("模型", { exact: true })).toHaveValue("demo-upgrade-model")
        await p.getByRole("button", { name: "保存", exact: true }).click()
        await expect(p.locator(".status")).toContainText("demo-upgrade-model")
      }
    }
    console.log(phase, version, ctx.browser()?.version(), "passed")
  } finally {
    await ctx.close()
  }
}
try {
  const old = unzipSync(readFileSync(oldArchive))
  for (const [name, content] of Object.entries(old)) {
    const dest = resolve(path, name)
    if (!dest.startsWith(path + sep)) throw Error("unsafe archive path")
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, content)
  }
  await visit("install")
  rmSync(path, { recursive: true })
  cpSync(release, path, { recursive: true })
  await visit("upgrade")
  await visit("restart")
} finally {
  host.close()
  rmSync(root, { recursive: true, force: true })
}
