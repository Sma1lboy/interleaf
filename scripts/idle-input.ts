import { expect } from "@playwright/test"
import { setTimeout as wait } from "node:timers/promises"
import { appendFileSync, writeFileSync, mkdirSync } from "node:fs"
import { rig, configure } from "../tests/e2e/rig"
import { html } from "../tests/e2e/sample"

const rounds = Number(process.argv[2] ?? 2)
const seconds = Number(process.argv[3] ?? 36)
const name = (process.argv[4] ?? "latest").replace(/[^a-z0-9-]/gi, "")
if (!Number.isInteger(rounds) || rounds < 1 || seconds < 1 || !Number.isFinite(seconds))
  throw Error("Provide positive cycle count and idle seconds")
const h = await rig("/input")
const output = ".local/metrics/idle-input-" + name + ".jsonl"
mkdirSync(".local/metrics", { recursive: true })
writeFileSync(output, "")
const log = (row: Record<string, unknown>) => {
  const line = JSON.stringify({ at: new Date().toISOString(), ...row })
  console.log(line)
  appendFileSync(output, line + "\n")
}
const now = Date.now()
const mixed = [
  "这个 API endpoint 怎么用？",
  "请把 model 改为 gpt-6-luna。",
  "给我 GitHub PR 地址",
  "我们用 Chrome 试试。",
  "我在修 GPU bug",
  "把文件移到 project/packages/translator。",
]
const english = [
  "I will be there soon.",
  "What is the meaning of 交通工具?",
  "Hello, can I use 中文 here?",
  "A story named 你好.",
]
const reply = (s: string) =>
  mixed.includes(s) ? "Translated message." : english.includes(s) ? "已翻译。" : "译文"
h.host.state.custom = reply
h.host.pages.set("/spa", html("<main><h1>News</h1><p>One paragraph.</p></main>"))
const press = async (field: ReturnType<typeof h.page.locator>) => {
  for (let i = 0; i < 3; i++) await field.press("Space")
}
let inputCount = 0
try {
  await configure(await h.open(), h.host.origin + "/list", { protocol: "list" })
  await h.goto("/input")
  const spa = await h.ctx.newPage()
  await spa.goto(h.host.origin + "/spa")
  const { popup } = await import("../tests/e2e/rig")
  const secondPanel = await popup(h.ctx, h.worker, spa)
  await secondPanel.locator(".translate-action").click()
  await expect(spa.locator("[data-rove-translate=line]")).toHaveCount(2)
  await secondPanel.close()
  await h.page.bringToFront()
  log({ rounds, seconds, version: h.ctx.browser()?.version(), bundle: process.env.EXTENSION_PATH })
  for (let i = 0; i < rounds; i++) {
    const before = h.host.calls.length
    const original = mixed[i % mixed.length]
    const page = h.page
    const field = page.locator("textarea")
    const notSent = "Unsubmitted draft " + i
    await field.fill(notSent)
    await field.press("Space")
    await field.press("Space")
    await wait(seconds * 1000)
    expect(h.host.calls.length).toBe(before)
    const sent = Date.now()
    await field.fill(original)
    await press(field)
    await expect(field).toHaveValue(reply(original))
    const latency = Date.now() - sent
    expect(h.host.calls.at(-1)?.target).toBe("en")
    inputCount++
    const input = page.locator("input[type=text]").first()
    const sentence = english[i % english.length]
    await input.fill(sentence)
    await press(input)
    await expect(input).toHaveValue(reply(sentence))
    expect(h.host.calls.at(-1)?.target).toBe("zh-CN")
    inputCount++
    if (i % 3 === 0) {
      const privateInput = page.locator("input[type=password]")
      await privateInput.fill("private example")
      await press(privateInput)
      await expect(privateInput).toHaveValue("private example   ")
    }
    if (i % 4 === 0) {
      h.host.state.delay = 240
      await field.fill(original)
      await press(field)
      await expect.poll(() => h.host.calls.length).toBe(before + 3)
      await field.press("x")
      await expect(field).toHaveValue(original + "x")
      h.host.state.delay = 0
    }
    await spa.bringToFront()
    await spa
      .locator("p")
      .first()
      .evaluate((el, n) => {
        el.textContent = "Article " + n + " has changed."
      }, i)
    await expect(spa.locator("p [data-rove-translate=line]")).toHaveText("译文")
    expect(
      h.host.calls
        .flatMap((c) => c.texts)
        .some((t) => t.includes("Unsubmitted") || t.includes("private example")),
    ).toBe(false)
    const next = await popup(h.ctx, h.worker, spa)
    await expect(next.locator(".translate-action")).toContainText("恢复原文")
    await next.getByRole("button", { name: "仅译文" }).click()
    await expect(spa.locator("p").first()).toHaveText("译文")
    await next.getByRole("button", { name: "双语" }).click()
    await expect(spa.locator("p").first()).toContainText("Article " + i)
    await next.close()
    await page.bringToFront()
    if (i % 4 === 0) await expect(field).toHaveValue(original + "x")
    if (i % 10 === 9) await page.reload()
    expect(h.errors).toEqual([])
    log({ round: i + 1, inputCount, latencyMS: latency, idleRequests: 0, errors: h.errors.length })
    h.host.calls.length = 0
  }
  log({ passed: rounds, inputs: inputCount, durationMS: Date.now() - now, errors: h.errors.length })
} catch (e) {
  log({ failed: String(e).slice(0, 360), errors: h.errors.slice(0, 2), durationMS: Date.now() - now })
  process.exitCode = 1
} finally {
  await h.close(false)
}
