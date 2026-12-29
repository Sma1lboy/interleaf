import { test } from "node:test"
import assert from "node:assert/strict"
import { setTimeout as wait } from "node:timers/promises"
import { normalize, resolveAPI } from "../../src/core/endpoint"
import {
  freeSources,
  freeService,
  usesPublicCors,
  selectApertiumPair,
  apertiumSources,
  apertiumLanguages,
  type FreeSource,
} from "../../src/core/free"
import { requestFor, readTranslations, type Payload } from "../../src/background/transport"
import { TranslationQueue } from "../../src/background/queue"
import { pieces } from "../../src/core/language"
import { defaults, localService, safeSettings } from "../../src/core/model"

const p: Payload = { purpose: "page", from: "auto", to: "zh-CN", texts: ["Good morning."] }
const token = "do-not-transfer"
const custom = { ...localService, key: token, url: "https://client.example/v1" }
const signal = new AbortController().signal

test("free requests pin the destination and never reuse an API credential, model or URL", () => {
  assert.throws(() => requestFor(freeService("chrome"), p), /params/) // It never makes a request.
  for (const id of (Object.keys(freeSources) as FreeSource[]).filter((id) => id !== "chrome")) {
    const mixed = { ...custom, protocol: id }
    assert.deepEqual(normalize(mixed), freeService(id))
    assert.equal(resolveAPI(mixed).url, freeSources[id].url)
    const request = requestFor(mixed, id === "apertium" ? { ...p, from: "en", to: "es" } : p)
    const destination = new URL(request.url)
    assert.equal(destination.origin + destination.pathname, freeSources[id].url)
    assert.equal(usesPublicCors(mixed), false)
    assert.equal(usesPublicCors(freeService(id)), id !== "index")
    assert.equal(Object.hasOwn(request.headers, "Authorization"), false)
    assert.doesNotMatch(
      JSON.stringify(request),
      /do-not-transfer|client\.example|auto\/gpt-6-luna|x-api-key/i,
    )
    assert.doesNotMatch(request.url, /morning/)
    assert.doesNotMatch(
      JSON.stringify(safeSettings({ ...defaults, custom, service: freeService(id) })),
      /do-not-transfer|client\.example|127\.0\.0\.1/,
    )
  }
})
test("Google line batching aligns returned sentences, detects missing items, and keeps multiline input intact", () => {
  const req = requestFor(freeService("google"), { ...p, texts: ["The train.", "The river."] })
  const form = new URLSearchParams(req.body)
  assert.equal(form.get("q"), "The train.\nThe river.")
  assert.equal(new URL(req.url).searchParams.get("tl"), "zh-CN")
  const good = { sentences: [{ trans: "火车。\n" }, { trans: "河流。" }] }
  assert.deepEqual(readTranslations(good, 2, "google"), ["火车。", "河流。"])
  assert.deepEqual(readTranslations(good, 1, "google"), ["火车。\n河流。"])
  assert.throws(() => readTranslations({ sentences: [{ trans: "one" }] }, 2, "google"), /malformed/)
  assert.throws(() => readTranslations({ sentences: [{}] }, 1, "google"), /free/)
  assert.throws(() => requestFor(freeService("google"), { ...p, texts: ["a\nb", "c"] }), /params/)
})
test("MyMemory honors the UTF-8 limit, retains paragraph boundaries and does not display quota responses", () => {
  const s = "汉".repeat(165) + "⟦123⟧" + ("🍊".repeat(197) + " river. 𠮷野家。").repeat(10) + "⟦/123⟧"
  const parts = pieces(s, 2100, 500)
  assert.equal(parts.join(""), s)
  assert.ok(parts.every((x) => Buffer.byteLength(x) <= 500 && !/[\uD800-\uDBFF]$|⟦\/?\d*$/u.test(x)))
  assert.throws(() => requestFor(freeService("mymemory"), { ...p, texts: [s] }), /size/)
  const body = new URLSearchParams(requestFor(freeService("mymemory"), p).body)
  assert.equal(body.get("langpair"), "autodetect|zh-CN")
  assert.deepEqual(
    readTranslations(
      { responseStatus: "200", responseData: { translatedText: "L&#39;air &amp; la mer &lt;b&gt;" } },
      1,
      "mymemory",
    ),
    ["L'air & la mer <b>"],
  )
  for (const data of [
    { responseStatus: 429 },
    { responseStatus: "200", quotaFinished: true },
    { responseStatus: 200, responseData: { translatedText: "MYMEMORY WARNING: limit" } },
  ])
    assert.throws(() => readTranslations(data, 1, "mymemory"), /quota/)
})
test("only advertised reciprocal Apertium pairs are selected and encoded", () => {
  assert.deepEqual(selectApertiumPair(p), { from: "en", to: "es" })
  assert.deepEqual(selectApertiumPair({ ...p, to: "uk" }), { from: "ru", to: "uk" })
  assert.throws(() => requestFor(freeService("apertium"), p), /pair/)
  for (const from of apertiumLanguages) {
    for (const to of apertiumSources(from)) {
      assert.ok(apertiumSources(to).includes(from))
      const args = new URLSearchParams(requestFor(freeService("apertium"), { ...p, from, to }).body)
      assert.match(args.get("langpair")!, /^[a-z]{3}\|[a-z]{3}$/)
      assert.equal(args.get("format"), "txt")
    }
  }
  assert.deepEqual(
    readTranslations(
      { responseStatus: 200, responseData: { translatedText: "Buenos días." } },
      1,
      "apertium",
    ),
    ["Buenos días."],
  )
})
test("a batch mismatch is split on the selected service, canceled work never reaches the provider", async () => {
  const sent: string[][] = []
  const q = new TranslationQueue(freeService("google"), async (service, payload) => {
    assert.equal(service.protocol, "google")
    sent.push(payload.texts)
    if (payload.texts.length > 1) throw new Error("malformed")
    return payload.texts.map((t) => "译" + t)
  })
  const two = Promise.all(["A", "B"].map((s) => q.request(s, p, "page", signal)))
  const c = new AbortController()
  const pending = q.request("discarded", p, "pdf", c.signal)
  await wait(35)
  c.abort()
  await assert.rejects(pending, /canceled/)
  assert.deepEqual(await two, ["译A", "译B"])
  assert.deepEqual(sent, [["A", "B"], ["A"], ["B"]])
  assert.equal(q.size, 0)
  q.reset()
})
test("a returned quota error drains work without switching to another provider", async () => {
  let count = 0
  const q = new TranslationQueue(freeService("mymemory"), async (service) => {
    assert.equal(service.protocol, "mymemory")
    count++
    throw new Error("quota")
  })
  const done = await Promise.allSettled(
    Array.from({ length: 40 }, (_, i) => q.request("line " + i, p, "page", signal)),
  )
  assert.equal(count, 1)
  assert.ok(done.every((item) => item.status === "rejected" && item.reason.message === "quota"))
  await assert.rejects(q.request("one more", p, "text", signal), /quota/)
  assert.equal(q.size, 0)
  q.reset()
})
test("while a free provider is pacing its requests, subtitles can jump ahead of reading", async () => {
  const started = Promise.withResolvers<void>()
  const sequence: string[] = []
  const q = new TranslationQueue(freeService("google"), async (_, payload) => {
    sequence.push(payload.purpose)
    started.resolve()
    return payload.texts
  })
  const before = Array.from({ length: 16 }, (_, i) => q.request("Line " + i, p, "page", signal))
  await started.promise
  await q.request("Now playing", p, "caption", signal)
  await Promise.all(before)
  assert.deepEqual(sequence, ["page", "caption", "page"])
  q.reset()
})
