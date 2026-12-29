import { test, expect, type Page } from "@playwright/test"
import axe from "axe-core"
import { rig, configure, shot, type Rig } from "./rig"
import { freeSources, type FreeSource } from "../../src/core/free"
import { words, html } from "./sample"
import { floatControls } from "./float-controls"

type Log = {
  url: string
  body: string
  headers: Record<string, string>
  credentials?: string
  redirect?: string
  referrer?: string
}
type State = { log: Log[]; mode: "ok" | "quota" | "limited" | "offline" | "malformed" }
type TestWorker = typeof globalThis & { fixture: State }
const btn = (p: Page, name: string) => p.getByRole("button", { name, exact: true })
const out = "[data-rove-translate=line]"

// Keep CI deterministic and offline. The separate live check exercises the real remote destinations.
async function mock(h: Rig) {
  await h.worker.evaluate(
    ({ origin, dictionary }) => {
      const state: State = { log: [], mode: "ok" }
      ;(globalThis as TestWorker).fixture = state
      const original = fetch.bind(globalThis)
      globalThis.fetch = async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input))
        if (url.origin === origin) return original(input, init)
        const body = String(init?.body ?? "")
        const headers = Object.fromEntries(new Headers(init?.headers).entries())
        state.log.push({
          url: url.href,
          body,
          headers,
          credentials: init?.credentials,
          redirect: init?.redirect,
          referrer: init?.referrerPolicy,
        })
        if (state.mode === "offline") throw new TypeError("offline")
        if (state.mode === "limited") return new Response("", { status: 429 })
        if (state.mode === "malformed") return new Response("<html>private provider error</html>")
        if (state.mode === "quota")
          return Response.json({
            responseStatus: 429,
            quotaFinished: true,
            responseData: { translatedText: "private quota error" },
          })
        const form = new URLSearchParams(body)
        const q = form.get("q") || ""
        const translate = (s: string) => dictionary[s] ?? "译：" + s
        if (url.hostname === "translate.googleapis.com")
          return Response.json({ sentences: [{ trans: q.split("\n").map(translate).join("\n") }] })
        if (url.hostname === "api.mymemory.translated.net")
          return Response.json({
            responseStatus: 200,
            quotaFinished: false,
            responseData: { translatedText: translate(q) },
          })
        if (url.hostname === "www.apertium.org")
          return Response.json({ responseStatus: 200, responseData: { translatedText: "Buenos días." } })
        if (url.host === "127.0.0.1:8788") {
          if (url.pathname === "/ready")
            return Response.json({ ready: true }, { headers: { "X-Rove-Index": "1" } })
          return Response.json({ translations: JSON.parse(body).texts.map(translate) })
        }
        return Response.json({}, { status: 403 })
      }
    },
    { origin: h.host.origin, dictionary: words },
  )
  return {
    log: () => h.worker.evaluate(() => (globalThis as TestWorker).fixture.log),
    mode: (value: State["mode"]) =>
      h.worker.evaluate((v) => {
        ;(globalThis as TestWorker).fixture.mode = v
      }, value),
  }
}
async function choose(p: Page, id: FreeSource) {
  if (await p.locator(".tools").count()) await btn(p, "设置").click()
  await btn(p, "免费接口").click()
  await p.getByRole("radio", { name: freeSources[id].name, exact: true }).check()
}
async function save(p: Page) {
  await btn(p, "保存").click()
  await expect(p.locator(".tools")).toBeVisible()
}
test("free selection is explicit, isolated from both API keys and restores the existing API", async () => {
  const h = await rig()
  try {
    const network = await mock(h)
    const p = await h.open()
    await configure(p, h.host.origin + "/v1", {
      key: "personal-key",
      model: "personal-model",
      speech: h.host.origin + "/speech",
    })
    await btn(p, "设置").click()
    await p.locator("summary").first().click()
    await p.getByLabel("转写 API Key", { exact: true }).fill("personal-speech")
    await btn(p, "返回接口设置").click()
    await save(p)
    const prior = await h.saved()
    const permissions = await h.worker.evaluate(() => chrome.permissions.getAll())
    for (const id of ["google", "mymemory", "apertium", "index"] as const) {
      await choose(p, id)
      await expect(p.getByLabel("API Endpoint")).toBeHidden()
      await expect(p.getByLabel("API Key", { exact: true })).toBeHidden()
      await expect(p.locator(".free-fields .hint")).toContainText(
        id === "index" ? "index-translate.bilibili.com" : new URL(freeSources[id].url).hostname,
      )
    }
    expect(await network.log()).toHaveLength(0)
    const selected = ["google", "mymemory", "apertium", "index"] as const
    for (const id of selected) {
      await choose(p, id)
      await btn(p, "测试连接").click()
      await expect(p.locator(".notice.pass")).toContainText(id === "apertium" ? "Buenos días" : "早上好")
      await save(p)
      const s = await h.saved()
      expect(s.custom).toEqual(prior.service)
      expect(s.service?.protocol).toBe(id)
      expect(s.service?.key).toBe("")
      expect(s.speech?.key).toBe("personal-speech")
      expect(s.prefs.to).toBe(id === "apertium" ? "es" : "zh-CN")
      await expect(p.locator(".status")).toContainText(freeSources[id].name)
    }
    expect(await h.worker.evaluate(() => chrome.permissions.getAll())).toEqual(permissions)
    const log = await network.log()
    expect(log.filter((entry) => !entry.url.endsWith("/ready"))).toHaveLength(4)
    expect(JSON.stringify(log)).not.toMatch(
      /personal-(key|speech|model)|authorization|x-api-key|cookie|127.0.0.1:(?!8788)/i,
    )
    for (const request of log) {
      expect(request.credentials).toBe("omit")
      expect(request.redirect).toBe("error")
      expect(request.referrer).toBe("no-referrer")
      expect(request.url).not.toContain("morning")
    }
    await btn(p, "设置").click()
    await btn(p, "我的 API").click()
    await expect(p.getByLabel("API Endpoint", { exact: true })).toHaveValue(h.host.origin + "/v1")
    await expect(p.getByLabel("API Key", { exact: true })).toHaveValue("personal-key")
    await save(p)
    expect((await h.saved()).service).toEqual(prior.service)
    expect((await h.saved()).custom).toBeUndefined()
    await p.locator(".translate-action").click()
    await expect(h.page.locator(out)).toHaveCount(6)
    expect(h.host.calls[0].auth).toBe("Bearer personal-key")
    expect(await network.log()).toHaveLength(log.length)
  } finally {
    await h.close()
  }
})
test("a no-key service translates the page, text panel, space gesture and player through the same queue", async () => {
  const h = await rig()
  try {
    const net = await mock(h)
    const p = await h.open()
    await choose(p, "google")
    await save(p)
    expect(await net.log()).toHaveLength(0)
    await btn(p, "文本翻译").click()
    await p.locator("textarea").fill("Good morning.")
    await btn(p, "翻译").click()
    await expect(p.locator(".translation")).toHaveText("早上好。")
    await p.close()
    const f = await floatControls(h.page)
    await f.click()
    await expect(h.page.locator(out)).toHaveCount(6)
    expect((await net.log()).some((r) => new URLSearchParams(r.body).get("q")?.includes("\n"))).toBe(true)
    await f.click()
    await expect(h.page.locator(out)).toHaveCount(0)
    await h.goto("/input")
    const area = h.page.locator("textarea")
    await area.fill("明天见。")
    for (let i = 0; i < 3; i++) await area.press("Space")
    await expect(area).toHaveValue("See you tomorrow.")
    expect((await net.log()).some((r) => r.url.includes("tl=en"))).toBe(true)
    await h.goto("/watch?kind=native")
    await f.click("双语字幕")
    await expect.poll(f.visible).toContain("空气里有了春天的气息。")
    expect((await net.log()).every((r) => r.url.startsWith(freeSources.google.url))).toBe(true)
  } finally {
    await h.close()
  }
})
test("Apertium exposes only supported directions and switching back restores language and input settings", async () => {
  const h = await rig()
  try {
    const net = await mock(h)
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    await p.getByLabel("译文语言", { exact: true }).selectOption("ja")
    await expect.poll(async () => (await h.saved()).prefs.to).toBe("ja")
    await choose(p, "apertium")
    await p.getByLabel("语言方向", { exact: true }).selectOption("es-fr")
    await save(p)
    await expect(p.getByLabel("原文语言", { exact: true })).toHaveValue("es")
    await expect(p.getByLabel("译文语言", { exact: true })).toHaveValue("fr")
    await btn(p, "交换语言").click()
    await expect(p.getByLabel("原文语言", { exact: true })).toHaveValue("fr")
    await expect(p.getByLabel("译文语言", { exact: true })).toHaveValue("es")
    await btn(p, "文本翻译").click()
    await p.locator("textarea").fill("Bonjour.")
    await btn(p, "翻译").click()
    await expect(p.locator(".translation")).toHaveText("Buenos días.")
    expect(new URLSearchParams((await net.log())[0].body).get("langpair")).toBe("fra|spa")
    await btn(p, "返回").click()
    await choose(p, "mymemory")
    await save(p)
    expect((await h.saved()).prefs.to).toBe("ja")
    expect((await h.saved()).prefs.from).toBe("auto")
  } finally {
    await h.close()
  }
})
test("failed free requests never fall back, expose remote errors or display stale provider output", async () => {
  const h = await rig()
  try {
    const net = await mock(h)
    const p = await h.open()
    await choose(p, "index")
    await net.mode("offline")
    await btn(p, "测试连接").click()
    await expect(p.locator(".notice.error")).toContainText("Start-Index.command")
    expect((await net.log()).map((r) => r.url)).toEqual(["http://127.0.0.1:8788/ready"])
    await choose(p, "google")
    await net.mode("malformed")
    await btn(p, "测试连接").click()
    await expect(p.locator(".notice.error")).toContainText("免费接口暂不可用")
    await expect(p.locator(".notice")).not.toContainText("private")
    await choose(p, "mymemory")
    await save(p)
    await net.mode("quota")
    await p.locator(".translate-action").click()
    await expect(p.locator(".notice.error[role=status]")).toContainText("免费额度")
    await expect(h.page.locator(out)).toHaveCount(0)
    expect((await net.log()).slice(2).every((r) => r.url === freeSources.mymemory.url)).toBe(true)
    await net.mode("ok")
    await btn(p, "重试").click()
    await expect(h.page.locator(out)).toHaveCount(6)
    const old = (await h.saved()).prefs
    await choose(p, "google")
    await save(p)
    await expect(h.page.locator(out)).toHaveCount(0)
    const count = (await net.log()).length
    const reply = await p.evaluate(
      (prefs) =>
        new Promise((resolve) => {
          const port = chrome.runtime.connect({ name: "translations" })
          port.onMessage.addListener((answer) => {
            port.disconnect()
            resolve(answer)
          })
          port.postMessage({
            from: prefs.from,
            to: prefs.to,
            revision: prefs.revision,
            text: "old selection",
            purpose: "text",
            id: 801,
          })
        }),
      old,
    )
    expect(reply).toEqual({ id: 801, error: "canceled" })
    expect(await net.log()).toHaveLength(count)
  } finally {
    await h.close()
  }
})
test("switching translation services pauses open PDFs until the user confirms", async () => {
  const h = await rig()
  try {
    const net = await mock(h)
    const panel = await h.open()
    await configure(panel, h.host.origin + "/v1")
    await panel.close()
    const doc = await h.ctx.newPage()
    await doc.goto(h.base + "/pdf.html")
    await doc
      .locator("#file")
      .setInputFiles({ name: "Notes.pdf", mimeType: "application/pdf", buffer: h.host.pdf })
    await expect(doc.locator('[data-n="1"] .right')).toContainText("清晨的列车")
    const options = await h.ctx.newPage()
    await options.goto(h.base + "/settings.html")
    await choose(options, "google")
    await btn(options, "保存").click()
    await expect(options.locator(".notice.pass")).toBeVisible()
    await doc.bringToFront()
    await expect(doc.locator(".provider-change").first()).toContainText("Google")
    expect(await net.log()).toHaveLength(0)
    await btn(doc, "继续翻译此 PDF").first().click()
    await expect(doc.locator('[data-n="1"] .right')).toContainText("清晨的列车")
    await expect(doc.locator('[data-n="1"]')).toHaveAttribute("data-translated", /[1-9]/)
    expect((await net.log()).length).toBeGreaterThan(0)
    expect(JSON.stringify(await net.log())).not.toMatch(/%PDF|data:image|Notes\.pdf/)
  } finally {
    await h.close()
  }
})
test("free and manual views fit the popup in both locales and meet automatic accessibility checks", async () => {
  const h = await rig()
  try {
    const p = await h.open()
    await p.evaluate(axe.source)
    for (const locale of ["zh", "en"]) {
      const modes = locale === "en" ? ["Free", "My API"] : ["免费接口", "我的 API"]
      for (const mode of modes) {
        await btn(p, mode).click()
        if (mode === modes[0]) await p.getByRole("radio", { name: "Apertium" }).check()
        const dimensions = await p.evaluate(() => [
          document.body.scrollHeight,
          document.documentElement.scrollWidth - innerWidth,
        ])
        expect(dimensions[0]).toBeLessThanOrEqual(600)
        expect(dimensions[1]).toBeLessThanOrEqual(1)
        const issues = await p.evaluate(async () => {
          const api = (window as unknown as { axe: typeof axe }).axe
          const r = await api.run(document, {
            runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
          })
          return r.violations.map((v) => [v.id, v.nodes.map((n) => n.target)])
        })
        expect(issues).toEqual([])
      }
      if (locale === "zh") {
        await btn(p, "免费接口").click()
        await p.getByRole("radio", { name: "Google" }).check()
        await p.locator("summary").last().click()
        await p.getByLabel("外观", { exact: true }).selectOption("light")
        await p.getByLabel("界面语言", { exact: true }).selectOption("en")
        await save(p)
        await btn(p, "Settings").click()
      }
    }
  } finally {
    await h.close()
  }
})
test("MyMemory splits a long UTF-8 passage without touching saved URLs", async () => {
  const h = await rig()
  try {
    const net = await mock(h)
    const sample = "海边的日出。".repeat(44) + " A 🌅 morning train."
    h.host.pages.set("/long", html("<main><p>" + sample + "</p></main>"))
    await h.goto("/long")
    const p = await h.open()
    await choose(p, "mymemory")
    await save(p)
    await p.getByLabel("译文语言", { exact: true }).selectOption("en")
    await p.locator(".translate-action").click()
    await expect(h.page.locator(out)).toHaveCount(1)
    const logs = await net.log()
    expect(logs.length).toBeGreaterThan(1)
    const text = logs.map((r) => new URLSearchParams(r.body).get("q")!)
    expect(text.every((part) => Buffer.byteLength(part) <= 500)).toBe(true)
    expect(text.join("").replaceAll(" ", "")).toBe(sample.replaceAll(" ", ""))
  } finally {
    await h.close()
  }
})
// Chrome's translator as the browser offers it: a language works only after a click in an extension page fetched it.
async function fakeTranslator(h: Rig) {
  const install = () => {
    const key = (o: { sourceLanguage: string; targetLanguage: string }) =>
      "fake/" + o.sourceLanguage + ">" + o.targetLanguage
    Object.defineProperty(globalThis, "Translator", {
      configurable: true,
      value: {
        availability: async (o: { sourceLanguage: string; targetLanguage: string }) =>
          (await chrome.storage.session.get(key(o)))[key(o)] ? "available" : "downloadable",
        create: async (o: { sourceLanguage: string; targetLanguage: string }) => {
          const ready = (await chrome.storage.session.get(key(o)))[key(o)]
          if (!ready && !(globalThis as { navigator: Navigator }).navigator.userActivation?.isActive)
            throw new DOMException("Requires a user gesture", "NotAllowedError")
          await chrome.storage.session.set({ [key(o)]: true })
          return { translate: async (s: string) => "本机" + o.sourceLanguage + "：" + s }
        },
      },
    })
  }
  await h.worker.evaluate(install)
  await h.ctx.addInitScript(
    `if (location.protocol === "chrome-extension:") { const __name = (f) => f; (${install})() }`,
  )
}
test("a new user translates on this computer, and a missing language is one click in the popup", async () => {
  const h = await rig("/")
  try {
    const net = await mock(h)
    await fakeTranslator(h)
    let p = await h.open()
    await expect(p.getByRole("radio", { name: "Chrome", exact: true })).toBeChecked()
    await expect(p.locator(".free-fields .hint")).toContainText("原文不离开这台电脑")
    await shot(p, "local-settings")
    await save(p)
    expect((await h.saved()).service?.protocol).toBe("chrome")
    await p.locator(".translate-action").click()
    await expect(h.page.locator(out)).toHaveCount(6)
    await expect(h.page.locator(out).first()).toContainText("本机en：")
    await p.close()
    h.host.pages.set(
      "/fr",
      html(
        "<main><p>Nous avons quitté la gare juste avant le lever du soleil et le train a traversé la rivière.</p></main>",
      ),
    )
    await h.goto("/fr")
    const opened = h.ctx.waitForEvent("page")
    const f = await floatControls(h.page)
    await f.click()
    p = await opened
    const get = p.getByRole("button", { name: /下载语言包：法语/ })
    await expect(get).toBeVisible()
    await expect(h.page.locator(out)).toHaveCount(0)
    await shot(p, "local-pack")
    await get.click()
    await expect(h.page.locator(out)).toHaveCount(1)
    await expect(h.page.locator(out)).toContainText("本机fr：Nous")
    await expect(get).toBeHidden()
    expect(await net.log()).toHaveLength(0)
  } finally {
    await h.close()
  }
})
test("when Google limits requests, the translator on this computer fills in and the popup says so", async () => {
  const h = await rig("/")
  try {
    const net = await mock(h)
    await fakeTranslator(h)
    const p = await h.open()
    await choose(p, "google")
    await save(p)
    await net.mode("limited")
    await p.locator(".translate-action").click()
    const spare = p.getByRole("button", { name: /Google 限流时备用，下载：英语/ })
    await expect(spare).toBeVisible()
    await expect(p.locator(".notice.error[role=status]")).toContainText("接口限流")
    await expect(h.page.locator(out)).toHaveCount(0)
    await h.page.waitForTimeout(9200)
    await spare.click()
    await expect(h.page.locator(out)).toHaveCount(6)
    await expect(h.page.locator(out).first()).toContainText("本机en：")
    await expect(p.locator(".status")).toContainText("Google 限流，暂用 Chrome")
    await shot(p, "local-stand-in")
    const urls = (await net.log()).map((r) => r.url)
    expect(urls.every((u) => u.startsWith(freeSources.google.url))).toBe(true)
  } finally {
    await h.close()
  }
})
