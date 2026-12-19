import assert from "node:assert/strict"
import { test } from "node:test"
import { cleanCue, parseSubtitle, Timeline } from "../../src/video/timeline"
import { SpeechFrames, toWav } from "../../src/video/audio"
test("import SRT and WebVTT, strip formatting, preserve overlapping cues and seek to gaps", () => {
  const data =
    "\uFEFFWEBVTT\r\n\r\nNOTE header\r\nignored\r\n\r\nA\r\n00:00:00.500 --> 00:00:02.100 align:start\r\n<v John>Hi &amp; hello</v>\r\n\r\n00:01.000 --> 00:03.000\r\n<i>Today</i>\r\nis new.\r\n"
  const lines = parseSubtitle(data)
  assert.equal(lines.length, 2)
  const t = new Timeline(lines)
  assert.equal(t.window(0).current.length, 0)
  assert.equal(t.window(0.5).current[0].text, "Hi & hello")
  assert.equal(t.window(1).current.length, 2)
  assert.deepEqual(
    t.window(2.1).current.map((l) => l.text),
    ["Today is new."],
  )
  assert.equal(t.window(3).current.length, 0)
  const srt = "1\n00:00:03,000 --> 00:00:04,100\nB\n\n2\n00:00:02,000 --> 00:00:02,800\nA"
  assert.equal(parseSubtitle(srt)[0].text, "A")
  assert.equal(cleanCue("<c>Word</c>\n&#39;quote&#39;"), "Word 'quote'")
  assert.throws(() => parseSubtitle("no timestamps"), /file/)
})
test("sample rate conversion emits bounded mono 16 kHz PCM clips; silence is held locally", async () => {
  for (const rate of [44100, 48000]) {
    const chunks: Int16Array[] = []
    const audio = new SpeechFrames(rate, (v) => chunks.push(v))
    const zeros = new Float32Array(rate)
    audio.push([zeros])
    assert.equal(chunks.length, 0)
    const sine = Float32Array.from(
      { length: rate * 9 },
      (_, i) => 0.3 * Math.sin((i * 440 * 2 * Math.PI) / rate),
    )
    for (let i = 0; i < sine.length; i += 128)
      audio.push([sine.subarray(i, i + 128), sine.subarray(i, i + 128)])
    audio.push([zeros])
    assert.ok(chunks.length >= 2)
    for (const chunk of chunks) {
      assert.ok(chunk.length <= 96000)
      const wav = await toWav(chunk).arrayBuffer()
      const view = new DataView(wav)
      assert.equal(view.getUint32(24, true), 16000)
      assert.equal(view.getUint16(22, true), 1)
      assert.equal(view.getUint16(34, true), 16)
      assert.equal(view.getUint32(40, true), chunk.length * 2)
      assert.equal(new TextDecoder().decode(wav.slice(0, 4)), "RIFF")
    }
  }
})
