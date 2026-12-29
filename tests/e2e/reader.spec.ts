import { test, expect } from "@playwright/test"
import { configure, rig, shot } from "./rig"
import { floatControls } from "./float-controls"
import { html } from "./sample"
const out = '[data-rove-translate="line"]'
test("skip form controls, code, hidden nodes and same-language text; preserve inline markup", async () => {
  const h = await rig("/complex")
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1", { key: "test-credential-123" })
    const original = await h.page.locator("main").innerHTML()
    await p.locator(".translate-action").click()
    await expect(h.page.locator(out)).toHaveCount(4)
    const calls = h.host.calls.flatMap((c) => c.texts)
    expect(calls.filter((t) => t === "At dawn, we crossed the river.")).toHaveLength(1)
    expect(calls.join(" ")).not.toMatch(/secret|do not|春天|R-102|example\.org/)
    expect(h.host.calls.every((r) => r.auth === "Bearer test-credential-123")).toBe(true)
    const rich = h.page.locator("#rich " + out)
    await expect(rich.locator("code")).toHaveText("R-102")
    await expect(rich.locator("strong")).toHaveText("sharp turn")
    await expect(rich.locator("a")).toHaveAttribute("href", h.host.origin + "/path")
    await p.getByRole("button", { name: "仅译文" }).click()
    await expect(h.page.locator("#rich > a")).toBeHidden()
    await p.locator(".translate-action").click()
    await expect(h.page.locator(out)).toHaveCount(0)
    expect(await h.page.locator("main").innerHTML()).toBe(original)
  } finally {
    await h.close()
  }
})
test("tags that draw nothing do not cut a sentence into pieces", async () => {
  const h = await rig()
  try {
    // The shape of the first paragraph of en.wikipedia.org/wiki/Train.
    const inside =
      'A <b>train</b> (from <span><i lang="fro">trahiner</i></span><link rel="mw:PageProp/Category" href="./Category:A">, from <span><i lang="la">trahere</i></span><style>.x{color:red}</style><meta property="x" content="y">, "to pull") is a series of vehicles.'
    h.host.pages.set("/wiki", html(`<main><p id="lead">${inside}</p></main>`))
    await h.goto("/wiki")
    const original = await h.page.locator("#lead").innerHTML()
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    await p.locator(".translate-action").click()
    await expect(h.page.locator("#lead " + out)).toHaveCount(1)
    const sent = h.host.calls.flatMap((c) => c.texts).filter((t) => t.includes("trahiner"))
    expect(sent.map((t) => t.replace(/⟦\/?\d+⟧/g, ""))).toEqual([
      'A train (from trahiner, from trahere, "to pull") is a series of vehicles.',
    ])
    await p.locator(".translate-action").click()
    await expect(h.page.locator(out)).toHaveCount(0)
    expect(await h.page.locator("#lead").innerHTML()).toBe(original)
  } finally {
    await h.close()
  }
})
test("live changes, replaced nodes and open shadow DOM do not duplicate translations", async () => {
  const h = await rig()
  try {
    await h.page.evaluate(() => {
      const widget = document.createElement("section")
      widget.id = "widget"
      widget.attachShadow({ mode: "open" }).innerHTML = "<p>Shadow content</p>"
      document.body.prepend(widget)
    })
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    await p.locator(".translate-action").click()
    await expect(h.page.locator("#widget").locator(out)).toHaveCount(1)
    await h.page.locator("main h1").evaluate((el) => {
      el.firstChild!.textContent = "The second crossing"
    })
    await expect(h.page.locator("main h1 " + out)).toHaveText("第二次渡河")
    await h.page.evaluate(() => {
      document
        .querySelector("main")!
        .insertAdjacentHTML("afterbegin", "<p id='fresh'>All the windows were open.</p>")
      document
        .querySelector("h2")!
        .replaceWith(Object.assign(document.createElement("h2"), { textContent: "Sunset on the hills." }))
    })
    await expect(h.page.locator("#fresh " + out)).toHaveText("所有的窗户都开着。")
    await expect(h.page.locator("h2 " + out)).toHaveText(/Sunset on the hills/)
    await expect(h.page.locator("main h1 " + out)).toHaveCount(1)
    await p.locator(".translate-action").click()
    await expect(h.page.locator(out)).toHaveCount(0)
    await expect(h.page.locator("main h1")).toHaveText("The second crossing")
  } finally {
    await h.close()
  }
})
test("cancel while the API is busy, then retranslate without accepting stale data", async () => {
  const h = await rig()
  try {
    h.host.state.delay = 500
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    await p.locator(".translate-action").click()
    await expect.poll(() => h.host.calls.length).toBeGreaterThan(0)
    await p.locator(".translate-action").click()
    await expect(p.locator(".translate-action")).toContainText("翻译网页")
    await h.page.locator("h1").evaluate((n) => {
      n.textContent = "New heading"
    })
    await p.locator(".translate-action").click()
    await expect(h.page.locator("h1 " + out)).toHaveText("译文 · New heading")
    await expect(h.page.locator(out)).toHaveCount(6)
  } finally {
    await h.close()
  }
})
test("model text remains inert and only the selected host receives the key", async () => {
  const h = await rig("/")
  try {
    const p = await h.open()
    const payload = '<img src=x onerror="window.executed=true"><svg onload=alert(1)>'
    h.host.state.custom = () => payload
    await configure(p, h.host.origin + "/v1", { key: "test-only-marker" })
    await p.locator(".translate-action").click()
    await expect(h.page.locator(out).first()).toHaveText(payload)
    expect(await h.page.locator(out + " img").count()).toBe(0)
    expect((await h.page.content()).includes("test-only-marker")).toBe(false)
    await p.getByRole("button", { name: "设置", exact: true }).click()
    await expect(p.getByLabel("API Key", { exact: true })).toHaveAttribute("type", "password")
    await p.getByLabel("API Endpoint").fill("https://example.org/v1")
    await expect(p.getByLabel("API Key", { exact: true })).toHaveValue("")
    await p.getByLabel("API Endpoint").fill("http://unsafe.invalid")
    await p.getByRole("button", { name: "保存" }).click()
    await expect(p.locator(".notice")).toContainText("HTTPS")
  } finally {
    await h.close()
  }
})
test("errors use local wording and per-page retry restores service", async () => {
  const h = await rig()
  try {
    h.host.state.status = 401
    const p = await h.open()
    await configure(p, h.host.origin)
    await p.locator(".translate-action").click()
    await expect(p.locator(".notice").first()).toContainText("API Key")
    await expect(h.page.locator(out)).toHaveCount(0)
    h.host.state.status = 200
    await p.getByRole("button", { name: "重试" }).click()
    await expect(h.page.locator(out)).toHaveCount(6)
    await expect(p.locator("button.link")).toBeHidden()
  } finally {
    await h.close()
  }
})
test("no offscreen request on launch; scroll to reach the last block", async () => {
  const h = await rig()
  try {
    h.host.pages.set(
      "/long",
      html(
        "<main>" +
          Array.from({ length: 3000 }, (_, i) => "<p>Block " + i + " is correct.</p>").join("") +
          "</main>",
      ),
    )
    await h.goto("/long")
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    expect(h.host.calls.length).toBe(0)
    await p.locator(".translate-action").click()
    await expect(h.page.locator("p").first().locator(out)).toHaveCount(1)
    expect(h.host.calls.flatMap((c) => c.texts).length).toBeLessThan(80)
    await expect(h.page.locator("p").last().locator(out)).toHaveCount(0)
    await h.page.locator("p").last().scrollIntoViewIfNeeded()
    await expect(h.page.locator("p").last().locator(out)).toContainText("2999")
    expect(h.host.calls.flatMap((c) => c.texts).length).toBeLessThan(160)
  } finally {
    await h.close()
  }
})
test("display and language changes retranslate the visible page, including after a new popup", async () => {
  const h = await rig()
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    await p.locator(".translate-action").click()
    await expect(h.page.locator(out)).toHaveCount(6)
    await p.getByLabel("译文语言").selectOption("ja")
    await expect.poll(() => h.host.calls.length).toBeGreaterThan(1)
    await expect(h.page.locator(out).first()).toHaveAttribute("lang", "ja")
    await p.close()
    const again = await h.open()
    await expect(again.getByLabel("译文语言")).toHaveValue("ja")
    await expect(again.locator(".translate-action")).toContainText("恢复原文")
    await again.locator(".translate-action").click()
    await expect(h.page.locator(out)).toHaveCount(0)
  } finally {
    await h.close()
  }
})
test("light theme, English, text translation, fallback protocol and reduced motion", async () => {
  const h = await rig()
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/list", { protocol: "list" })
    await p.getByRole("button", { name: "设置", exact: true }).click()
    await p.getByText("输入与外观", { exact: false }).click()
    await p.getByLabel("外观", { exact: true }).selectOption("light")
    await p.getByLabel("界面语言", { exact: true }).selectOption("en")
    await p.getByRole("button", { name: "保存", exact: true }).click()
    await expect(p.locator("html")).toHaveAttribute("data-theme", "light")
    await expect(p.locator(".translate-action")).toContainText("Translate page")
    await p.emulateMedia({ reducedMotion: "reduce" })
    await p.getByRole("button", { name: "Captions", exact: true }).click()
    await shot(p, "light-detail")
    expect(await p.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true)
    await p.getByRole("button", { name: "Translate text", exact: true }).click()
    await p.locator("textarea").fill("Good morning.")
    await p.getByRole("button", { name: "Translate", exact: true }).click()
    await expect(p.locator(".translation")).toHaveText("早上好。")
    expect(h.host.calls[0].path).toBe("/list")
  } finally {
    await h.close()
  }
})

