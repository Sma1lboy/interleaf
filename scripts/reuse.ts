import { expect } from "@playwright/test"
import { rig, configure } from "../tests/e2e/rig"
import { html } from "../tests/e2e/sample"
import { mkdirSync, writeFileSync } from "node:fs"
const count = Number(process.argv[2] ?? 80)
const name = (process.argv[3] || "latest").replace(/[^\w-]/g, "")
const h = await rig()
const results: Array<Record<string, number>> = []
try {
  h.host.pages.set(
    "/reused",
    html(`<main><p>All the windows were open.</p><p>At dawn, we crossed the river.</p>
  <video style="width:450px" controls preload="auto" src="/movie.webm"><track label="English" kind="subtitles" srclang="en" src="/captions.vtt" default></video></main>`),
  )
  await h.goto("/reused")
  const p = await h.open()
  await configure(p, h.host.origin + "/v1")
  const cdp = await h.ctx.newCDPSession(h.page)
  const initial = await h.page.locator("main").innerHTML()
  async function measure(round: number) {
    await cdp.send("HeapProfiler.collectGarbage")
    const heap = await cdp.send("Runtime.getHeapUsage")
    const counters = await cdp.send("Memory.getDOMCounters")
    const sample = {
      round,
      jsKB: Math.round(heap.usedSize / 1024),
      nodes: counters.nodes,
      listeners: counters.jsEventListeners,
      api: h.host.calls.length,
    }
    results.push(sample)
    console.log(JSON.stringify(sample))
  }
  const act = p.locator(".translate-action")
  const cc = p.getByRole("switch", { name: "视频字幕" })
  await measure(0)
  for (let i = 1; i <= count; i++) {
    await act.click()
    await expect(h.page.locator("[data-rove-translate=line]")).toHaveCount(2)
    await cc.click()
    await expect(cc).toHaveAttribute("aria-checked", "true")
    await h.page.locator("video").evaluate(
      (v: HTMLVideoElement, t) => {
        v.currentTime = t
      },
      i % 2 === 0 ? 0.5 : 2.5,
    )
    await cc.click()
    await expect(cc).toHaveAttribute("aria-checked", "false")
    await act.click()
    await expect(h.page.locator("[data-rove-translate]:not([data-rove-translate=float])")).toHaveCount(0)
    await expect(h.page.locator("[data-rove-translate=float]")).toHaveCount(1)
    expect(await h.page.locator("main").innerHTML()).toBe(initial)
    if (i % 10 === 0 || i === count) await measure(i)
  }
  const detached = await cdp.send("DOM.getDetachedDomNodes").then(
    (r) => r.detachedNodes.map((n) => n.treeNode.nodeName).slice(0, 24),
    () => undefined,
  )
  const report = {
    browser: h.ctx.browser()?.version(),
    rounds: count,
    samples: results,
    errors: h.errors,
    detached,
  }
  mkdirSync(".local/metrics", { recursive: true })
  writeFileSync(".local/metrics/reuse-" + name + ".json", JSON.stringify(report, null, 2) + "\n")
} finally {
  await h.close()
}
