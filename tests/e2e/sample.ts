import { PDFDocument, StandardFonts, rgb } from "pdf-lib"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync } from "node:fs"

export const words: Record<string, string> = {
  "Good morning.": "早上好。",
  "The morning train": "清晨的列车",
  "We left the station just before sunrise.": "日出前不久，我们离开了车站。",
  "The early train crosses the river at sunrise.": "清晨的列车在日出时分驶过河流。",
  "Along the river": "沿河而行",
  "A quiet journey by rail": "一趟安静的铁路之旅",
  "At dawn, we crossed the river.": "黎明时分，我们渡过了河。",
  "The last light fades.": "最后一缕光渐渐消失。",
  "Spring is in the air.": "空气里有了春天的气息。",
  "The water caught the first light of day.": "水面映出了清晨的第一缕阳光。",
  "At the first bend, a heron lifted from the reeds.": "在第一个转弯处，一只苍鹭从芦苇丛中飞起。",
  "All the windows were open.": "所有的窗户都开着。",
  "The second crossing": "第二次渡河",
  "The fields were still covered in mist.": "田野仍笼罩在薄雾中。",
  "We watched the hills turn gold.": "我们看着山丘渐渐染上金色。",
  "A new season begins.": "新的季节开始了。",
  "I will be there soon.": "我很快就到。",
  "明天见。": "See you tomorrow.",
  "你好，世界。": "Hello, world.",
}
export const translate = (value: string) => words[value] || "译文 · " + value
const sharedStyle = `
 body{font:18px/1.62 system-ui,sans-serif;color:#23211d;background:#faf9f5;margin:0}
 main{max-width:690px;margin:auto;padding:64px 30px}h1,h2{font-family:Georgia,serif;line-height:1.2}
 h1{font-size:38px;margin:12px 0 22px}h2{font-size:25px;margin:32px 0 12px}
 p{margin:0 0 20px}a{color:#994023}
 small{font:12px/1.4 monospace;color:#766f65;letter-spacing:.12em}
 textarea,input,.editable{display:block;width:100%;padding:12px;border:1px solid #c3bdb3;background:#fffefa;border-radius:6px;color:inherit;font:inherit;margin:12px 0;box-sizing:border-box}
 video{display:block;width:100%;background:#242729;aspect-ratio:16/9}
 .player{position:relative}
 .watch{max-width:960px;padding-top:36px}
 .ytp-caption-segment,.bpx-player-subtitle-panel-text,.player-timedtext-text-container{position:absolute;bottom:80px;left:20%;color:white;background:#171614}
`
export function html(markup: string) {
  return (
    "<!doctype html><html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width'><title>Field notes</title><style>" +
    sharedStyle +
    "</style></head><body>" +
    markup +
    "</body></html>"
  )
}
export const readerHTML =
  html(`<main><small translate="no">FIELD NOTES  /  06</small><h1>The morning train</h1>
 <p>We left the station just before sunrise.</p>
 <p>The water caught the first light of day.</p>
 <h2>Along the river</h2>
 <p>At the first bend, a heron lifted from the reeds.</p>
 <p>The fields were still covered in mist.</p>
 </main>`)
export const inputHTML =
  html(`<main><small>POSTCARD</small><h1>Write a note</h1><textarea rows="3" aria-label="Message"></textarea>
 <input aria-label="Subject" type="text"><div class="editable" contenteditable="true"></div>
 <input aria-label="Password" type="password"><input name="otp" autocomplete="one-time-code">
 <input type="text" aria-label="Key" placeholder="API Key"></main>`)
export const complexHTML =
  html(`<main><h1>The morning train</h1><p id="a">At dawn, we crossed the river.</p><p id="b">At dawn, we crossed the river.</p>
 <p id="rich">A <a href="/path">small boat</a> made a <strong>sharp turn</strong> beside <code>R-102</code>.</p>
 <p class="notranslate">do not translate</p><p hidden>secret</p><p style="display:none">secret</p>
 <p translate="no">secret</p><p aria-hidden="true">secret</p><pre>secret code</pre>
 <input value="secret"><textarea>secret</textarea><div contenteditable="true">secret</div><button>secret</button><p>春天来了。</p>
 <p>https://example.org/</p><footer></footer></main>`)
