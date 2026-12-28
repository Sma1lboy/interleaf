import assert from "node:assert/strict"
import { test } from "node:test"
import { captionLines } from "../../src/video/youtube"

const row = (tStartMs: number, words: string, step = 300) => ({
  tStartMs,
  dDurationMs: 4000,
  segs: words.split(" ").map((w, i) => ({ utf8: (i ? " " : "") + w, tOffsetMs: i * step })),
})
const newline = (tStartMs: number) => ({ tStartMs, dDurationMs: 10, aAppend: 1, segs: [{ utf8: "\n" }] })

test("automatic captions become whole sentences, whatever rows YouTube broke them into", () => {
  const lines = captionLines(
    {
      events: [
        { tStartMs: 0, dDurationMs: 9000 },
        row(1000, "Today we will learn how"),
        newline(2400),
        row(2500, "the river moves the mill. After that"),
        newline(4500),
        row(4600, "we go back home again."),
        row(9000, ">> Really?"),
      ],
    },
    true,
  )
  assert.deepEqual(
    lines.map((l) => l.text),
    ["Today we will learn how the river moves the mill.", "After that we go back home again.", "Really?"],
  )
  assert.equal(lines[0].start, 1)
  assert.equal(lines[0].end, lines[1].start)
  assert.ok(lines[1].end < 9)
})
test("speech without punctuation still breaks into readable lines and loses no words", () => {
  const words = Array.from({ length: 200 }, (_, i) => "word" + i)
  const events = Array.from({ length: 20 }, (_, i) =>
    row(i * 3000, words.slice(i * 10, i * 10 + 10).join(" ")),
  )
  const lines = captionLines({ events }, true)
  assert.equal(lines.map((l) => l.text).join(" "), words.join(" "))
  for (const line of lines) assert.ok(line.text.length <= 84 && line.text.length > 14, line.text)
})
test("a short sentence joins its neighbour; Chinese rows join without a space; Hindi stops at a danda", () => {
  const text = (...events: object[]) => captionLines({ events }, true).map((l) => l.text)
  assert.deepEqual(text(row(0, "Dr. Smith came home early today.")), ["Dr. Smith came home early today."])
  assert.deepEqual(text(row(0, "今天我们去河边"), row(900, "看一看老磨坊。")), [
    "今天我们去河边看一看老磨坊。",
  ])
  assert.equal(text(row(0, "इस कोर्स में दो सबसे मेन चीजें हैं। पहला जितने भी कॉलेज के स्टूडेंट हैं।", 200)).length, 2)
})
test("captions written by a person keep their own timing", () => {
  assert.deepEqual(
    captionLines({ events: [{ ...row(500, "One &amp; two"), dDurationMs: 1500 }, newline(600)] }, false),
    [{ start: 0.5, end: 2, text: "One & two" }],
  )
  assert.deepEqual(captionLines({}, true), [])
})
