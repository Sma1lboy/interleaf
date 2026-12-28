import { chromium, type Page, type BrowserContext } from "playwright"
import { resolve } from "node:path"
import { existsSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { openSamples } from "../demo/server"
import { useChinese } from "../tests/e2e/rig"

const check = process.argv.includes("--check")
if (check) process.env.PW_CHROMIUM_ATTACH_TO_OTHER = "1"
const dist = resolve("dist")
if (!existsSync("dist/manifest.json"))
  execFileSync(process.execPath, ["scripts/build.mjs"], { stdio: "inherit" })
if (!existsSync(".local/demo/journey.webm") || !existsSync(".local/demo/field-notes.pdf")) {
  console.log("正在准备本地试读材料…")
  execFileSync(process.execPath, ["scripts/prepare-demo.mjs"], { stdio: "inherit" })
}
const bin = resolve(
  ".local/cft-159/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
)
const site = await openSamples()
async function openPanel(ctx: BrowserContext, id: string, target: Page) {
  const dev = await ctx.browser()!.newBrowserCDPSession()
  try {
    const { targetInfos } = await dev.send("Target.getTargets", { filter: [{ type: "tab" }] })
    const item = targetInfos.find((t) => t.url === target.url())
    if (!item) throw Error("预览标签页不可用。")
    await dev.send("Extensions.triggerAction", { id, targetId: item.targetId })
  } finally {
    await dev.detach()
  }
}
let ctx: BrowserContext | undefined
try {
  const browser = (ctx = await chromium.launchPersistentContext("", {
    channel: "chromium",
    viewport: null,
    locale: "zh-CN",
    headless: check,
    executablePath: process.env.CFT_BIN || (existsSync(bin) ? bin : undefined),
    args: [
      "--disable-extensions-except=" + dist,
      "--load-extension=" + dist,
      "--window-size=1360,900",
      ...(check ? ["--disable-audio-output"] : []),
    ],
  }))
  const stop = () => void browser.close().catch(() => {})
  process.once("SIGINT", stop)
  process.once("SIGTERM", stop)
  process.once("SIGHUP", stop)
  const worker =
    browser.serviceWorkers()[0] || (await browser.waitForEvent("serviceworker", { timeout: 12000 }))
  await useChinese(browser, worker)
  const id = new URL(worker.url()).hostname
  const tab = browser.pages()[0]
  let opening = false
  await tab.exposeBinding("openTranslatePanel", async ({ page, frame }, action: string) => {
    if (opening || page !== tab || frame !== tab.mainFrame() || new URL(frame.url()).origin !== site.origin)
      return
    if (action !== "popup" && action !== "pdf") return
    opening = true
    try {
      const target = action === "pdf" ? await browser.newPage() : tab
      if (action === "pdf")
        await target.goto(site.origin + "/field-notes.pdf", { waitUntil: "domcontentloaded" })
      await target.bringToFront()
      await openPanel(browser, id, target)
    } finally {
      opening = false
    }
  })
  await tab.goto(site.origin)
  if (check) {
    const { verify } = await import("./preview-check")
    await verify(browser, tab, id, process.argv.includes("--free"))
  } else {
    console.log("试用浏览器已打开。点击右侧悬浮按钮，选择免费接口或保存自己的 API。")
    console.log("退出试用浏览器或在此窗口按 Ctrl+C 结束，本次填写的设置随之清除。")
    process.stdin.unref?.()
    await new Promise<void>((resolve) => browser.once("close", () => resolve()))
  }
} finally {
  await ctx?.close().catch(() => {})
  site.close()
}
