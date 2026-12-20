import { test } from "node:test"
import assert from "node:assert/strict"
import { once } from "node:events"
import { request } from "node:http"
import { indexServer, parseOutput } from "../../scripts/index-translate.mjs"

test("Index decodes translations by key and rejects missing rows or incomplete thought blocks", () => {
  assert.deepEqual(parseOutput('{"1":"second","0":"first"}', 2), ["first", "second"])
  assert.deepEqual(parseOutput("<think>skip</think>Actual text", 1), ["Actual text"])
  assert.equal(parseOutput('{"1":"missing"}', 2), null)
  assert.equal(parseOutput("<think>unfinished", 1), null)
})
test("the local adapter only accepts extension posts to the fixed translation route", async () => {
  const calls = []
  const app = indexServer(async (url, config) => {
    calls.push([url, config])
    return Response.json({ choices: [{ message: { content: '{"0":"早上好。","1":"乘火车。"}' } }] })
  })
  app.listen(0, "127.0.0.1")
  await once(app, "listening")
  const body = { from: "en", to: "zh-CN", texts: ["Good morning.", "By train."], ignored: "privateValue" }
  const headers = {
    "Content-Type": "application/json",
    "X-Rove-Index": "1",
    Origin: "chrome-extension://" + "a".repeat(32),
    Host: "127.0.0.1:8788",
  }
  const call = async (payload = body, extra = {}, path = "/translate") => {
    const content = JSON.stringify(payload)
    return new Promise((resolve, reject) => {
      const req = request(
        {
          hostname: "127.0.0.1",
          path,
          port: app.address().port,
          method: "POST",
          headers: { ...headers, "Content-Length": Buffer.byteLength(content), ...extra },
        },
        (res) => {
          let text = ""
          res.setEncoding("utf8")
          res.on("data", (s) => (text += s))
          res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(text) }))
        },
      )
      req.on("error", reject)
      req.end(content)
    })
  }
  try {
    assert.equal((await call(body, { Origin: "https://www.example.org" })).status, 403)
    assert.equal((await call(body, { Origin: "null" })).status, 403)
    assert.equal((await call(body, { Host: "other.example" })).status, 403)
    assert.equal((await call(body, { "X-Rove-Index": "0" })).status, 403)
    assert.equal((await call(body, {}, "/other")).status, 404)
    assert.equal((await call({ ...body, texts: ["y".repeat(3001)] })).status, 400)
    assert.equal((await call({ ...body, from: "bogus" })).status, 400)
    assert.equal(calls.length, 0)
    assert.deepEqual(await call(), { status: 200, body: { translations: ["早上好。", "乘火车。"] } })
    assert.equal(calls[0][0], "https://index-translate.bilibili.com/v1/chat/completions")
    assert.equal(calls[0][1].redirect, "error")
    assert.doesNotMatch(JSON.stringify(calls), /privateValue|chrome-extension|Authorization/)
  } finally {
    app.closeAllConnections()
    app.close()
  }
})
