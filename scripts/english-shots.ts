import { expect, type Page } from "@playwright/test"
import { mkdirSync, writeFileSync } from "node:fs"
import { openSamples } from "../demo/server"
import { floatControls } from "../tests/e2e/float-controls"
import { rig } from "../tests/e2e/rig"

// The English store images and README: the same demo page, English interface, English to Spanish.
// Uses local sample translations only. Run `npm run demo:media` first.
const out = "docs/evidence/0.2.0/en"
mkdirSync(out, { recursive: true })
const spanish: Record<string, string> = {
  "The morning train": "El tren de la mañana",
  "Along the river": "A lo largo del río",
  "A quiet journey by rail": "Un tranquilo viaje en tren",
  "Notes from the railway": "Notas desde el ferrocarril",
  "We left the station just before sunrise.": "Salimos de la estación justo antes del amanecer.",
  "The fields were still covered in mist.": "Los campos seguían cubiertos de niebla.",
  "At the first bend, a heron lifted from the reeds.":
    "En la primera curva, una garza alzó el vuelo entre los juncos.",
  "We watched the hills turn gold.": "Vimos cómo las colinas se teñían de oro.",
  "The morning train crosses the river at sunrise.": "El tren de la mañana cruza el río al amanecer.",
  "We left the station just before sunrise. A thin line of mist still hung above the river.":
    "Salimos de la estación justo antes del amanecer. Una fina línea de niebla flotaba aún sobre el río.",
  "At the first bend, a heron lifted from the reeds. We watched its shadow slip across the water until the train pulled ahead.":
    "En la primera curva, una garza alzó el vuelo entre los juncos. Vimos su sombra deslizarse sobre el agua hasta que el tren la dejó atrás.",
  "All the windows were open. From our carriage, the old road looked like a silver thread running between the hills.":
    "Todas las ventanas estaban abiertas. Desde nuestro vagón, el viejo camino parecía un hilo de plata entre las colinas.",
  "By the time we reached the next station, the mountains were behind us. Someone down the aisle had started making coffee.":
    "Cuando llegamos a la siguiente estación, las montañas ya habían quedado atrás. Alguien en el pasillo había empezado a hacer café.",
  "I’m taking the train to the riverside first thing tomorrow. See you on the platform.":
    "Mañana a primera hora tomo el tren hacia la ribera. Nos vemos en el andén.",
}
const demoText: [string, string][] = [
  ["[data-tab=read]", "Webpage"],
  ["[data-tab=input]", "Text box"],
  ["[data-tab=video]", "Video"],
  ["#cc", "Captions"],
  ["#speech", "No captions"],
  ["label[for=message]", "To a friend"],
  ["#reset", "Reset"],
  [".foot span", "⌘ Z to undo"],
]
const guides = {
  read: "Click the button on the right to translate. Click again to restore the page.",
  input: "Press Space three times at the end of the text. Esc cancels.",
  video: "Play the video, then turn on Captions in the extension.",
}
const desktop = { width: 1360, height: 875 }
const missing = new Set<string>()

