import { test, expect, type Page } from "@playwright/test"
import axe from "axe-core"
import { rig, configure, shot } from "./rig"
import { html } from "./sample"

async function accessible(p: Page) {
  await p.evaluate(async () => {
    await Promise.allSettled(document.getAnimations().map((m) => m.finished))
  })
  await p.evaluate(axe.source)
  const violations = await p.evaluate(async () => {
    const { axe } = window as unknown as { axe: typeof import("axe-core") }
    const result = await axe.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
    })
    return result.violations.map((v) => [v.id, v.nodes.slice(0, 3).map((b) => [b.target, b.failureSummary])])
  })
  expect(violations).toEqual([])
  const dim = await p.evaluate(() => ({
    height: document.body.scrollHeight,
    overflow: document.documentElement.scrollWidth - innerWidth,
  }))
  if (p.url().endsWith("popup.html")) expect(dim.height).toBeLessThanOrEqual(600)
  expect(dim.overflow).toBeLessThanOrEqual(1)
}
test("compact controls pass automated accessibility checks in popup, settings, speech, text and PDF entry", async () => {
  const h = await rig()
  try {
    const p = await h.open()
    await accessible(p)
    await configure(p, h.host.origin + "/v1")
    await accessible(p)
    await p.getByRole("button", { name: "视频字幕", exact: true }).click()
    await accessible(p)
    await p.getByRole("button", { name: "设置语音转写" }).click()
    await accessible(p)
    await p.getByRole("button", { name: "填入本机地址" }).click()
    await expect(p.locator(".notice")).toContainText("Start-Speech")
    await p.getByRole("button", { name: "返回接口设置" }).click()
    await p.locator("summary").last().click()
    await accessible(p)
    await p.getByLabel("外观").selectOption("light")
    await p.getByRole("button", { name: "保存", exact: true }).click()
    await expect(p.locator(".tools")).toBeVisible()
    await accessible(p)
    await p.getByRole("button", { name: "文本翻译", exact: true }).click()
    await accessible(p)
    const v = await h.ctx.newPage()
    await v.goto(h.base + "/pdf.html")
    await v.locator(".empty").waitFor()
    await accessible(v)
  } finally {
    await h.close()
  }
})
test("a page with tight CSP still translates locally loaded extension modules", async () => {
  const h = await rig("/locked")
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    await p.locator(".translate-action").click()
    await expect(h.page.locator("h1 [data-rove-translate=line]")).toHaveText("清晨的列车")
  } finally {
    await h.close()
  }
})
test("settings survive a popup reopen and a service change restores the old view before any new request", async () => {
  const h = await rig()
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1", { model: "first", key: "synthetic-pass" })
    await p.locator(".translate-action").click()
    await expect(h.page.locator("[data-rove-translate=line]")).toHaveCount(6)
    const count = h.host.calls.length
    await p.close()
    const again = await h.open()
    await expect(again.locator(".status")).toContainText("first")
    await configure(again, h.host.origin + "/custom/api", { model: "second" })
    await expect(h.page.locator("[data-rove-translate=line]")).toHaveCount(0)
    expect(h.host.calls.length).toBe(count)
    await again.locator(".translate-action").click()
    await expect(h.page.locator("[data-rove-translate=line]")).toHaveCount(6)
    expect(h.host.calls.at(-1)!.path).toBe("/custom/api/chat/completions")
  } finally {
    await h.close()
  }
})
test("the content world cannot read stored credentials; page messages cannot initiate translation", async () => {
  const h = await rig()
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1", { model: "test", key: "secret-not-for-the-page" })
    const exposed = await h.worker.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
      const r = await chrome.scripting.executeScript({
        target: { tabId: tab.id! },
        world: "ISOLATED",
        func: async () => {
          try {
            return Boolean((await chrome.storage.local.get("settings")).settings)
          } catch {
            return false
          }
        },
      })
      return r[0].result
    })
    expect(exposed).toBe(false)
    await h.page.evaluate(() => {
      window.postMessage({ kind: "perform", action: { op: "page", on: true } }, "*")
      window.postMessage({ kind: "action", action: { op: "audio", on: true } }, "*")
    })
    await h.page.evaluate(() => new Promise(requestAnimationFrame))
    expect(h.host.calls).toHaveLength(0)
    expect(await h.worker.evaluate(() => chrome.offscreen.hasDocument())).toBe(false)
  } finally {
    await h.close()
  }
})
test("translation-only restores inline styles exactly while respecting new site changes", async () => {
  const h = await rig()
  try {
    h.host.pages.set(
      "/inline",
      html(
        '<main><p>A short <a href="/link" style="text-decoration:underline">link</a> and <strong>detail</strong>.</p></main>',
      ),
    )
    await h.goto("/inline")
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    await p.getByRole("button", { name: "仅译文" }).click()
    await p.locator(".translate-action").click()
    await expect(h.page.locator("p > a")).toBeHidden()
    await h.page.locator("p > strong").evaluate((e) => (e.style.color = "red"))
    await p.locator(".translate-action").click()
    await expect(h.page.locator("p > a")).toBeVisible()
    await expect(h.page.locator("p > a")).toHaveAttribute("style", "text-decoration:underline")
    await expect(h.page.locator("p > strong")).toHaveCSS("color", "rgb(255, 0, 0)")
  } finally {
    await h.close()
  }
})
test("OpenAI Responses, Messages, list JSON and DeepLX are direct and use only the selected API", async () => {
  const h = await rig()
  try {
    const p = await h.open()
    for (const [path, protocol] of [
      ["/v1/responses", "chat"],
      ["/v1/messages", "chat"],
      ["/list", "list"],
      ["/deeplx", "deeplx"],
    ]) {
      await configure(p, h.host.origin + path, { protocol })
      const from = h.host.calls.length
      await p.locator(".translate-action").click()
      await expect(h.page.locator("[data-rove-translate=line]")).toHaveCount(6)
      expect(h.host.calls.slice(from).every((c) => c.path === path)).toBe(true)
      await p.locator(".translate-action").click()
      await expect(h.page.locator("[data-rove-translate=line]")).toHaveCount(0)
    }
  } finally {
    await h.close()
  }
})
test("academic PDF routes do not need a .pdf suffix", async () => {
  const h = await rig()
  try {
    await configure(await h.open(), h.host.origin + "/v1")
    await h.goto("/pdf/article-1")
    const p = await h.open()
    await expect(p.locator(".translate-action")).toContainText("对照翻译 PDF")
    await shot(p, "academic")
  } finally {
    await h.close()
  }
})

