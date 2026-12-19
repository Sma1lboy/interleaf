import { test } from "node:test"
import assert from "node:assert/strict"
import { setTimeout as wait } from "node:timers/promises"
import { TranslationQueue } from "../../src/background/queue"
import { localService, type Pair } from "../../src/core/model"
const pair: Pair = { from: "auto", to: "zh-CN" }
const noCancel = new AbortController().signal
test("deduplicate requests, isolate cache by document, target, and purpose", async () => {
  const batches: string[][] = []
  const q = new TranslationQueue(localService, async (_, p) => {
    batches.push(p.texts)
    return p.texts.map((t) => "译" + t)
  })
  const get = (t: string, scope: string) => q.request(t, pair, "page", noCancel, scope)
  assert.deepEqual(await Promise.all([get("a", "0"), get("b", "0"), get("a", "0")]), ["译a", "译b", "译a"])
  assert.deepEqual(batches, [["a", "b"]])
  await get("a", "0")
  assert.equal(batches.length, 1)
  await get("a", "1")
  await q.request("a", { ...pair, to: "ko" }, "page", noCancel, "0")
  for (let i = 0; i < 2; i++) await q.request("a", pair, "input", noCancel, "0")
  assert.equal(batches.length, 5)
  assert.equal(q.size, 0)
  q.reset()
})
test("cancel pending work, preserve other listeners, stop underlying fetch when unused", async () => {
  let calls = 0,
    aborts = 0
  const started = Promise.withResolvers<void>()
  const q = new TranslationQueue(localService, async (_, p, s) => {
    calls++
    started.resolve()
    s.addEventListener("abort", () => aborts++)
    await wait(30)
    return p.texts
  })
  const c = new AbortController()
  const a = q.request("hello", pair, "page", c.signal)
  const b = q.request("hello", pair, "page", noCancel)
  const early = q.request("stopped", pair, "page", c.signal)
  c.abort()
  await assert.rejects(a, /canceled/)
  await assert.rejects(early, /canceled/)
  await started.promise
  assert.equal(await b, "hello")
  assert.equal(calls, 1)
  assert.equal(aborts, 0)
  const d = new AbortController()
  const late = q.request("late", pair, "page", d.signal)
  while (calls < 2) await wait(3)
  d.abort()
  await assert.rejects(late, /canceled/)
  assert.equal(aborts, 1)
  assert.equal(q.size, 0)
  q.reset()
})
test("reserve a slot for input and captions under long page load", async () => {
  const gate = Promise.withResolvers<void>()
  const first = Promise.withResolvers<void>()
  let active = 0,
    max = 0
  const started: string[] = []
  const q = new TranslationQueue(localService, async (_, p) => {
    active++
    max = Math.max(max, active)
    started.push(p.purpose)
    if (active === 3) first.resolve()
    if (p.purpose === "page") await gate.promise
    active--
    return p.texts
  })
  const jobs = Array.from({ length: 38 }, (_, i) => q.request("paragraph " + i, pair, "page", noCancel))
  await first.promise
  assert.equal(await q.request("fast", pair, "caption", noCancel), "fast")
  gate.resolve()
  assert.equal((await Promise.all(jobs)).length, 38)
  assert.equal(started[3], "caption")
  assert.equal(max, 4)
  q.reset()
})
test("malformed batches split on same endpoint, authentication failure stops queue", async () => {
  let calls = 0
  const q = new TranslationQueue(localService, async (_, p) => {
    calls++
    return p.texts.length > 1 ? [] : p.texts
  })
  const items = ["a", "b", "c"]
  assert.deepEqual(await Promise.all(items.map((t) => q.request(t, pair, "page", noCancel))), items)
  assert.equal(calls, 5)
  q.reset()
  let attempts = 0
  const broken = new TranslationQueue(localService, async () => {
    attempts++
    throw Error("auth")
  })
  await assert.rejects(broken.request("a", pair, "input", noCancel), /auth/)
  await assert.rejects(broken.request("b", pair, "page", noCancel), /auth/)
  assert.equal(attempts, 1)
  broken.reset()
})
