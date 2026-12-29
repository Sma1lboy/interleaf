import { chromium, expect, type BrowserContext, type Page, type Worker } from "@playwright/test"
import { createServer, type ServerResponse } from "node:http"
import { resolve } from "node:path"
import { once } from "node:events"
import { mkdirSync } from "node:fs"
import {
  createPDF,
  complexHTML,
  html,
  inputHTML,
  readerHTML,
  translate,
  videoFile,
  vtt,
  watchHTML,
} from "./sample"
import type { Settings } from "../../src/core/model"

interface Call {
  path: string
  texts: string[]
  auth?: string
  target?: string
  time: number
  length: number
}
export async function server(voice = false) {
  const pdf = await createPDF()
  const video = videoFile(voice)
  const calls: Call[] = []
  const state = {
    delay: 0,
    status: 200,
    format: "normal",
    custom: undefined as ((s: string) => string) | undefined,
  }
  const pages = new Map<string, string>()
  let origin = ""
  const response = (res: ServerResponse, data: string | Buffer, type: string) => {
    res.setHeader("Content-Type", type)
    res.setHeader("Content-Length", Buffer.byteLength(data))
    res.end(data)
  }
  const app = createServer(async (req, res) => {
    const url = new URL(req.url || "/", origin)
    const path = url.pathname
    if (req.method === "POST") {
      const chunks: Buffer[] = []
      for await (const c of req) chunks.push(c)
      const content = Buffer.concat(chunks)
      let texts: string[] = []
      let image = false
      let target: string | undefined
      if (!path.endsWith("transcriptions")) {
        const data = JSON.parse(content.toString())
        target = data.target_lang
        const prompt = data.input ?? data.messages?.at(-1)?.content
        image = Array.isArray(prompt)
        if (!image) texts = data.text_list ?? (data.text ? [data.text] : JSON.parse(prompt))
      }
      calls.push({
        path,
        texts,
        target,
        auth: req.headers.authorization,
        time: Date.now(),
        length: content.length,
      })
      if (state.delay) await new Promise((r) => setTimeout(r, state.delay))
      const strings = texts.map(state.custom ?? translate)
      const output =
        state.format === "invalid"
          ? "[]"
          : JSON.stringify(
              image
                ? [
                    ["The morning train", "清晨的列车"],
                    ["All the windows were open.", "所有的窗户都开着。"],
                  ]
                : strings,
            )
      res.statusCode = state.status
      if (path.endsWith("transcriptions"))
        return response(
          res,
          JSON.stringify({ text: "The early train crosses the river at sunrise." }),
          "application/json",
        )
      if (path.endsWith("responses"))
        return response(
          res,
          JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: output }] }] }),
          "application/json",
        )
      if (path.endsWith("messages"))
        return response(
          res,
          JSON.stringify({ content: [{ type: "text", text: output }] }),
          "application/json",
        )
      if (path === "/list")
        return response(
          res,
          JSON.stringify({ translations: strings.map((text) => ({ text })) }),
          "application/json",
        )
      if (path === "/deeplx") return response(res, JSON.stringify({ data: strings[0] }), "application/json")
      return response(
        res,
        JSON.stringify({ choices: [{ message: { content: output } }] }),
        "application/json",
      )
    }
    if (path === "/movie.webm") {
      res.setHeader("Accept-Ranges", "bytes")
      if (req.headers.range) {
        const start = Number(req.headers.range.replace(/bytes=(\d+)-.*/, "$1"))
        res.statusCode = 206
        res.setHeader("Content-Range", "bytes " + start + "-" + (video.length - 1) + "/" + video.length)
        return response(res, video.subarray(start), "video/webm")
      }
      return response(res, video, "video/webm")
    }
    if (path === "/captions.vtt") return response(res, vtt, "text/vtt")
    if (path === "/field-notes.pdf" || path === "/pdf/article-1" || path === "/pdf")
      return response(res, pdf, "application/pdf")
    if (path === "/locked")
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; script-src 'none'; style-src 'self'; object-src 'none'; require-trusted-types-for 'script'",
      )
    const body =
      pages.get(path) ??
      (path === "/input"
        ? inputHTML
        : path === "/watch"
          ? watchHTML(url.searchParams.get("kind") ?? "native")
          : path === "/complex"
            ? complexHTML
            : path === "/embed"
              ? html(
                  '<iframe width="800" height="620" src="' +
                    origin.replace("127.0.0.1", "localhost") +
                    '/watch?kind=youtube"></iframe>',
                )
              : readerHTML)
    response(res, body, "text/html; charset=utf-8")
  })
  app.listen(0, "127.0.0.1")
  await once(app, "listening")
  const addr = app.address()
  if (!addr || typeof addr === "string") throw Error("listen")
  origin = "http://127.0.0.1:" + addr.port
  return {
    calls,
    state,
    pages,
    origin,
    pdf,
    close() {
      app.closeAllConnections()
      app.close()
    },
  }
}
// Playwright's locale stops reaching chrome.i18n once the page that carried it closes, so Chinese tests save the choice.
export async function useChinese(ctx: BrowserContext, worker: Worker) {
  const p = await ctx.newPage()
  await p.goto(worker.url().replace("worker.js", "settings.html"))
  await p.evaluate(async () => {
    const { value } = await chrome.runtime.sendMessage({ kind: "settings" })
    const res = await chrome.runtime.sendMessage({ kind: "prefs", prefs: { ...value.prefs, locale: "zh" } })
    if (!res.ok) throw Error(res.error)
  })
  await p.close()
}
export async function browser(size = { width: 1240, height: 820 }, locale = "zh-CN") {
  process.env.PW_CHROMIUM_ATTACH_TO_OTHER = "1"
  const path = resolve(process.env.EXTENSION_PATH || "dist")
  const ctx = await chromium.launchPersistentContext("", {
    channel: "chromium",
    executablePath: process.env.CFT_BIN || undefined,
    headless: true,
    viewport: null,
    locale,
    ignoreDefaultArgs: ["--mute-audio"],
    args: [
      "--disable-audio-output",
      "--disable-extensions-except=" + path,
      "--load-extension=" + path,
      "--window-size=" + size.width + "," + size.height,
      "--autoplay-policy=no-user-gesture-required",
    ],
  })
  ctx.setDefaultTimeout(9500)
  const errors: string[] = []
  ctx.on("weberror", (e) => errors.push(e.error().message))
  ctx.on("console", (m) => {
    if (m.type() === "error" && m.location().url?.startsWith("chrome-extension://"))
      errors.push(m.text().slice(0, 300))
  })
  const worker = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"))
  const base = worker.url().replace(/\/worker\.js$/, "")
  if (locale === "zh-CN") await useChinese(ctx, worker)
  const page = ctx.pages()[0]
  await page.setViewportSize(size)
  return { ctx, worker, page, base, errors }
}
export async function popup(ctx: BrowserContext, worker: Worker, target: Page) {
  const old = ctx.pages().find((p) => p.url().endsWith("/popup.html") && !p.isClosed())
  if (old) return old
  const getting = ctx.waitForEvent("page")
  const cdp = await ctx.browser()!.newBrowserCDPSession()
  const { targetInfos } = await cdp.send("Target.getTargets", { filter: [{ type: "tab" }] })
  const id = new URL(worker.url()).hostname
  const targetId = targetInfos.find((t) => t.url === target.url())?.targetId
  if (!targetId) throw Error("missing test tab")
  try {
    await cdp.send("Extensions.triggerAction", { id, targetId })
  } finally {
    await cdp.detach()
  }
  const page = await getting
  await page.waitForURL("**/popup.html")
  await page.locator(".header").waitFor()
  await page.evaluate(() => document.fonts.ready)
  return page
}
export async function configure(
  p: Page,
  origin: string,
  options: { speech?: string; model?: string; key?: string; protocol?: string } = {},
) {
  if (await p.locator(".tools").count()) await p.getByRole("button", { name: "设置", exact: true }).click()
  await p.getByRole("button", { name: "我的 API", exact: true }).click()
  if (options.protocol) await p.getByLabel("接口协议").selectOption(options.protocol)
  await p.getByLabel("API Endpoint", { exact: true }).fill(origin)
  if (!options.protocol || options.protocol === "chat")
    await p.getByLabel("模型", { exact: true }).fill(options.model || "test-model")
  if (options.key) await p.getByLabel("API Key", { exact: true }).fill(options.key)
  if (options.speech) {
    await p.locator("summary").first().click()
    await p.getByLabel("转写地址", { exact: true }).fill(options.speech)
  }
  await p.getByRole("button", { name: "保存", exact: true }).click()
  await expect(p.locator(".tools")).toBeVisible()
  await expect(p.locator(".translate-action")).toBeEnabled()
}
export async function rig(path = "/", voice = false, locale = "zh-CN") {
  const host = await server(voice)
  const b = await browser(undefined, locale)
  const { ctx, worker, page, base, errors } = b
  const open = () => popup(ctx, worker, page)
  const goto = async (path: string) => {
    const prev = ctx.pages().find((p) => p.url().endsWith("popup.html"))
    if (prev) await prev.close().catch(() => {})
    await page.bringToFront()
    await page.goto(host.origin + path)
  }
  try {
    await goto(path)
  } catch (e) {
    await ctx.close()
    host.close()
    throw e
  }
  return {
    ...b,
    host,
    open,
    goto,
    base,
    async saved() {
      return worker.evaluate(async () => (await chrome.storage.local.get("settings")).settings as Settings)
    },
    async close(check = true) {
      try {
        await ctx.close()
      } finally {
        host.close()
      }
      if (check) expect(errors).toEqual([])
    },
  }
}
export async function shot(page: Page, name: string, folder = ".local/shots") {
  mkdirSync(folder, { recursive: true })
  const subject = page.url().endsWith("/popup.html") ? page.locator("body") : page
  await page.evaluate(() => document.fonts.ready)
  await subject.screenshot({ path: folder + "/" + name + ".png", animations: "disabled" })
}
export type Rig = Awaited<ReturnType<typeof rig>>
