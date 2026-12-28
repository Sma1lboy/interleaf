import { createServer, request } from "node:http"
import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { setTimeout as wait } from "node:timers/promises"
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const cli = resolve(root, ".local/whisper/build/bin/whisper-server")
const model = resolve(root, ".local/ggml-large-v3-turbo-q5_0.bin")
if (!existsSync(cli) || !existsSync(model)) {
  console.error("请先运行 npm run speech:setup 准备本地 Whisper。")
  process.exit(1)
}
const local = mkdtempSync("/tmp/rove-speech-")
const socketPath = local + "/speech.sock"
const PORT = 8787
const path = "/v1/audio/transcriptions"
const worker = spawn(
  cli,
  ["-m", model, "--host", socketPath, "--inference-path", path, "-l", "auto", "-nt", "-t", "4"],
  { cwd: local, stdio: "ignore" },
)
let stop = false
const server = createServer(async (req, res) => {
  res.setHeader("Content-Type", "application/json")
  res.setHeader("Cache-Control", "no-store")
  const end = (status, text = "") => {
    res.statusCode = status
    res.end(JSON.stringify({ text }))
  }
  if (
    req.headers.host !== "127.0.0.1:" + PORT ||
    (req.headers.origin && !/^chrome-extension:\/\/[a-p]{32}$/.test(req.headers.origin))
  )
    return end(403)
  if (req.url === "/health" && req.method === "GET") return end(200, "ready")
  if (req.url !== path || req.method !== "POST") return end(404)
  if (
    !req.headers["content-type"]?.startsWith("multipart/form-data") ||
    !(Number(req.headers["content-length"]) <= 1000000)
  )
    return end(400)
  try {
    const input = new Request("http://127.0.0.1/", {
      headers: { "Content-Type": req.headers["content-type"] },
      method: "POST",
      body: req,
      duplex: "half",
    })
    const data = await input.formData()
    const file = data.get("file")
    if (!(file instanceof Blob) || file.size < 46 || file.size > 960044) return end(400)
    const bytes = Buffer.from(await file.arrayBuffer())
    if (bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WAVE") return end(400)
    const fields = new FormData()
    fields.set("file", new Blob([bytes], { type: "audio/wav" }), "chunk.wav")
    const detail = data.get("response_format") === "verbose_json"
    fields.set("response_format", detail ? "verbose_json" : "json")
    for (const name of ["prompt", "language"]) {
      const value = data.get(name)
      if (typeof value === "string" && value && value.length <= 1000) fields.set(name, value)
    }
    const body = new Response(fields)
    const raw = Buffer.from(await body.arrayBuffer())
    const call = request(
      {
        socketPath,
        path,
        method: "POST",
        headers: { "Content-Type": body.headers.get("content-type"), "Content-Length": raw.length },
      },
      (reply) => {
        let text = ""
        reply.setEncoding("utf8")
        reply.on("data", (c) => {
          text += c
        })
        reply.on("end", () => {
          try {
            const value = JSON.parse(text)
            if (reply.statusCode !== 200 || typeof value.text !== "string") return end(502)
            if (!detail || !Array.isArray(value.segments)) return end(200, value.text.trim())
            const segments = value.segments.map(({ text, avg_logprob, no_speech_prob }) => ({
              text: String(text),
              avg_logprob,
              no_speech_prob,
            }))
            res.end(JSON.stringify({ text: value.text.trim(), language: value.language, segments }))
          } catch {
            end(502)
          }
        })
      },
    )
    call.on("error", () => {
      if (!res.writableEnded) end(502)
    })
    call.setTimeout(17000, () => call.destroy())
    res.on("close", () => {
      if (!res.writableFinished) call.destroy()
    })
    call.end(raw)
  } catch {
    end(400)
  }
})
server.requestTimeout = 10000
server.maxConnections = 6
function shutdown() {
  if (stop) return
  stop = true
  server.close()
  server.closeAllConnections()
  worker.kill("SIGTERM")
}
worker.on("exit", (code) => {
  if (!stop) {
    console.error("Whisper 未能保持运行，请检查模型和本机环境。")
    process.exitCode = code || 1
    shutdown()
  }
  rmSync(local, { recursive: true, force: true })
})
process.on("SIGINT", shutdown)
process.on("SIGTERM", shutdown)
process.on("SIGHUP", shutdown)
server.on("error", (e) => {
  console.error(e.code === "EADDRINUSE" ? "本机 8787 端口已被占用。" : "本地转写启动失败。")
  process.exitCode = 1
  shutdown()
})
for (let i = 0; i < 400 && !existsSync(socketPath) && !stop; i++) await wait(100)
if (!existsSync(socketPath)) {
  shutdown()
  process.exitCode = 1
} else if (!stop)
  server.listen(PORT, "127.0.0.1", () => {
    console.log("本地转写已就绪，关闭窗口或按 Ctrl+C 停止。")
    console.log("http://127.0.0.1:" + PORT + path)
  })
