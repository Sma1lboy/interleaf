import { createServer } from "node:http"
import { once } from "node:events"
import { readFile } from "node:fs/promises"
const files: Record<string, [string, string]> = {
  "/": ["demo/index.html", "text/html; charset=utf-8"],
  "/demo.css": ["demo/demo.css", "text/css; charset=utf-8"],
  "/demo.js": ["demo/demo.js", "text/javascript; charset=utf-8"],
  "/ui.css": ["dist/ui.css", "text/css; charset=utf-8"],
  "/logo.png": ["dist/icons/64.png", "image/png"],
  "/mono.woff2": ["dist/mono.woff2", "font/woff2"],
  "/poster.png": [".local/demo/poster.png", "image/png"],
  "/journey.webm": [".local/demo/journey.webm", "video/webm"],
  "/captions.vtt": [".local/demo/captions.vtt", "text/vtt; charset=utf-8"],
  "/field-notes.pdf": [".local/demo/field-notes.pdf", "application/pdf"],
}
export async function openSamples() {
  const assets = new Map(
    await Promise.all(
      Object.entries(files).map(
        async ([path, [file, mime]]) => [path, { bytes: await readFile(file), mime }] as const,
      ),
    ),
  )
  let origin = ""
  const app = createServer((req, res) => {
    const asset = assets.get(req.url || "")
    if (!asset || !["GET", "HEAD"].includes(req.method ?? "") || "http://" + req.headers.host !== origin) {
      res.writeHead(404)
      res.end()
      return
    }
    let { bytes } = asset
    res.setHeader("Content-Type", asset.mime)
    res.setHeader("Referrer-Policy", "no-referrer")
    res.setHeader("X-Content-Type-Options", "nosniff")
    if (req.url === "/")
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'",
      )
    res.setHeader("Accept-Ranges", "bytes")
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "")
    if (range) {
      const from = Number(range[1]),
        last = Math.min(bytes.length - 1, range[2] ? Number(range[2]) : bytes.length - 1)
      if (from > last) {
        res.writeHead(416)
        res.end()
        return
      }
      res.statusCode = 206
      res.setHeader("Content-Range", `bytes ${from}-${last}/${bytes.length}`)
      bytes = bytes.subarray(from, last + 1)
    }
    res.setHeader("Content-Length", bytes.length)
    res.end(req.method === "HEAD" ? undefined : bytes)
  })
  app.listen(0, "127.0.0.1")
  await once(app, "listening")
  const addr = app.address()
  if (!addr || typeof addr === "string") throw Error("No preview port")
  origin = `http://127.0.0.1:${addr.port}`
  return {
    origin,
    close() {
      app.closeAllConnections()
      app.close()
    },
  }
}
