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
// A tone that rises and falls four times a second, the way syllables do.
const voice = (rate: number, ms: number) =>
  Float32Array.from(
    { length: (rate * ms) / 1000 },
    (_, i) =>
      0.25 * Math.sin((i * 300 * 2 * Math.PI) / rate) * (0.55 + 0.45 * Math.sin((i * 8 * Math.PI) / rate)),
  )
test("sample rate conversion emits bounded mono 16 kHz PCM clips; silence is held locally", async () => {
  for (const rate of [44100, 48000]) {
    const chunks: Int16Array[] = []
    const cuts: boolean[] = []
    const audio = new SpeechFrames(rate, (v) => {
      chunks.push(v.pcm)
      cuts.push(v.paused)
    })
    const zeros = new Float32Array(rate)
    audio.push([zeros])
    assert.equal(chunks.length, 0)
    const talk = voice(rate, 23000)
    for (let i = 0; i < talk.length; i += 128)
      audio.push([talk.subarray(i, i + 128), talk.subarray(i, i + 128)])
    audio.push([zeros])
    // Twenty-three seconds without a pause are passed on after five seconds and then every three, with no sample lost.
    assert.deepEqual(cuts, [false, false, false, false, false, false, false, true])
    const total = chunks.reduce((sum, c) => sum + c.length, 0) / 16000
    assert.ok(total > 23 && total < 23.5, String(total))
    for (const chunk of chunks) {
      assert.ok(chunk.length <= 80000)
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

test("a live track with 100000 cues needs only a bounded local lookup, including after a replacement", async () => {
  const { trackWindow } = await import("../../src/video/media")
  let reads = 0,
    updated = false
  const cues = new Proxy(
    { length: 100000 },
    {
      get(target, k) {
        if (k === "length") return target.length
        reads++
        const i = Number(k)
        return {
          startTime: i * 2,
          endTime: i * 2 + 2,
          text: i === 20000 && updated ? "Replacement" : "Track " + i,
        }
      },
    },
  )
  const track = { cues, activeCues: null } as unknown as TextTrack
  const frame = trackWindow(track, 40000.3)
  assert.equal(frame.current[0].text, "Track 20000")
  assert.equal(frame.next.length, 6)
  assert.equal(frame.next[0].start, 40002)
  assert.ok(reads < 60)
  updated = true
  assert.equal(trackWindow(track, 40000.6).current[0].text, "Replacement")
})
test("a short pause inside one sentence does not split it into two translations", () => {
  const output: Int16Array[] = []
  const detector = new SpeechFrames(16000, (s) => output.push(s.pcm))
  const silence = (ms: number) => new Float32Array(16 * ms)
  const sound = (ms: number) => voice(16000, ms)
  detector.push([sound(820)])
  detector.push([silence(310)])
  detector.push([sound(1050)])
  detector.push([silence(700)])
  assert.equal(output.length, 1)
  assert.ok(output[0].length > 2.2 * 16000)
})