export const vtt = `WEBVTT

00:00:00.000 --> 00:00:02.300
Spring is in the air.

00:00:02.300 --> 00:00:04.900
A new season begins.
`
export function videoFile(voice = false) {
  const dir = ".local/fixtures"
  mkdirSync(dir, { recursive: true })
  const file = dir + (voice ? "/voice.webm" : "/simple.webm")
  if (!existsSync(file)) {
    const visual =
      voice && existsSync(".local/flower.webm")
        ? ["-i", ".local/flower.webm"]
        : ["-f", "lavfi", "-i", "color=c=0x304137:s=640x360:d=5:r=12"]
    const audio =
      voice && existsSync(".local/voice.wav")
        ? ["-i", ".local/voice.wav", "-af", "adelay=300|300,apad=pad_dur=2"]
        : // A tone that rises and falls like syllables. A steady one is taken for background noise.
          ["-f", "lavfi", "-i", "sine=frequency=430:duration=3", "-af", "tremolo=f=4:d=0.9,apad=pad_dur=2"]
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-y",
      ...visual,
      ...audio,
      "-t",
      "5",
      "-map",
      "0:v:0",
      "-map",
      "1:a:0",
      "-c:v",
      "libvpx",
      "-deadline",
      "realtime",
      "-b:v",
      "600k",
      "-c:a",
      "libopus",
      file,
    ])
  }
  return readFileSync(file)
}
export function watchHTML(kind: string) {
  const suffix =
    kind === "native"
      ? '<track label="English" kind="subtitles" src="/captions.vtt" srclang="en" default>'
      : ""
  const cc =
    kind === "youtube"
      ? '<div class="ytp-caption-window-container"><span class="ytp-caption-segment">Spring is in the air.</span></div>'
      : kind === "bili"
        ? '<div class="bpx-player-subtitle-panel-text">Spring is in the air.</div>'
        : kind === "netflix"
          ? '<div class="player-timedtext-text-container">Spring is in the air.</div>'
          : ""
  return html(`<main class="watch"><div class="html5-video-player player">
 <video preload="auto" controls playsinline src="/movie.webm">${suffix}</video>${cc}</div>
 <h2>Spring is in the air.</h2><p>All the windows were open.</p></main>`)
}
export async function createPDF(count = 4) {
  const doc = await PDFDocument.create()
  const title = await doc.embedFont(StandardFonts.TimesRomanBold)
  const body = await doc.embedFont(StandardFonts.Helvetica)
  const mono = await doc.embedFont(StandardFonts.Courier)
  const accent = rgb(0.68, 0.31, 0.18),
    ink = rgb(0.12, 0.11, 0.1)
  for (let i = 1; i <= count; i++) {
    const p = doc.addPage([560, 760])
    const draw = (text: string, y: number, size = 14, font = body, x = 52, color = ink) =>
      p.drawText(text, { x, y, size, font, color })
    draw("FIELD NOTES   /   " + String(i).padStart(2, "0"), 697, 11, mono, 52, accent)
    p.drawLine({ start: { x: 52, y: 681 }, end: { x: 506, y: 681 }, color: accent, thickness: 0.7 })
    draw(i === 1 ? "The morning train" : "The second crossing", 618, 36, title)
    draw("A quiet journey by rail", 585, 17, body)
    draw("We left the station just before sunrise.", 533)
    draw("The water caught the first light of day.", 504)
    draw("The fields were still covered in mist.", 475)
    p.drawRectangle({ x: 52, y: 305, width: 455, height: 136, color: rgb(0.94, 0.93, 0.9) })
    for (let j = 0; j < 46; j++) {
      const h = (Math.sin(j * 0.23) + Math.sin(j * 0.4 + 1) + Math.sin(j * 0.09 + 4)) * 14 + 55
      p.drawRectangle({
        x: 65 + j * 9.4,
        y: 323,
        width: 5,
        height: h + 10,
        color: j === 22 ? accent : rgb(0.61, 0.61, 0.55),
      })
    }
    draw("Along the river", 246, 24, title)
    draw("At the first bend, a heron lifted from the reeds.", 204)
    draw("All the windows were open.", 174)
    draw("We watched the hills turn gold.", 144)
    draw(String(i), 50, 11, mono, 494)
  }
  return Buffer.from(await doc.save())
}
