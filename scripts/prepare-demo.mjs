import { view, cueList } from "../demo/journey.mjs"
import { Resvg } from "@resvg/resvg-js"
import { PDFDocument, rgb, StandardFonts } from "pdf-lib"
import { spawnSync, spawn } from "node:child_process"
import { once } from "node:events"
import { writeFile, mkdir } from "node:fs/promises"
import { resolve } from "node:path"
const dir = resolve(".local/demo")
await mkdir(dir, { recursive: true })
const poster = view(8)
const cover = Buffer.from(new Resvg(poster).render().asPng())
await writeFile(dir + "/poster.svg", poster)
await writeFile(dir + "/poster.png", cover)
const doc = await PDFDocument.create()
const fonts = await Promise.all(
  [StandardFonts.TimesRomanBold, StandardFonts.Helvetica, StandardFonts.Courier].map((f) => doc.embedFont(f)),
)
const image = await doc.embedPng(cover)
for (const [i, name] of ["The morning train", "The village on the hill"].entries()) {
  const page = doc.addPage([560, 750])
  const ink = rgb(0.1, 0.11, 0.1)
  const terracotta = rgb(0.71, 0.33, 0.17)
  const draw = (s, y, f = 1, size = 13, color = ink) =>
    page.drawText(s, { x: 48, y, size, font: fonts[f], color })
  draw("FIELD NOTES    /    0" + (i + 1), 693, 2, 11, terracotta)
  page.drawLine({ start: { x: 48, y: 680 }, end: { x: 512, y: 680 }, thickness: 0.8, color: terracotta })
  draw(name, 617, 0, 36)
  page.drawImage(image, { x: 48, y: 321, width: 464, height: 261 })
  const heading = i ? "A new beginning" : "A quiet journey by rail"
  draw(heading, 268, 0, 21)
  const lines = i
    ? [
        "A narrow trail led from the station to the village.",
        "The smell of fresh bread drifted from a little shop by the road.",
        "On the porch, a man in a blue coat was reading yesterday’s paper.",
        "He looked up, turned the page and waved.",
      ]
    : [
        "We left the station just before sunrise.",
        "The fields were still covered in mist.",
        "At the first bend, a heron lifted from the reeds.",
        "We watched the hills turn gold.",
      ]
  lines.forEach((s, j) => draw(s, 225 - j * 30))
  draw("0" + (i + 1), 48, 2, 11)
}
await writeFile(dir + "/field-notes.pdf", await doc.save())
const stamp = (ms) => "00:00:" + ms.toFixed(3).padStart(6, "0")
await writeFile(
  dir + "/captions.vtt",
  "WEBVTT\n\n" + cueList.map(([a, b, s]) => stamp(a) + " --> " + stamp(b) + "\n" + s + "\n").join("\n"),
)
if (process.argv.includes("--paper")) process.exit(0)
const audio = []
for (const [i, [, , s]] of cueList.entries()) {
  const file = dir + "/voice-" + i + ".aiff"
  const voice = spawnSync("say", ["-v", "Samantha", "-o", file, "-r", "155", s])
  if (voice.status !== 0) throw Error("The demo requires macOS speech synthesis")
  audio.push("-i", file)
}
const fps = 24,
  seconds = 26
const blend =
  cueList.map(([t], i) => `[${i + 1}:a]adelay=${Math.round(t * 1000)}:all=1[voice${i}];`).join("") +
  cueList.map((_, i) => `[voice${i}]`).join("") +
  "amix=inputs=" +
  cueList.length +
  ":normalize=0,apad=whole_dur=26[sound]"
const enc = spawn(
  "ffmpeg",
  [
    "-v",
    "error",
    "-y",
    "-f",
    "rawvideo",
    "-pix_fmt",
    "rgba",
    "-s",
    "1280x720",
    "-r",
    String(fps),
    "-i",
    "pipe:0",
    ...audio,
    "-filter_complex",
    blend,
    "-map",
    "0:v",
    "-map",
    "[sound]",
    "-t",
    String(seconds),
    "-c:v",
    "libvpx-vp9",
    "-row-mt",
    "1",
    "-threads",
    "4",
    "-speed",
    "4",
    "-crf",
    "24",
    "-b:v",
    "0",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "libopus",
    "-b:a",
    "64k",
    dir + "/journey.webm",
  ],
  { stdio: ["pipe", "ignore", "inherit"] },
)
const exit = once(enc, "exit")
for (let i = 0; i < seconds * fps; i++) {
  const pixels = new Resvg(view(i / fps)).render().pixels
  if (!enc.stdin.write(pixels)) await once(enc.stdin, "drain")
}
enc.stdin.end()
const [code] = await exit
if (code !== 0) throw Error("FFmpeg failed with exit code " + code)
console.log("Prepared a local sample PDF, WebVTT and 26 seconds of captioned video.")
