import assert from "node:assert/strict"
import { test } from "node:test"
import { readable, inputPair, pieces, scriptOf } from "../../src/core/language"
import { defaults, validPair, validPrefs } from "../../src/core/model"
test("input language reverses naturally, with manual override", () => {
  assert.equal(inputPair("你好，世界", defaults.prefs).to, "en")
  assert.equal(inputPair("Hello world", defaults.prefs).to, "zh-CN")
  assert.equal(inputPair("你好，世界", { ...defaults.prefs, from: "fr" }).to, "fr")
  assert.equal(inputPair("Hello world", { ...defaults.prefs, inputTo: "de" }).to, "de")
  assert.equal(scriptOf("こんにちは世界"), "ja")
  assert.equal(scriptOf("안녕하세요"), "ko")
  assert.equal(scriptOf("Hello world"), null)
})
test("never split a surrogate pair, drop whitespace or lose characters at chunk boundaries", () => {
  const s = ["The clouds are so low. ", "A longer sentence follows. ", "高山流水。", "𠮷野家", "🌧"]
    .join("")
    .repeat(320)
  const chunked = pieces(s, 93)
  assert.equal(chunked.join(""), s)
  assert.ok(chunked.every((p) => p.length <= 93 && !/[\uD800-\uDBFF]$/.test(p)))
  assert.equal(pieces("a").length, 1)
})
test("non-prose and accidental credentials are ignored; settings reject invalid language pairs", () => {
  for (const sample of [
    "123456",
    "https://example.org",
    "test@example.net",
    "abc".repeat(30),
    "sk-testtesttesttest",
  ])
    assert.equal(readable(sample), false)
  assert.equal(readable("a line of text."), true)
  assert.equal(validPair({ from: "auto", to: "auto" }), false)
  assert.equal(validPair({ from: "de", to: "de" }), false)
  assert.equal(validPair({ from: "__proto__", to: "en" }), false)
  assert.equal(validPrefs(defaults.prefs), true)
})
