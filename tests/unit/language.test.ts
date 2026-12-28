import assert from "node:assert/strict"
import { test } from "node:test"
import { readable, inputPair, pieces, scriptOf } from "../../src/core/language"
import { defaults, isChinese, localize, validPair, validPrefs } from "../../src/core/model"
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
test("smart direction respects Chinese surrounding English model names, paths, numbers, and product names", () => {
  for (const text of [
    "这个 API endpoint 怎么用？",
    "请把 model 改为 gpt-6-luna。",
    "Rove 与 TUI 的 UI 要统一",
    "我在修 GPU bug",
    "AGENTS.md 里的 policy 应该用中文写。",
    "这个 Chrome extension 好用吗？",
    "帮我查看本机安装的browser extensions",
    "给我 GitHub PR 地址",
    "把 `feature/workflow-capture` 合并到 main",
    "打开 https://example.org/ref?id=5",
    "这个 token budget 够吗？",
  ]) {
    assert.equal(inputPair(text, defaults.prefs).to, "en", text)
    assert.equal(inputPair(text, { ...defaults.prefs, to: "en" }).to, "en", text)
  }
  for (const text of [
    "Hello, can I use 中文 here?",
    "A story named 你好.",
    "You say 世界, I say hello.",
    "What is the meaning of 交通工具?",
    "これは日本語の API です。",
  ]) {
    assert.equal(inputPair(text, defaults.prefs).to, "zh-CN", text)
  }
})

test("the interface follows the browser: Chinese for Chinese browsers, English for the rest", () => {
  const scope = globalThis as { chrome?: unknown }
  const old = scope.chrome
  try {
    for (const [ui, chinese] of [
      ["zh-CN", true],
      ["zh-TW", true],
      ["zh", true],
      ["en-US", false],
      ["ja", false],
      ["fr", false],
    ] as const) {
      scope.chrome = { i18n: { getUILanguage: () => ui } }
      assert.equal(isChinese(defaults.prefs.locale), chinese, ui)
      assert.equal(localize("zh")("中", "en"), "中")
      assert.equal(localize("en")("中", "en"), "en")
    }
  } finally {
    scope.chrome = old
  }
})
