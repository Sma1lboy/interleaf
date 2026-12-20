import { expect } from "@playwright/test"
import { mkdirSync, writeFileSync } from "node:fs"
import { configure, rig } from "../tests/e2e/rig"
import { floatControls } from "../tests/e2e/float-controls"
import { html } from "../tests/e2e/sample"

const rounds = Number(process.argv[2] ?? 100)
const label = (process.argv[3] ?? "latest").replace(/[^a-z0-9-]/gi, "")
if (!Number.isInteger(rounds) || rounds < 10) throw Error("Specify at least 10 rounds.")
const h = await rig()
const tab = h.page
const output = "[data-rove-translate=line]"
const host = "[data-rove-translate=float]"
const folder = ".local/metrics"
mkdirSync(folder, { recursive: true })
const c = await h.ctx.newCDPSession(tab)
const report: Record<string, unknown> = {
  date: new Date().toISOString(),
  rounds,
  version: h.ctx.browser()?.version(),
  bundle: process.env.EXTENSION_PATH ?? "dist",
}
const save = () => writeFileSync(folder + "/float-" + label + ".json", JSON.stringify(report, null, 2) + "\n")
const stats = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b)
  return { p50: s[Math.floor(s.length * 0.5)], p95: s[Math.floor(s.length * 0.95)], max: s.at(-1) }
}
const delays: number[] = [],
  restores: number[] = []
const samples: unknown[] = []
report.samples = samples
try {
  const panel = await h.open()
  await configure(panel, h.host.origin + "/v1")
  await panel.close()
  const original = await tab.locator("main").innerHTML()
  const f = await floatControls(tab)
  const { x, y } = await f.locate()
  expect(h.host.calls).toHaveLength(0)
  await tab.evaluate(() => {
    const w = window as unknown as { marks: number[]; shifts: number; tasks: number }
    w.marks = []
    w.shifts = w.tasks = 0
    void (async () => {
      let then = 0
      while (document.visibilityState === "visible") {
        const time = await new Promise<number>((resolve) => requestAnimationFrame(resolve))
        if (then) w.marks.push(Math.round((time - then) * 10) / 10)
        then = time
      }
    })()
    new PerformanceObserver((list) => {
      w.tasks += list.getEntries().length
    }).observe({ type: "longtask" })
    new PerformanceObserver((list) => {
      for (const item of list.getEntries())
        if (!(item as unknown as { hadRecentInput: boolean }).hadRecentInput) w.shifts++
    }).observe({ type: "layout-shift" })
  })
  const start = performance.now()
  const waitFor = (n: number) =>
    tab.waitForFunction(
      ({ out, n }) => document.querySelectorAll(out).length === n,
      { out: output, n },
      { timeout: 5000 },
    )
  for (let i = 1; i <= rounds; i++) {
    await tab.mouse.move(x - 300, y - 50)
    await tab.mouse.move(x, y)
    const at = performance.now()
    await tab.mouse.click(x, y)
    await waitFor(6)
    const visible = performance.now()
    delays.push(Math.round(visible - at))
    await tab.mouse.click(x, y)
    await waitFor(0)
    restores.push(Math.round(performance.now() - visible))
    expect(await tab.locator("main").innerHTML()).toBe(original)
    expect(await tab.locator(host).count()).toBe(1)
    if (i === 1 || i === 10 || i % 25 === 0 || i === rounds) {
      await c.send("HeapProfiler.collectGarbage")
      const dom = await c.send("Memory.getDOMCounters")
      const heap = await c.send("Runtime.getHeapUsage")
      const sample = {
        i,
        listeners: dom.jsEventListeners,
        nodes: dom.nodes,
        kb: Math.round(heap.usedSize / 1024),
        requests: h.host.calls.length,
      }
      samples.push(sample)
      console.log(sample)
      save()
    }
  }
  const summary = await tab.evaluate(() => {
    const { marks, shifts, tasks } = window as unknown as { marks: number[]; shifts: number; tasks: number }
    return { marks, shifts, tasks }
  })
  Object.assign(report, {
    durationMs: Math.round(performance.now() - start),
    showMs: stats(delays),
    restoreMs: stats(restores),
    frameMs: stats(summary.marks),
    frames: summary.marks.length,
    longTasks: summary.tasks,
    shiftsWithoutInput: summary.shifts,
  })
  expect(h.host.calls.flatMap((item) => item.texts)).toHaveLength(6)
  const nested = 32
  h.host.pages.set(
    "/frames",
    html(
      "<main>" +
        Array.from({ length: nested }, (_, n) => '<iframe src="/input?i=' + n + '"></iframe>').join("") +
        "</main>",
    ),
  )
  await h.goto("/frames")
  await expect(tab.locator(host)).toHaveCount(1)
  expect(tab.frames().length).toBe(nested + 1)
  const counts = await Promise.all(tab.frames().map((frame) => frame.locator(host).count()))
  expect(counts.reduce((a, b) => a + b)).toBe(1)
  Object.assign(report, {
    framesOnNestedPage: counts.length,
    buttons: 1,
    totalRequests: h.host.calls.length,
    browserErrors: h.errors,
  })
  console.log(JSON.stringify(report))
  save()
} finally {
  await h.close()
}
