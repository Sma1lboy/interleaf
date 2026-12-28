import assert from "node:assert/strict"
import { test } from "node:test"
import type { Phrase } from "../../src/video/audio"
import { Listener, Reel, sentences, spokenText } from "../../src/video/speech"

test("recognised text is broken into sentences, with short ones kept beside a neighbour", () => {
  assert.deepEqual(sentences("The pass is at 3.5 km. Is it open? Yes. We leave from example.com today"), [
    "The pass is at 3.5 km. Is it open? Yes.",
    "We leave from example.com today",
  ])
  assert.deepEqual(sentences("他去年搬到了东京。一句日语都不会说！你觉得呢？"), [
    "他去年搬到了东京。",
    "一句日语都不会说！你觉得呢？",
  ])
  // Hindi, Arabic and Urdu end a sentence with marks of their own.
  assert.deepEqual(sentences("आज हम नदी के किनारे चलेंगे और पुरानी चक्की देखेंगे। इसके बाद हम सब लोग घर वापस जाएंगे।"), [
    "आज हम नदी के किनारे चलेंगे और पुरानी चक्की देखेंगे।",
    "इसके बाद हम सब लोग घर वापस जाएंगे।",
  ])
  assert.equal(sentences("هل تعرف أين تقع المدينة القديمة اليوم؟ نعم أعرف الطريق إليها جيدا").length, 2)
  assert.equal(sentences("یہ پہلا جملہ ہے جو کافی لمبا ہے۔ یہ دوسرا جملہ ہے جو بھی لمبا ہے۔").length, 2)
  // Trailing off is not the end of a sentence.
  assert.deepEqual(sentences("There's some incredible... footage of them. Next one here."), [
    "There's some incredible... footage of them.",
    "Next one here.",
  ])
  const long =
    "When the wind blows across the deck of the bridge, the whole structure moves a little, which is exactly what the engineers who designed it had intended from the start."
  const rows = sentences(long)
  assert.ok(rows.length > 1)
  assert.equal(rows.join(" "), long)
  assert.ok(rows[0].endsWith(","))
})
test("words that nobody said are dropped", () => {
  assert.equal(spokenText(" [Music] ", 5), "")
  assert.equal(spokenText("*music* ♪♪", 5), "")
  assert.equal(spokenText("来见耶稣\uFFFD", 2), "来见耶稣")
  assert.equal(spokenText("Thank you.", 6), "")
  assert.equal(spokenText("Thank you.", 1.1), "Thank you.")
  assert.equal(spokenText("Thanks for watching!", 2), "")
  assert.equal(spokenText("字幕由Amara.org社区提供", 2), "")
  assert.equal(spokenText("ご視聴ありがとうございました", 3), "")
  assert.equal(
    spokenText(
      "and the towers push that weight down.",
      3,
      "The cables carry it, and the towers push that weight down.",
    ),
    "",
  )
  assert.equal(spokenText("We are going home. ".repeat(6), 4), "We are going home.")
  assert.equal(spokenText("So how do you test a (new) design?", 3), "So how do you test a design?")
})

type Call = { hints?: { prompt: string; language?: string }; seconds: number }
function rig(answers: (string | Error)[], translate = (text: string) => Promise.resolve("译:" + text)) {
  const calls: Call[] = []
  const lines: [number, string, string?, boolean?][] = []
  const moods: string[] = []
  const timers: { at: number; run: () => void }[] = []
  let ended = ""
  const listener = new Listener({
    language: "en",
    transcribe: async (wav, hints) => {
      calls.push({ hints, seconds: (wav.size - 44) / 32000 })
      const answer = answers.shift() ?? ""
      if (answer instanceof Error) throw answer
      return { text: answer }
    },
    translate,
    line: (...row) => lines.push(row),
    mood: (mood) => moods.push(mood),
    end: (error) => (ended = error),
    after: (seconds, run) => {
      const timer = { at: seconds, run }
      timers.push(timer)
      return () => void timers.splice(timers.indexOf(timer), 1)
    },
  })
  const settle = () => new Promise((done) => setTimeout(done, 5))
  return { listener, calls, lines, moods, timers, settle, ended: () => ended }
}
const phrase = (seconds: number, paused = true): Phrase => ({ pcm: new Int16Array(16000 * seconds), paused })

