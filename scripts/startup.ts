import { rig } from "../tests/e2e/rig"
import { html } from "../tests/e2e/sample"
import { writeFileSync, mkdirSync, statSync } from "node:fs"
import { resolve } from "node:path"
const h = await rig()
const name = (process.argv[2] || "latest").replace(/[^\w-]/g, "")
const main = h.page
const count = 32
const record: Record<string, unknown> = {
  at: new Date().toISOString(),
  browser: h.ctx.browser()?.version(),
  frames: count,
  bundle: statSync(resolve(process.env.EXTENSION_PATH || "dist", "content.js")).size,
}
try {
  h.host.pages.set(
    "/nested",
    html(Array.from({ length: count }, (_, i) => "<iframe src='/sub?i=" + i + "'></iframe>").join("")),
  )
  h.host.pages.set("/sub", html("<main><textarea></textarea><article><p>Nested frame</p></article></main>"))
  const c = await h.ctx.newCDPSession(main)
  await c.send("Performance.enable")
  const trials = []
  const metrics = async () => {
    const { metrics } = await c.send("Performance.getMetrics")
    return Object.fromEntries(metrics.map((m) => [m.name, m.value]))
  }
  for (let n = 0; n < 5; n++) {
    await h.goto("/nested")
    await c.send("HeapProfiler.collectGarbage")
    const heap = await c.send("Runtime.getHeapUsage")
    const counters = await c.send("Memory.getDOMCounters")
    const before = await metrics()
    const inputTime = await main
      .frames()[2]
      .locator("textarea")
      .evaluate((el) => {
        const start = performance.now()
        for (let i = 0; i < 400; i++)
          el.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }))
        return performance.now() - start
      })
    const after = await metrics()
    const nav = await main.evaluate(() => performance.getEntriesByType("navigation")[0].duration)
    trials.push({
      load: +nav.toFixed(1),
      kb: Math.round(heap.usedSize / 1024),
      listeners: counters.jsEventListeners,
      inputTime: +inputTime.toFixed(2),
      script: +((after.ScriptDuration - before.ScriptDuration) * 1000).toFixed(2),
    })
  }
  Object.assign(record, { trials, requests: h.host.calls.length, errors: h.errors })
  console.log(JSON.stringify(record))
  mkdirSync(".local/metrics", { recursive: true })
  writeFileSync(".local/metrics/startup-" + name + ".json", JSON.stringify(record, null, 2) + "\n")
} finally {
  await h.close()
}
