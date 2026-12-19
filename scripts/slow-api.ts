import { expect } from "@playwright/test"
import { configure, rig } from "../tests/e2e/rig"
import { html } from "../tests/e2e/sample"

const h = await rig()
const out = "[data-rove-translate=line]"
try {
  const lines = Array.from(
    { length: 29 },
    (_, i) => "<p style='margin:0;line-height:22px'>A slow paragraph " + i + ".</p>",
  ).join("")
  h.host.pages.set("/slow", html("<main><textarea rows=1></textarea>" + lines + "</main>"))
  await h.goto("/slow")
  let p = await h.open()
  await configure(p, h.host.origin + "/v1")
  h.host.state.delay = 31500
  const start = Date.now()
  await p.locator(".translate-action").click()
  await expect.poll(() => h.host.calls.length).toBeGreaterThanOrEqual(3)
  h.host.state.delay = 30
  const input = h.page.locator("textarea")
  await input.fill("明天见。")
  const clicked = Date.now()
  for (let i = 0; i < 3; i++) await input.press("Space")
  await expect(input).toHaveValue("See you tomorrow.", { timeout: 4000 })
  const response = Date.now() - clicked
  if (p.isClosed()) p = await h.open()
  await expect(p.getByRole("status").first()).toContainText("超时", { timeout: 40000 })
  const timeout = Date.now() - start
  await p.getByRole("button", { name: "重试" }).click()
  await expect(h.page.locator("main p").first().locator(out)).toHaveText("译文 · A slow paragraph 0.")
  await expect(p.getByRole("button", { name: "重试" })).toHaveCount(0)
  await p.locator(".translate-action").click()
  await expect(h.page.locator(out)).toHaveCount(0)
  await h.goto("/complex")
  p = await h.open()
  h.host.state.status = 429
  await p.locator(".translate-action").click()
  await expect(p.getByRole("status").first()).toContainText("限流")
  h.host.state.status = 200
  await p.getByRole("button", { name: "重试" }).click()
  await expect(h.page.locator("#rich " + out)).toContainText("R-102")
  await expect(h.page.locator(out)).toHaveCount(4)
  console.log(
    JSON.stringify({
      version: h.ctx.browser()?.version(),
      responseMS: response,
      timeoutObservedMS: timeout,
      retryAfterTimeout: true,
      retryAfterRateLimit: true,
      errors: h.errors,
    }),
  )
} finally {
  await h.close()
}