test("a new install speaks the browser's language until the user picks one", async () => {
  const h = await rig("/", false, "ja-JP")
  try {
    let p = await h.open()
    await expect(p.locator("html")).toHaveAttribute("lang", "en")
    await p.getByRole("button", { name: "Free", exact: true }).click()
    await p.getByRole("radio", { name: "Google", exact: true }).check()
    await p.getByRole("button", { name: "Save", exact: true }).click()
    await expect(p.locator(".translate-action")).toContainText("Translate page")
    // Saving keeps following. It does not freeze today's language.
    expect((await h.saved()).prefs.locale).toBe("system")
    const f = await floatControls(h.page)
    await expect.poll(f.names).toEqual(["Translate page"])
    await p.getByRole("button", { name: "Settings", exact: true }).click()
    await p.getByText("Input & appearance", { exact: false }).click()
    await expect(p.getByLabel("Language", { exact: true })).toHaveValue("system")
    await p.getByLabel("Language", { exact: true }).selectOption("zh")
    await p.getByRole("button", { name: "Save", exact: true }).click()
    await expect(p.locator(".translate-action")).toContainText("翻译网页")
    await expect.poll(f.names).toEqual(["翻译网页"])
  } finally {
    await h.close()
  }
})

test("a chapter split with BR elements uses the visible range instead of dispatching the entire book", async () => {
  const h = await rig()
  try {
    h.host.pages.set(
      "/chapter",
      html(
        "<main><div id=chapter>" +
          Array.from({ length: 800 }, (_, i) => "Sentence " + i + ".").join("<br>") +
          "</div></main>",
      ),
    )
    await h.goto("/chapter")
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    const before = await h.page.locator("#chapter").innerHTML()
    await p.locator(".translate-action").click()
    await expect(h.page.locator(out).first()).toContainText("Sentence 0")
    expect(h.host.calls.flatMap((c) => c.texts).length).toBeLessThan(80)
    await h.page.evaluate(() => scrollTo(0, document.body.scrollHeight))
    await expect(h.page.locator(out).last()).toContainText("Sentence 799")
    expect(h.host.calls.flatMap((c) => c.texts).length).toBeLessThan(160)
    await p.locator(".translate-action").click()
    await expect(h.page.locator(out)).toHaveCount(0)
    expect(await h.page.locator("#chapter").innerHTML()).toBe(before)
  } finally {
    await h.close()
  }
})

test("prioritize real article paragraphs and leave toolbar, sidebar and notifications alone", async () => {
  const h = await rig()
  try {
    h.host.pages.set(
      "/landmarks",
      html(
        "<header>site chrome</header><main><div role=toolbar>toolbar</div><table><tr><td>main chrome</td></tr></table><article><h1>The morning train</h1><div role=button>skip</div><p>All the windows were open.</p><nav>unrelated</nav><p data-private>private note</p></article><aside>sidebar</aside></main>",
      ),
    )
    await h.goto("/landmarks")
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    await p.locator(".translate-action").click()
    await expect(h.page.locator("article " + out)).toHaveCount(2)
    expect(h.host.calls.flatMap((c) => c.texts).sort()).toEqual([
      "All the windows were open.",
      "The morning train",
    ])
  } finally {
    await h.close()
  }
})
