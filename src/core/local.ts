import { fail } from "./errors"
import { scriptOf } from "./language"
import { isLanguage, type Language, type Pair } from "./model"

// Chrome's own translator. It runs on this computer, so no text leaves it and nothing limits the rate.
// Every language needs a pack. Chrome downloads one per click, and the click has to be in an extension page.
type Options = { sourceLanguage: string; targetLanguage: string }
interface Engine {
  translate(text: string, options?: { signal?: AbortSignal }): Promise<string>
}
interface Maker {
  availability(options: Options): Promise<"unavailable" | "downloadable" | "downloading" | "available">
  create(options: Options & { monitor?: (target: EventTarget) => void }): Promise<Engine>
}
const maker = () => (globalThis as typeof globalThis & { Translator?: Maker }).Translator
export type Pack = { from: Language; to: Language }
export const wantedKey = "pack-wanted"
export const standInKey = "google-stand-in"

const code = (id: Language) => (id === "zh-CN" ? "zh" : id === "zh-TW" ? "zh-Hant" : id)
const options = ({ from, to }: Pack): Options => ({ sourceLanguage: code(from), targetLanguage: code(to) })

export async function packState(pack: Pack) {
  return (
    (await maker()
      ?.availability(options(pack))
      .catch(() => undefined)) ?? "unavailable"
  )
}
export const hasTranslator = () => !!maker()
// Saving with "detect" picks the pack most pages need. Others are asked for when a page needs them.
export function firstPack({ from, to }: Pair): Pack {
  if (from !== "auto") return { from, to }
  return to === "en" ? { from: "zh-CN", to } : { from: "en", to }
}
// Call this straight from a click, before anything is awaited.
export async function downloadPack(pack: Pack, progress: (percent: number) => void) {
  const engine = maker()
  if (!engine) fail("noLocal")
  try {
    await engine.create({
      ...options(pack),
      monitor: (target) =>
        target.addEventListener("downloadprogress", (e) =>
          progress(Math.round((e as ProgressEvent).loaded * 100)),
        ),
    })
  } catch {
    fail((await packState(pack)) === "unavailable" ? "pair" : "pack")
  }
}
export function languageOf(tag: string): Language | undefined {
  if (/^zh-(?:hant|tw|hk)/i.test(tag)) return "zh-TW"
  const id = tag.toLowerCase().split("-")[0]
  const known = ({ zh: "zh-CN", iw: "he", nb: "no", nn: "no" } as Record<string, string>)[id] ?? id
  return isLanguage(known) ? known : undefined
}
async function detect(text: string) {
  const plain = text.replace(/⟦\/?\d+⟧/g, " ")
  const script = scriptOf(plain)
  if (script) return script
  const { isReliable, languages } = await chrome.i18n.detectLanguage(plain)
  return isReliable && languages[0] ? languageOf(languages[0].language) : undefined
}
const engines = new Map<string, Promise<Engine>>()
function open(pack: Pack) {
  const key = pack.from + ">" + pack.to
  let engine = engines.get(key)
  if (!engine) {
    engine = maker()!.create(options(pack))
    engines.set(key, engine)
    engine.catch(() => engines.delete(key))
  }
  return engine
}
export async function translateLocally(
  { from, to, texts }: Pair & { texts: string[] },
  signal: AbortSignal,
  want: (pack: Pack) => void,
): Promise<string[]> {
  if (!maker()) fail("noLocal")
  // One label can look like any language. What the batch is written in decides, unless the label's own pack is here.
  const main = from === "auto" ? ((await detect(texts.join("\n"))) ?? "en") : from
  const out: string[] = []
  for (const text of texts) {
    let source = main
    if (from === "auto") {
      const own = await detect(text)
      if (own && (own === to || (await packState({ from: own, to })) === "available")) source = own
    }
    if (source === to) {
      out.push(text)
      continue
    }
    const pack = { from: source, to }
    const state = await packState(pack)
    if (state === "unavailable") fail("pair")
    if (state !== "available") {
      want(pack)
      fail("pack")
    }
    const engine = await open(pack)
    // It joins lines, so give it one at a time.
    const lines: string[] = []
    for (const line of text.split("\n")) {
      if (signal.aborted) fail("canceled")
      lines.push(line.trim() ? await engine.translate(line, { signal }) : line)
    }
    out.push(lines.join("\n"))
  }
  return out
}