async function capture(light: boolean) {
  const colorScheme = light ? "light" : "dark"
  const site = await openSamples()
  const h = await rig("/", false, "en-US")
  const t = h.page
  const suffix = light ? "-light" : ""
  h.ctx.on("page", (p) => void p.emulateMedia({ colorScheme }).catch(() => {}))
  await t.emulateMedia({ colorScheme })
  const snap = async (p: Page, name: string) => {
    const session = await h.ctx.newCDPSession(p)
    const { data } = await session.send("Page.captureScreenshot", { format: "webp", quality: 82 })
    await session.detach()
    writeFileSync(`${out}/${name}${suffix}.webp`, Buffer.from(data, "base64"))
    // Nothing Chinese may be left on an English picture.
    const text = await p.evaluate(() => document.body.innerText)
    expect(text, name).not.toMatch(/\p{Script=Han}/u)
  }
  const guide = (key: keyof typeof guides) =>
    t.locator("#guide").evaluate((el, text) => (el.textContent = text), guides[key])
  try {
    await h.worker.evaluate((dict) => {
      globalThis.fetch = async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input))
        if (url.hostname !== "translate.googleapis.com") throw new Error("Unexpected destination")
        const lines = new URLSearchParams(String(init?.body)).get("q")!.split("\n")
        const trans = lines.map((s) => {
          const hit = dict[s.replace(/\s+/g, " ").trim()]
          if (!hit) ((globalThis as any).untranslated ??= []).push(s)
          return hit ?? s
        })
        return Response.json({ sentences: [{ trans: trans.join("\n") }] })
      }
    }, spanish)
    await t.setViewportSize(desktop)
    await t.goto(site.origin + "/")
    await t.evaluate((pairs) => {
      for (const [selector, text] of pairs) document.querySelector(selector)!.textContent = text
      document.querySelector("#open")!.firstChild!.textContent = "Open extension "
      const box = document.querySelector<HTMLTextAreaElement>("#message")!
      box.value = "I’m taking the train to the riverside first thing tomorrow. See you on the platform."
    }, demoText)
    await guide("read")
    const f = await floatControls(t)
    const p = await h.open()
    await p.getByRole("button", { name: "Free", exact: true }).click()
    await p.getByRole("radio", { name: "Google" }).check()
    await p.getByRole("button", { name: "Save", exact: true }).click()
    await p.getByLabel("Target language").selectOption("es")
    await expect(p.locator(".status")).toContainText("Google")
    await p.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await p.mouse.move(1, 1)
    await p.waitForTimeout(400)
    writeFileSync(`${out}/main${suffix}.png`, await p.locator("body").screenshot({ animations: "disabled" }))
    expect(await p.locator("body").innerText()).not.toMatch(/\p{Script=Han}/u)
    await p.close()

    await t.bringToFront()
    await f.hover()
    await f.click()
    await expect(t.locator("article h1 [data-rove-translate=line]")).toHaveText("El tren de la mañana")
    await expect(t.locator("article p [data-rove-translate=line]")).toHaveCount(4)
    await f.hover()
    await t.waitForTimeout(300)
    if (light) await snap(t, "float-active")
    await t.mouse.move(20, 106)
    await t.waitForTimeout(400)
    if (!light) await snap(t, "sample-translated")

    if (light) {
      await t.locator("[data-tab=input]").click()
      // The demo sets its own Chinese hint on hashchange.
      await t.waitForTimeout(150)
      await guide("input")
      await t.mouse.move(2, 90)
      const field = t.locator("#message")
      for (let k = 0; k < 3; k++) await field.press("Space")
      await expect(field).toHaveValue(/andén/)
      await t.waitForTimeout(300)
      await snap(t, "input")

      const opts = await h.ctx.newPage()
      await opts.setViewportSize({ width: 1040, height: 685 })
      await opts.goto(h.base + "/settings.html")
      await opts.getByRole("radio", { name: "Google" }).waitFor()
      await snap(opts, "options")

      const reader = await h.ctx.newPage()
      await reader.setViewportSize({ width: 1360, height: 950 })
      await reader.goto(h.base + "/pdf.html")
      await reader.locator(".empty").waitFor()
      await reader.locator("#file").setInputFiles(".local/demo/field-notes.pdf")
      const first = reader.locator('[data-n="1"]')
      await expect(first.locator(".right")).toContainText("El tren de la mañana")
      await expect(first).toHaveAttribute("data-translated", /[1-9]/)
      await first.locator(".text-block").filter({ hasText: "garza" }).first().hover()
      await expect(first.locator(".pair-link")).toBeAttached()
      await reader.waitForTimeout(900) // Let the line finish drawing.
      await snap(reader, "pdf")
    } else {
      await t.locator("[data-tab=video]").click()
      await t.waitForTimeout(150)
      await guide("video")
      const panel = await h.open()
      await panel.getByRole("switch", { name: "Captions" }).click()
      const video = t.locator("video")
      await video.evaluate(async (v: HTMLVideoElement) => {
        v.currentTime = 0.45
        await v.play()
      })
      await t.mouse.move(10, 110)
      await t.waitForTimeout(2820)
      await expect.poll(f.visible).toContain("al amanecer")
      await snap(t, "film")
    }
    for (const s of await h.worker.evaluate(() => (globalThis as any).untranslated ?? [])) missing.add(s)
  } finally {
    await h.close(false)
    await (site as { close?: () => unknown }).close?.()
  }
}
await capture(true)
await capture(false)
if (missing.size) console.log("No sample translation for:", [...missing])
process.exit()
