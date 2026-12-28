import { test } from "node:test"
import assert from "node:assert/strict"
import { endpointURL, normalize, originPermission, resolveAPI, speechURL } from "../../src/core/endpoint"
import { requestFor, readTranslations, parseLines, type Payload } from "../../src/background/transport"
import { defaultModel, localService, sameEndpoint, type Service } from "../../src/core/model"
const config: Service = { ...localService, url: "https://api.example.test/v1/", key: "test123" }
const payload: Payload = { purpose: "page", from: "auto", to: "zh-CN", texts: ["One", "Two"] }
test("only HTTPS or loopback, keep credentials out of URLs", () => {
  for (const url of [
    "http://example.com/",
    "http://127.0.0.1.example.test",
    "file:///etc",
    "data:text/plain,x",
    "https://k:pass@example.com",
    "https://example.com/?api_key=abc",
    "https://example.com/?AccessToken=abc",
    "https://a/#password",
    "javascript:alert(1)",
  ])
    assert.throws(() => endpointURL(url))
  for (const url of [
    "http://127.0.0.1:1234",
    "https://example.org",
    "http://[::1]:4321",
    "http://localhost:11434",
  ])
    assert.ok(endpointURL(url))
  assert.equal(originPermission(localService.url), "http://127.0.0.1/*")
  assert.equal(originPermission("http://[::1]:8020/v1"), "http://[::1]/*")
  assert.throws(() => normalize({ ...config, model: "   " }), /model/)
  assert.throws(() => normalize({ ...config, key: "z\nbad" }), /key/)
  assert.equal(speechURL("https://example.test/v1"), "https://example.test/v1/audio/transcriptions")
})
test("resolve base URL, versioned path, explicit routes and gateways", () => {
  for (const [url, path, format] of [
    ["", "/v1/chat/completions", "chat"],
    ["/v1/", "/v1/chat/completions", "chat"],
    ["/openai/v1", "/openai/v1/chat/completions", "chat"],
    ["/chat/completions", "/chat/completions", "chat"],
    ["/v1/responses", "/v1/responses", "responses"],
    ["/api/messages", "/api/messages", "messages"],
    ["/azure/v1/chat/completions?api-version=1", "/azure/v1/chat/completions?api-version=1", "chat"],
  ]) {
    const origin = "https://model.example"
    assert.deepEqual(resolveAPI({ ...config, url: origin + url }), { url: origin + path, format })
  }
})
test("each protocol carries only its own shape and keeps the API key in headers", () => {
  const chat = requestFor(config, payload)
  assert.deepEqual(JSON.parse(JSON.parse(chat.body).messages[1].content), payload.texts)
  assert.equal(chat.headers.Authorization, "Bearer test123")
  assert.ok(!chat.body.includes(config.key))
  const msg = requestFor({ ...config, url: "https://example.test/v1/messages" }, payload)
  assert.equal(msg.headers["x-api-key"], config.key)
  assert.equal(msg.headers.Authorization, undefined)
  const list = requestFor({ ...config, protocol: "list" }, payload)
  assert.deepEqual(JSON.parse(list.body), {
    text_list: payload.texts,
    source_lang: "auto",
    target_lang: "zh-CN",
  })
  const dx = requestFor({ ...config, protocol: "deeplx" }, payload)
  assert.deepEqual(JSON.parse(dx.body), { text: "One", source_lang: "auto", target_lang: "ZH" })
})
test("the user's prompt replaces the wording, never the answer format, and known models skip thinking", () => {
  const payload: Payload = { from: "auto", to: "zh-CN", texts: ["One"], purpose: "caption" }
  const system = (service: Service) => JSON.parse(requestFor(service, payload).body).messages[0].content
  assert.match(
    system(config),
    /professional translator\. Translate from the original language to Simplified Chinese/,
  )
  const own = system({ ...config, prompt: "Translate {{from}} to {{to}} like a pirate." })
  assert.match(own, /^Translate the original language to Simplified Chinese like a pirate\.\n/)
  assert.doesNotMatch(own, /professional translator|\{\{/)
  assert.match(own, /JSON array of strings in the same order/)
  assert.throws(() => normalize({ ...config, prompt: "x".repeat(4001) }), /params/)
  assert.ok(!sameEndpoint(config, { ...config, prompt: "x" }))
  const body = (url: string, model: string) => JSON.parse(requestFor({ ...config, url, model }, payload).body)
  assert.equal(body(defaultModel.url, defaultModel.model).reasoning_effort, "none")
  assert.deepEqual(body(defaultModel.url + "/responses", defaultModel.model).reasoning, { effort: "none" })
  assert.deepEqual(body("https://api.deepseek.com", "deepseek-flash").thinking, { type: "disabled" })
  for (const other of [body(defaultModel.url, "gpt-4o"), body("https://example.test/v1", defaultModel.model)])
    assert.deepEqual(Object.keys(other), ["model", "messages", "stream"])
})
test("read provider envelopes, fenced JSON and single answers", () => {
  const rows = ["一", "二"]
  const json = JSON.stringify(rows)
  assert.deepEqual(readTranslations({ choices: [{ message: { content: json } }] }, 2, "chat"), rows)
  assert.deepEqual(
    readTranslations(
      {
        output: [{ type: "reasoning" }, { type: "message", content: [{ type: "output_text", text: json }] }],
      },
      2,
      "responses",
    ),
    rows,
  )
  assert.deepEqual(readTranslations({ content: [{ type: "text", text: json }] }, 2, "messages"), rows)
  assert.deepEqual(readTranslations({ translations: [{ text: "一" }, { text: "二" }] }, 2, "list"), rows)
  assert.deepEqual(readTranslations({ data: "一个" }, 1, "deeplx"), ["一个"])
  assert.deepEqual(parseLines("```json\n" + json + "\n```", 2), rows)
  assert.deepEqual(parseLines("<think>internal</think> " + json, 2), rows)
  assert.deepEqual(parseLines("你好", 1), ["你好"])
  assert.deepEqual(parseLines('{"translations":["一","二"]}', 2), rows)
})
test("do not misalign, execute, or silently drop translations", () => {
  for (const output of [
    "",
    "[1,2]",
    "[null,null]",
    '["one"]',
    '["one",""]',
    "first\\nsecond",
    '["one","two","three"]',
    "<think>missing",
  ]) {
    assert.throws(() => parseLines(output, 2), /malformed/)
  }
  assert.throws(
    () =>
      readTranslations({ choices: [{ finish_reason: "length", message: { content: "abc" } }] }, 1, "chat"),
    /malformed/,
  )
  assert.deepEqual(parseLines('["<b>literal</b>"]', 1), ["<b>literal</b>"])
})