test("a sentence cut in mid-speech is heard again with its end, and shown once", async () => {
  const r = rig([
    "The cables carry the weight. And the towers simply push",
    // The second hearing starts a little early and brings back two words that were already shown.
    "the weight. And the towers simply push that weight down into the ground.",
  ])
  r.listener.hear(phrase(6, false))
  await r.settle()
  assert.deepEqual(r.lines, [
    [1, "The cables carry the weight."],
    [1, "The cables carry the weight.", "译:The cables carry the weight."],
  ])
  r.listener.hear(phrase(3))
  await r.settle()
  assert.deepEqual(
    r.lines.filter((line) => line[2] === undefined).map((line) => line[1]),
    ["The cables carry the weight.", "And the towers simply push that weight down into the ground."],
  )
  assert.deepEqual(r.calls[0].hints, { prompt: "", language: "en" })
  assert.equal(r.calls[1].hints?.prompt, "The cables carry the weight.")
  // Three new seconds, and the sound of the unfinished half before them.
  assert.ok(r.calls[1].seconds > 4 && r.calls[1].seconds < 9, String(r.calls[1].seconds))
})
test("an open sentence is shown after a moment if nothing follows", async () => {
  const r = rig([
    "It was never finished because",
    "And nobody remembers why the",
    "And nobody remembers why the",
  ])
  r.listener.hear(phrase(3))
  await r.settle()
  assert.equal(r.lines.length, 0)
  // Someone speaking again gets longer: the words that waited are the start of that phrase.
  r.listener.voice()
  assert.deepEqual(
    r.timers.map((t) => t.at).filter((at) => at < 10),
    [7],
  )
  r.timers.find((t) => t.at === 7)!.run()
  assert.equal(r.lines[0][1], "It was never finished because")
  // After a cut it is the sound that waits, and it is heard once more on its own.
  r.listener.hear(phrase(4, false))
  await r.settle()
  r.timers.find((t) => t.at === 7)!.run()
  await r.settle()
  assert.equal(r.calls.length, 3)
  assert.equal(r.lines.filter((line) => line[2] === undefined).length, 2)
})
test("stopping while a request is out ends quietly, and a Hindi sentence cut in mid-speech is shown", async () => {
  const hung = new Listener({
    transcribe: (_wav, _hints, signal) =>
      new Promise((_, no) => signal.addEventListener("abort", () => no(new Error("canceled")))),
    translate: async (text) => text,
    line() {},
    mood() {},
    end: () => assert.fail("a stopped session reports nothing"),
    after: () => () => {},
  })
  hung.hear(phrase(3))
  await new Promise((done) => setTimeout(done, 5))
  // This used to call itself until the stack ran out.
  hung.stop()
  await new Promise((done) => setTimeout(done, 20))
  const r = rig(["आज हम नदी के किनारे चलेंगे और पुरानी चक्की देखेंगे। इसके बाद हम"])
  r.listener.hear(phrase(5, false))
  await r.settle()
  assert.equal(r.lines[0][1], "आज हम नदी के किनारे चलेंगे और पुरानी चक्की देखेंगे।")
})
test("a service that answers the extra fields with a server error is asked the plain way too", async () => {
  const r = rig([new Error("server"), "First line.", "Second line."])
  r.listener.hear(phrase(2))
  await r.settle()
  r.listener.hear(phrase(2))
  await r.settle()
  assert.deepEqual(
    r.calls.map((c) => !!c.hints),
    [true, false, false],
  )
  assert.equal(r.ended(), "")
  assert.ok(!r.moods.includes("retry"))
})
test("a service that refuses the extra fields is asked again the plain way, and from then on", async () => {
  const r = rig([new Error("params"), "First line.", "Second line."])
  r.listener.hear(phrase(2))
  r.listener.hear(phrase(2))
  await r.settle()
  assert.deepEqual(
    r.calls.map((c) => !!c.hints),
    [true, false, false],
  )
  assert.deepEqual([...new Set(r.lines.map((l) => l[1]))], ["First line.", "Second line."])
  assert.equal(r.ended(), "")
})
test("a failed request is asked again with the same sound, two failures in a row or a refused key end the session", async () => {
  // The first failure is taken for a service that dislikes the extra fields, and asked again without them.
  const r = rig([
    new Error("server"),
    "Back again.",
    new Error("timeout"),
    "And here we are again.",
    new Error("timeout"),
    new Error("timeout"),
  ])
  r.listener.hear(phrase(2))
  await r.settle()
  assert.equal(r.lines[0][1], "Back again.")
  r.listener.hear(phrase(3))
  await r.settle()
  assert.ok(r.moods.includes("retry"))
  assert.equal(r.lines.at(-1)![1], "And here we are again.")
  assert.deepEqual(
    r.calls.map((c) => c.seconds),
    [2, 2, 3, 3],
  )
  assert.equal(r.ended(), "")
  r.listener.hear(phrase(2))
  await r.settle()
  assert.equal(r.ended(), "timeout")
  const refused = rig([new Error("auth")])
  refused.listener.hear(phrase(2))
  await refused.settle()
  assert.equal(refused.ended(), "auth")
})
test("music is reported as unclear, a failed translation keeps the words, a slow service skips ahead", async () => {
  const r = rig(["[Music]", "Thank you."])
  r.listener.hear(phrase(5))
  r.listener.hear(phrase(6))
  await r.settle()
  assert.equal(r.lines.length, 0)
  assert.equal(r.moods.at(-1), "unclear")
  let asked = 0
  const failing = rig(["Hello there."], () => (asked++, Promise.reject(new Error("server"))))
  failing.listener.hear(phrase(2))
  await failing.settle()
  // The translation was asked for twice, and the session goes on.
  assert.equal(asked, 2)
  assert.equal(failing.ended(), "")
  assert.deepEqual(failing.lines.at(-1), [1, "Hello there.", "", true])
  const slow = rig([])
  for (let i = 0; i < 6; i++) slow.listener.hear(phrase(9))
  assert.ok(slow.moods.includes("behind"))
  await slow.settle()
  assert.ok(slow.calls.length < 4)
})
test("lines take turns on screen, and each stays long enough to read", () => {
  let now = 0
  const frames: string[] = []
  let timer: { at: number; run: () => void } | undefined
  const reel = new Reel(
    // The overlay ignores a call that changes nothing.
    (...frame) => frames.at(-1) !== frame.join("|") && frames.push(frame.join("|")),
    (seconds, run) => {
      const mine = (timer = { at: now + seconds, run })
      return () => {
        if (timer === mine) timer = undefined
      }
    },
    () => now,
  )
  const pass = (to: number) => {
    while (timer && timer.at <= to) {
      const { at, run } = timer
      timer = undefined
      now = at
      run()
    }
    now = to
  }
  reel.wait(true)
  reel.line(1, "First sentence here.")
  reel.line(2, "Second one.")
  reel.line(1, "First sentence here.", "第一句。")
  reel.line(2, "Second one.", "第二句。")
  assert.deepEqual(frames, ["||pending", "First sentence here.||pending", "First sentence here.|第一句。|"])
  pass(0.7)
  assert.equal(frames.length, 3)
  pass(1.3)
  assert.equal(frames.at(-1), "Second one.|第二句。|")
  pass(4)
  assert.equal(frames.at(-1), "Second one.|第二句。|")
  pass(5)
  assert.equal(frames.at(-1), "||")
  reel.line(2, "Second one.", "late")
  assert.equal(frames.at(-1), "||")
})
