import type { Language, Pair, Service, Source } from "./model"

// These are fixed destinations. A saved API URL, model or credential is never part of a free request.
export const freeSources = {
  // On this computer. It has no address.
  chrome: { name: "Chrome", url: "", gap: 0, batch: 8 },
  google: {
    name: "Google",
    url: "https://translate.googleapis.com/translate_a/single",
    gap: 180,
    batch: 8,
  },
  mymemory: {
    name: "MyMemory",
    url: "https://api.mymemory.translated.net/get",
    gap: 350,
    batch: 1,
  },
  apertium: {
    name: "Apertium",
    url: "https://www.apertium.org/apy/translate",
    gap: 300,
    batch: 1,
  },
  index: {
    name: "Bilibili Index",
    url: "http://127.0.0.1:8788/translate",
    gap: 450,
    batch: 6,
  },
} as const
export type FreeSource = keyof typeof freeSources
export function isFree(value: unknown): value is FreeSource {
  return typeof value === "string" && Object.hasOwn(freeSources, value)
}
export function freeService(protocol: FreeSource): Service {
  return { protocol, url: freeSources[protocol].url, model: "", key: "" }
}
export function usesPublicCors(entry: { url: string; protocol?: unknown }) {
  return isFree(entry.protocol) && entry.protocol !== "index" && entry.url === freeSources[entry.protocol].url
}

// Restrict Apertium to bidirectional pairs in its public /listPairs and the extension's languages.
const iso = {
  en: "eng",
  es: "spa",
  fr: "fra",
  it: "ita",
  pt: "por",
  ru: "rus",
  uk: "ukr",
  da: "dan",
  sv: "swe",
  no: "nob",
  id: "ind",
  ms: "zlm",
} as const
const routes = ["en-es", "fr-es", "it-es", "pt-es", "ru-uk", "da-sv", "da-no", "sv-no", "id-ms"]
export const apertiumLanguages = Object.keys(iso) as Language[]
export function apertiumSources(target: Source) {
  return apertiumLanguages.filter(
    (id) => routes.includes(id + "-" + target) || routes.includes(target + "-" + id),
  )
}
export function apertiumCode(language: Source) {
  return iso[language as keyof typeof iso]
}
export function selectApertiumPair(pair: Pair): Pair {
  const to = apertiumSources(pair.to).length ? pair.to : pair.from === "es" ? "en" : "es"
  const sources = apertiumSources(to)
  return { from: pair.from !== "auto" && sources.includes(pair.from) ? pair.from : sources[0], to }
}
