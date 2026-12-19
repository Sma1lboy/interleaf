import { test, expect, type Locator } from "@playwright/test"
import { rig, configure } from "./rig"
import { html } from "./sample"
async function press(el: Locator) {
  for (let i = 0; i < 3; i++) await el.press("Space")
}
test("typing while the request runs and Escape cancel without touching the user's edit", async () => {
  const h = await rig("/input")
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    h.host.state.delay = 400
    const f = h.page.locator("textarea")
    await f.fill("明天见。")
    await press(f)
    await expect.poll(() => h.host.calls.length).toBe(1)
    await f.press("x")
    await expect(f).toHaveValue("明天见。x")
    const sub = h.page.getByLabel("Subject")
    await sub.fill("Good morning.")
    await press(sub)
    await expect.poll(() => h.host.calls.length).toBe(2)
    await sub.press("Escape")
    const other = h.page.locator(".editable")
    await other.fill("明天见。")
    await other.press("End")
    await press(other)
    await expect(other).toHaveText("See you tomorrow.")
    await expect(f).toHaveValue("明天见。x")
    await expect(sub).toHaveValue("Good morning.")
  } finally {
    await h.close()
  }
})
test("spaces behave normally outside the trigger, during IME and when disabled", async () => {
  const h = await rig("/input")
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    const f = h.page.locator("textarea")
    await f.fill("Keep all spaces.")
    await f.press("Space")
    await f.press("Space")
    await expect(f).toHaveValue("Keep all spaces.  ")
    await f.press("Shift+Space")
    await expect(f).toHaveValue("Keep all spaces.   ")
    await f.evaluate((e) => e.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true })))
    await press(f)
    await f.evaluate((e) => e.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true })))
    await expect(f).toHaveValue("Keep all spaces.      ")
    await p.getByRole("switch", { name: "输入框翻译" }).click()
    await expect.poll(async () => (await h.saved()).prefs.input).toBe(false)
    await press(f)
    await expect(f).toHaveValue("Keep all spaces.         ")
    expect(h.host.calls.length).toBe(0)
  } finally {
    await h.close()
  }
})
test("an input inside an iframe, with language override and native input events", async () => {
  const h = await rig()
  try {
    h.host.pages.set("/frame", html('<iframe width="800" height="640" src="/input"></iframe>'))
    await h.goto("/frame")
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    await p.getByRole("button", { name: "设置", exact: true }).click()
    await p.locator("summary").last().click()
    await p.getByLabel("输入框译为").selectOption("fr")
    await p.getByRole("button", { name: "保存" }).click()
    await expect(p.locator(".tools")).toBeVisible()
    expect((await h.saved()).prefs.inputTo).toBe("fr")
    const f = h.page.frameLocator("iframe").locator("textarea")
    await f.fill("Good morning.")
    await f.evaluate((el) =>
      el.addEventListener("input", () => {
        el.setAttribute("data-copy", (el as HTMLTextAreaElement).value)
      }),
    )
    await press(f)
    await expect(f).toHaveValue("早上好。")
    await expect(f).toHaveAttribute("data-copy", "早上好。")
  } finally {
    await h.close()
  }
})
test("space keystrokes synthesized by a website and private input types cannot submit text", async () => {
  const h = await rig("/input")
  try {
    const p = await h.open()
    await configure(p, h.host.origin + "/v1")
    const f = h.page.locator("textarea")
    await f.fill("No network please.  ")
    await f.evaluate((node) => {
      for (let i = 0; i < 3; i++)
        node.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }))
    })
    await expect(f).toHaveValue("No network please.  ")
    await h.page.evaluate(() => {
      const node = document.createElement("input")
      node.autocomplete = "cc-number"
      node.id = "card"
      document.body.prepend(node)
    })
    const card = h.page.locator("#card")
    await card.fill("No network please.")
    await press(card)
    await expect(card).toHaveValue("No network please.   ")
    expect(h.host.calls.length).toBe(0)
  } finally {
    await h.close()
  }
})

test("rich editors keep existing mentions and formatting outside the cursor text", async () => {
  const h = await rig("/input")
  try {
    await configure(await h.open(), h.host.origin + "/v1")
    const field = h.page.locator(".editable")
    await field.evaluate((node) => {
      node.innerHTML =
        '<strong>Earlier</strong> <span contenteditable="false" data-mention="1">@Reviewer</span> 明天见。'
      const range = document.createRange()
      range.selectNodeContents(node)
      range.collapse(false)
      node.focus()
      const sel = getSelection()!
      sel.removeAllRanges()
      sel.addRange(range)
    })
    await press(field)
    await expect(field).toContainText("See you tomorrow.")
    await expect(field.locator("strong")).toHaveText("Earlier")
    await expect(field.locator("[data-mention]")).toHaveText("@Reviewer")
    expect(h.host.calls.flatMap((c) => c.texts)).toEqual(["明天见。"])
  } finally {
    await h.close()
  }
})

test("a plain textarea inside an open shadow root translates without modifying surrounding content", async () => {
  const h = await rig("/input")
  try {
    await configure(await h.open(), h.host.origin + "/v1")
    await h.page.evaluate(() => {
      const root = document.createElement("section")
      root.id = "component"
      root.attachShadow({ mode: "open" }).innerHTML = "<textarea></textarea>"
      document.body.prepend(root)
    })
    const field = h.page.locator("#component textarea")
    await field.fill("  Good morning.")
    await press(field)
    await expect(field).toHaveValue("  早上好。")
    expect(h.host.calls.flatMap((c) => c.texts)).toEqual(["Good morning."])
  } finally {
    await h.close()
  }
})
test("Chinese messages with long API names automatically go to English, English goes to Chinese", async () => {
  const h = await rig("/input")
  try {
    await configure(await h.open(), h.host.origin + "/list", { protocol: "list" })
    const f = h.page.locator("textarea")
    await f.fill("这个 API endpoint 怎么用？")
    await press(f)
    await expect(f).toHaveValue(/译文/)
    await f.fill("A story named 你好.")
    await press(f)
    await expect(f).toHaveValue(/译文/)
    expect(h.host.calls.map((r) => r.target)).toEqual(["en", "zh-CN"])
  } finally {
    await h.close()
  }
})