test("a selected paragraph is prefilled but not sent until the user translates", async () => {
  const h = await rig()
  try {
    const popup = await h.open()
    await configure(popup, h.host.origin + "/v1")
    await h.page.locator("h1").evaluate((el) => {
      const r = document.createRange()
      r.selectNodeContents(el)
      getSelection()!.removeAllRanges()
      getSelection()!.addRange(r)
    })
    await popup.getByRole("button", { name: "文本翻译", exact: true }).click()
    await expect(popup.locator("textarea")).toHaveValue("The morning train")
    expect(h.host.calls.length).toBe(0)
    await popup.locator("textarea").press("ControlOrMeta+Enter")
    await expect(popup.locator(".translation")).toHaveText("清晨的列车")
    await expect(popup.getByRole("button", { name: "复制译文" })).toBeVisible()
    expect(h.host.calls).toHaveLength(1)
  } finally {
    await h.close()
  }
})
test("a new user gets the default model, and an edited prompt is sent, kept and restored", async () => {
  const h = await rig("/")
  try {
    const p = await h.open()
    await p.getByRole("button", { name: "我的 API", exact: true }).click()
    const model = p.getByLabel("模型", { exact: true })
    await expect(model).toHaveValue("gpt-6-luna")
    await expect(p.getByLabel("API Endpoint", { exact: true })).toHaveValue("https://api.openai.com/v1")
    await shot(p, "default-model")
    await p.getByRole("button", { name: "保存", exact: true }).click()
    await expect(p.locator(".notice")).toContainText("API Key")
    expect((await h.saved())?.service ?? null).toBeNull()
    const heading = p.locator("summary", { hasText: "翻译提示词" })
    await expect(heading).toContainText("默认")
    await heading.click()
    const prompt = p.getByLabel("提示词", { exact: true })
    await expect(prompt).toHaveValue(/professional translator/)
    await prompt.fill("Translate into {{to}} for a sailing magazine.")
    await shot(p, "prompt")
    await p.getByRole("button", { name: "返回接口设置" }).click()
    await expect(heading).toContainText("已修改")
    await configure(p, h.host.origin + "/v1")
    expect((await h.saved()).service?.prompt).toBe("Translate into {{to}} for a sailing magazine.")
    await h.worker.evaluate(() => {
      const seen: string[] = []
      const original = fetch
      globalThis.fetch = (input, init) => (seen.push(String(init?.body)), original(input, init))
      ;(globalThis as unknown as { seen: string[] }).seen = seen
    })
    await p.locator(".translate-action").click()
    await expect(h.page.locator("[data-rove-translate=line]").first()).toBeVisible()
    const bodies = await h.worker.evaluate(() => (globalThis as unknown as { seen: string[] }).seen)
    expect(bodies[0]).toContain("Translate into Simplified Chinese for a sailing magazine.")
    expect(bodies[0]).toContain("JSON array of strings")
    const q = await h.open()
    await q.getByRole("button", { name: "设置", exact: true }).click()
    await q.locator("summary", { hasText: "翻译提示词" }).click()
    await q.getByRole("button", { name: "恢复默认" }).click()
    await expect(q.getByLabel("提示词", { exact: true })).toHaveValue(/professional translator/)
    await q.getByRole("button", { name: "保存", exact: true }).click()
    await expect.poll(async () => "prompt" in (await h.saved()).service!).toBe(false)
  } finally {
    await h.close()
  }
})
