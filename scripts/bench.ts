import { expect } from "@playwright/test"
import { mkdirSync, writeFileSync } from "node:fs"
import { statSync } from "node:fs"
import { configure, rig } from "../tests/e2e/rig"
import { html } from "../tests/e2e/sample"
const tag = (process.argv[2] ?? "current").replace(/[^\w-]/g, "")
const count = Number(process.env.PARAGRAPHS ?? 10000)
const h = await rig()
const page = h.page
const template = Array.from(
  { length: count },
  (_, i) => "<p>Field note " + i + ". We walked along the river and <em>looked across the hills.</em></p>",
).join("")
h.host.pages.set("/large", html("<main>" + template + "</main>"))
const report: Record<string, unknown> = {
  timestamp: new Date().toISOString(),
  browser: h.ctx.browser()?.version(),
  paragraphs: count,
  bundle: statSync((process.env.EXTENSION_PATH || "dist") + "/content.js").size,
}
const session = await h.ctx.newCDPSession(page)
await session.send("Performance.enable")
const metric = async () => {
  const { metrics } = await session.send("Performance.getMetrics")
  return Object.fromEntries(
    metrics
      .filter((m) =>
        [
          "JSHeapUsedSize",
          "LayoutCount",
          "TaskDuration",
          "RecalcStyleDuration",
          "ScriptDuration",
          "Nodes",
          "JSHeapTotalSize",
          "LayoutDuration",
        ].includes(m.name),
      )
      .map((m) => [m.name, +m.value.toFixed(4)]),
  )
}
const collect = async () => {
  await session.send("HeapProfiler.collectGarbage")
  return metric()
}
const stat = (key: string, value: unknown) => {
  report[key] = value
  console.log(key, JSON.stringify(value))
}
const frames = (number: number, scroll = 0) =>
  page.evaluate(
    async ({ number, scroll }) => {
      let then = performance.now()
      const t: number[] = []
      for (let i = 0; i < number; ++i) {
        await new Promise(requestAnimationFrame)
        const now = performance.now()
        t.push(now - then)
        then = now
        if (scroll) scrollBy({ top: scroll, left: 0, behavior: "instant" })
      }
      t.shift()
      t.sort((a, b) => a - b)
      return {
        p50: +t[Math.floor(0.5 * t.length)].toFixed(1),
        p95: +t[Math.floor(0.95 * t.length)].toFixed(1),
        p99: +t[Math.floor(0.99 * t.length)].toFixed(1),
        max: +t.at(-1)!.toFixed(1),
        over50: t.filter((n) => n > 50).length,
      }
    },
    { number, scroll },
  )
const startObserving = () =>
  page.evaluate(() => {
    const w = window as unknown as { tasks: number[]; first?: number }
    w.tasks = []
    const observer = new PerformanceObserver((entries) => {
      w.tasks.push(...entries.getEntries().map((t) => t.duration))
    })
    observer.observe({ entryTypes: ["longtask"] })
    const first = new MutationObserver(() => {
      if (!document.querySelector("[data-rove-translate=line]")) return
      w.first = Date.now()
      first.disconnect()
    })
    first.observe(document.body, { childList: true, subtree: true })
  })
const taskResults = () =>
  page.evaluate(() => {
    const w = window as unknown as { tasks: number[]; first?: number }
    return {
      first: w.first,
      count: w.tasks.length,
      ms: w.tasks.reduce((a, b) => a + b, 0),
      max: Math.max(0, ...w.tasks),
    }
  })
const total = () => page.locator("[data-rove-translate=line]").count()
try {
  let p = await h.open()
  await configure(p, h.host.origin + "/v1")
  await h.goto("/large")
  await page.locator("p").last().waitFor({ state: "attached" })
  stat("baseline", await collect())
  stat("stationary", await frames(50))
  stat("scrollBefore", await frames(80, 120))
  await page.evaluate(() => scrollTo(0, 0))
  p = await h.open()
  await startObserving()
  const before = Date.now()
  await p.locator(".translate-action").click()
  await page.locator("p").first().locator("[data-rove-translate=line]").waitFor({ state: "attached" })
  stat("firstMs", (await taskResults()).first! - before)
  stat("startupFrames", await frames(65))
  stat("initial", {
    rendered: await total(),
    texts: h.host.calls.flatMap((c) => c.texts).length,
    api: h.host.calls.length,
    tasks: await taskResults(),
    metrics: await metric(),
  })
  await p.close()
  stat("translatedScroll", await frames(130, 120))
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  await page.locator("p").last().locator("[data-rove-translate=line]").waitFor({ state: "attached" })
  stat("end", {
    rendered: await total(),
    texts: h.host.calls.flatMap((c) => c.texts).length,
    api: h.host.calls.length,
    tasks: await taskResults(),
    metrics: await collect(),
  })
  const mutation = await page.evaluate(async () => {
    const live = document.createElement("div")
    document.querySelector("main")!.append(live)
    const times: number[] = []
    for (let i = 0; i < 72; i++) {
      const start = performance.now()
      live.replaceChildren(
        Object.assign(document.createElement("p"), { textContent: "Entry number " + i + "." }),
      )
      await new Promise(requestAnimationFrame)
      times.push(performance.now() - start)
    }
    return {
      max: Math.round(Math.max(...times)),
      avg: Math.round(times.reduce((a, b) => a + b, 0) / times.length),
    }
  })
  stat("mutations", mutation)
  await expect(page.locator("main p").last().locator("[data-rove-translate=line]")).toHaveCount(1)
  p = await h.open()
  await expect(p.locator(".translate-action")).toContainText("恢复原文")
  const off = Date.now()
  await p.locator(".translate-action").click()
  await expect(page.locator("[data-rove-translate=line]")).toHaveCount(0)
  stat("restoreMs", Date.now() - off)
  stat("final", {
    tasks: await taskResults(),
    metrics: await collect(),
    api: h.host.calls.length,
    texts: h.host.calls.flatMap((c) => c.texts).length,
  })
  stat("errors", h.errors)
} finally {
  mkdirSync(".local/metrics", { recursive: true })
  writeFileSync(".local/metrics/" + tag + ".json", JSON.stringify(report, null, 2) + "\n")
  await session.detach()
  await h.close()
}
