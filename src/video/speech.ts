import { codeOf } from "../core/errors"
import type { Mood } from "../core/model"
import { toWav, type Phrase } from "./audio"
import { cleanCue } from "./timeline"
import { comma, measure, stops, unspaced, WIDEST } from "./youtube"

// A video with no captions: the sound arrives a phrase at a time, and each phrase is recognised once.
// A phrase can stop in the middle of a sentence, so the words wait here until the sentence is whole.

// A full stop ends a sentence only before a space: "3.5" and "example.com" stay whole.
// Three dots are someone trailing off, and the sentence goes on.
const ending = new RegExp(`(?:[!?]+|(?<!\\.)\\.(?!\\.))["'”’»)\\]]*(?=\\s)|[${stops}]+[”’」』）]*`, "gu")
const ended = new RegExp(`(?:[!?${stops}]|(?<!\\.)\\.)["'”’»)\\]」』）]*$`)
// A line that stops on one of these stops in the middle of a thought.
const dangling =
  /\b(?:the|an?|of|to|in|on|for|from|with|at|by|and|or|but|that|what|this|these|those|is|are|was|were|our|their|his|her|its|my|your|like)$/i
const SHORT = 14

const continues =
  /^(?:The|An?|And|But|Or|That|Which|Who|We|He|She|It|They|You|To|Of|In|On|For|With|As|Is|Are|Was|Were|Will|Would|Can|Could|This|These|Those|His|Her|Their|Our|My|Your|From|By|At|Not|Because|So|If|When|Then|Than|Have|Has|Had|Be|Been|Do|Does|Did|There|One|What|How|Why|Where)\b/
// `breath` is a pause between the two. Chinese and Japanese subtitles mark one with a space.
function join(a: string, b: string, breath = false) {
  if (!a || !b) return a || b
  if (unspaced.test(a.at(-1)!) && unspaced.test(b[0]))
    return a + (breath && !/\p{P}$/u.test(a) ? " " : "") + b
  // The recogniser starts every phrase with a capital, also in the middle of a sentence.
  if (!ended.test(a)) b = b.replace(continues, (word) => word.toLowerCase())
  return a + " " + b
}
// Cut a long sentence near its middle, at a comma when there is one.
function divide(text: string): string[] {
  if (measure(text) <= WIDEST) return [text]
  let cut = 0,
    best = -Infinity
  for (let i = 1; i < text.length - 1; i++) {
    const last = text[i - 1]
    if (last !== " " && !(unspaced.test(last) && unspaced.test(text[i]))) continue
    const before = text.slice(0, i).trimEnd()
    const score =
      (comma.test(before) ? 0.6 : dangling.test(before) ? -0.5 : 0) - Math.abs(i / text.length - 0.5) * 2.5
    if (score > best) {
      best = score
      cut = i
    }
  }
  if (!cut) return [text]
  return [...divide(text.slice(0, cut).trim()), ...divide(text.slice(cut).trim())]
}
// Where the last clause of an unfinished sentence begins, if what comes before is long enough for a line.
function clause(text: string) {
  for (let i = text.length - 2; i > 0; i--)
    if (comma.test(text[i]) && (text[i + 1] === " " || unspaced.test(text[i + 1])))
      if (measure(text.slice(0, i + 1)) >= SHORT * 3 && measure(text.slice(i + 1)) >= SHORT) return i + 1
  return 0
}
// Lines the way a subtitler would break them: a sentence each, long ones in two, "Yes." with its neighbour.
export function sentences(text: string): string[] {
  const parts: string[] = []
  let from = 0
  for (const m of text.matchAll(ending)) {
    parts.push(text.slice(from, m.index + m[0].length))
    from = m.index + m[0].length
  }
  parts.push(text.slice(from))
  const rows: string[] = []
  for (const part of parts.map((p) => p.trim()).filter(Boolean)) {
    const last = rows.at(-1)
    if (last && Math.min(measure(last), measure(part)) < SHORT && measure(join(last, part)) <= WIDEST)
      rows[rows.length - 1] = join(last, part)
    else rows.push(part)
  }
  return rows.flatMap(divide)
}

// What a recogniser writes when nobody is speaking: stage directions, and the credits it saw on a million videos.
// The last is half a character: some services cut their answer in the middle of one.
const aside = /[[(（【][^\])）】]{0,40}[\])）】]|\*[^*]{0,40}\*|[♪♫♬¶\uFFFD]+/g
const credits =
  /thanks? (?:you )?for watching|subtitles? by|amara\.org|please subscribe|字幕(?:由|提供|志愿者|製作|制作)|請?不吝點贊|请不吝点赞|明镜与点点|ご視聴ありがとうございま|チャンネル登録|시청해 ?주셔서|untertitel(?:ung)? (?:der|im auftrag)|sous-titres? (?:réalisés|par)/i
const alone = /^\P{L}*(?:music|applause|laughter|silence|音乐|音樂|掌声|掌聲|音楽|拍手)\P{L}*$/iu
// A quotation mark that was opened and never closed. With the last line as its hint, the recogniser repeats it.
function unquote(text: string) {
  text = text.replace(/(?<![\p{L}\p{N}])['‘’]|['‘’](?![\p{L}\p{N}])/gu, "")
  return (text.match(/["“”]/g)?.length ?? 0) % 2 ? text.replace(/["“”]/g, "") : text
}
// A first hint for the languages that are otherwise written without punctuation, or in the other script.
const openings: [RegExp, string][] = [
  [/^(?:zh|chinese|mandarin)/, "以下是普通话的句子，带有标点符号。"],
  [/^(?:ja|japanese)/, "以下は、句読点のついた日本語の文章です。"],
]
const word = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[\p{L}\p{M}\p{N}]+/gu
// Sound that is heard a second time starts a little early, and comes back with words that were already shown.
// The new words begin where the unfinished sentence began, or else after a repeat of the end of the last line.
function fresh(text: string, open: string, before: string) {
  const b = [...text.toLowerCase().matchAll(word)]
  const first = (open.toLowerCase().match(word) ?? []).slice(0, 3)
  if (first.length > 1)
    for (let i = 0; i < Math.min(24, b.length - first.length + 1); i++)
      if (first.every((w, j) => w === b[i + j][0])) return text.slice(b[i].index)
  const a = before.toLowerCase().match(word) ?? []
  for (let k = Math.min(12, a.length, b.length - 1); k > 1; k--)
    if (a.slice(-k).every((w, i) => w === b[i][0])) return text.slice(b[k].index)
  return text
}
// Where the last `share` of the sound begins. The share is a guess from the length of the words, so start
// 0.7 seconds before it, at the quietest moment nearby: between two words, with luck.
function cutBefore(pcm: Int16Array, share: number) {
  const frames = Math.floor(pcm.length / 320)
  const level = (frame: number) => {
    let sum = 0
    for (let i = frame * 320; i < (frame + 1) * 320; i++) sum += pcm[i] * pcm[i]
    return sum
  }
  const guess = Math.round(frames * (1 - share)) - 35
  let cut = 0,
    best = Infinity
  if (guess < 15) return 0
  for (let i = guess - 14; i < Math.min(frames - 1, guess + 15); i++) {
    const around = level(i - 1) + level(i) + level(i + 1)
    if (around < best) {
      best = around
      cut = i
    }
  }
  return cut * 320
}
const letters = /[\p{L}\p{N}]/gu
const bare = (text: string) => (text.toLowerCase().match(letters) ?? []).join("")
// The words of one phrase, or nothing when they cannot have been said in `seconds`.
export function spokenText(raw: string, seconds: number, prompt = "") {
  // The same few words over and over is the model stuck in a loop.
  const text = unquote(cleanCue(raw.replace(aside, " ")).replace(/(.{2,40}?)(?:\s*\1){3,}/gu, "$1")).trim()
  const size = bare(text).length
  if (!size || credits.test(text) || alone.test(text)) return ""
  const rate = measure(bare(text)) / seconds
  // Three letters a second is a stray "Thank you." over music. Over thirty is more than anyone can say.
  if (rate < 3 || rate > 34) return ""
  // With nothing to hear, it can hand the hint back.
  if (size >= 16 && bare(prompt).includes(bare(text))) return ""
  return text
}

const refused = ["auth", "params", "notFound", "access", "rate"]
export type Hints = { prompt: string; language?: string }
interface Wiring {
  language?: string
  // Without hints the request is the plainest one a Whisper-compatible service accepts.
  transcribe(
    wav: Blob,
    hints: Hints | undefined,
    signal: AbortSignal,
  ): Promise<{ text: string; language?: string }>
  translate(text: string, signal: AbortSignal): Promise<string>
  line(id: number, text: string, translated?: string, failed?: boolean): void
  mood(mood: Mood): void
  end(error: string): void
  after(seconds: number, run: () => void): () => void
}
const seconds = (phrase: Phrase) => phrase.pcm.length / 16000
function together(a: Int16Array, b: Int16Array) {
  const pcm = new Int16Array(a.length + b.length)
  pcm.set(a)
  pcm.set(b, a.length)
  return pcm
}

export class Listener {
  private queue: Phrase[] = []
  private busy = false
  // A sentence that was still going when its phrase ended: as words after a pause, as sound after a cut.
  private held = ""
  private tail?: Int16Array
  private open = ""
  private breath = false
  private said = ""
  private language?: string
  private plain = false
  private failures = 0
  private blanks = 0
  private closing = false
  private talking = false
  private serial = 0
  private work = new AbortController()
  private idle?: () => void
  private lull?: () => void
  constructor(private io: Wiring) {
    this.rest(10)
  }
  private rest(seconds: number) {
    this.lull?.()
    this.lull = this.io.after(seconds, () => this.io.mood("quiet"))
  }
  voice() {
    this.rest(20)
    // In a stretch without words the next sound is most likely more music.
    if (this.blanks < 2) this.io.mood("hearing")
    // The speaker went on after a hesitation. The words that waited belong with what comes now.
    this.talking = true
    if (this.idle) this.pause(7)
  }
  private pause(seconds: number) {
    this.idle?.()
    this.idle = this.io.after(seconds, () => this.flush())
  }
  hear(phrase: Phrase) {
    this.talking = !phrase.paused
    this.queue.push(phrase)
    // The service is slower than the speaker. Catch up, and say that something was skipped.
    if (this.queue.reduce((sum, p) => sum + seconds(p), 0) > 40) {
      this.queue = [phrase]
      this.tail = undefined
      this.flush()
      this.io.mood("behind")
    }
    void this.run()
  }
  private async run() {
    if (this.busy) return
    this.busy = true
    const { signal } = this.work
    this.idle?.()
    this.idle = undefined
    try {
      for (let phrase: Phrase | undefined; !signal.aborted && (phrase = this.queue.shift());) {
        // Phrases that arrived while the last request was out go together: one answer is quicker than two.
        for (let next; (next = this.queue[0]) && seconds(phrase) + seconds(next) < 20; this.queue.shift())
          phrase = { pcm: together(phrase.pcm, next.pcm), paused: next.paused }
        await this.take(phrase, signal)
      }
    } finally {
      this.busy = false
    }
    // After a jump in the video there is a new signal, and maybe new phrases. After stop() there is neither.
    if (signal.aborted) return void (signal !== this.work.signal && this.run())
    this.rest(10)
    // A sentence was left open and nothing followed.
    if (this.held || this.tail) this.pause(this.talking ? 7 : this.tail ? 5 : 2.5)
  }
  private async take(phrase: Phrase, signal: AbortSignal) {
    const again = !!this.tail
    if (this.tail) phrase = { pcm: together(this.tail, phrase.pcm), paused: phrase.paused }
    this.tail = undefined
    let heard
    for (;;)
      try {
        heard = await this.recognise(phrase, signal)
        break
      } catch (error) {
        // One failure is asked again with the same sound. A second, or a refusal, ends the session.
        if (signal.aborted || !this.again(error)) return
      }
    if (signal.aborted) return
    this.failures = 0
    let text = spokenText(heard.text, seconds(phrase), this.said)
    if (again) text = fresh(text, this.open, this.said)
    if (text) this.language ??= heard.language
    // A word or two in a stretch with no words in it is more of the same: "Thank you." over a piano.
    if (this.blanks > 1 && bare(text).length < 12) text = ""
    if (!text) {
      if (phrase.paused) this.flush()
      if (++this.blanks > 1) this.io.mood("unclear")
      return
    }
    this.blanks = 0
    const full = join(this.held, text, this.breath)
    this.breath = phrase.paused
    // The words after the last full stop are a sentence that is still going.
    let at = ended.test(full) ? full.length : 0
    if (!at) for (const m of full.matchAll(ending)) at = m.index + m[0].length
    let rows = sentences(full.slice(0, at))
    let rest = full.slice(at).trim()
    // Hearing the end again brought nothing new: applause, or music.
    const stale = again && bare(text).length < bare(this.open).length + 3
    this.open = ""
    const closing = this.closing
    this.closing = false
    if (
      phrase.paused &&
      !closing &&
      (measure(rest) < SHORT * 3 || (dangling.test(rest) && measure(rest) <= WIDEST))
    ) {
      // A few words with no full stop are the start of something, and so is a line that ends on "from what".
      this.held = rest
    } else if (phrase.paused || stale || (!at && seconds(phrase) > 7)) {
      rows = sentences(full)
      this.held = ""
    } else {
      // Cut in mid-speech, the last sentence is unfinished whatever the recogniser wrote after it. Its sound
      // goes in front of the next phrase, to be heard again with its ending.
      rest ||= rows.pop()!
      // A long one is shown a clause at a time: a clause is over once words follow its comma.
      const from = clause(rest)
      if (from) rows.push(rest.slice(0, from))
      rest = rest.slice(from).trim()
      const share = Math.min(1, measure(rest) / measure(text))
      this.tail = phrase.pcm.slice(cutBefore(phrase.pcm, share))
      this.open = rows.length || !this.held ? rest : rest.slice(this.held.length).trim()
      if (rows.length) this.held = ""
    }
    for (const row of rows) this.show(row, signal)
  }
  private async recognise(phrase: Phrase, signal: AbortSignal) {
    const wav = toWav(phrase.pcm)
    if (this.plain) return this.io.transcribe(wav, undefined, signal)
    try {
      const language = this.io.language ?? this.language ?? ""
      const opening = openings.find(([name]) => name.test(language))?.[1] ?? ""
      // Chinese gets the opening alone. With an earlier line after it, one line in traditional characters
      // would turn every later one traditional.
      return await this.io.transcribe(
        wav,
        { prompt: opening || join(this.said, this.held).slice(-200), language: this.io.language },
        signal,
      )
    } catch (error) {
      // Not every service knows the extra fields, and some say so with a 500 or an answer nobody can read.
      // Ask again the plain way, and keep to it if that works.
      const code = codeOf(error)
      if (signal.aborted || (code !== "params" && refused.includes(code))) throw error
      const heard = await this.io.transcribe(wav, undefined, signal)
      this.plain = true
      return heard
    }
  }
  private flush() {
    this.idle?.()
    this.idle = undefined
    const { held, tail } = this
    this.held = ""
    this.tail = undefined
    this.closing = !!tail
    if (tail) this.hear({ pcm: tail, paused: true })
    else if (held) this.show(held, this.work.signal)
  }
  private show(text: string, signal: AbortSignal) {
    const id = ++this.serial
    this.said = join(this.said, text).slice(-200)
    this.io.line(id, text)
    const ask = (again: boolean): Promise<void> =>
      this.io.translate(text, signal).then(
        (translated) => {
          if (!signal.aborted) this.io.line(id, text, translated)
        },
        (error) => {
          if (signal.aborted) return
          // A translation that fails is asked for once more. The words stay on screen either way.
          if (refused.includes(codeOf(error))) this.io.end(codeOf(error))
          else if (again) return ask(false)
          this.io.line(id, text, "", true)
        },
      )
    void ask(true)
  }
  private again(error: unknown) {
    const code = codeOf(error)
    if (++this.failures > 1 || refused.includes(code)) {
      this.io.end(code)
      return false
    }
    this.io.mood("retry")
    return true
  }
  // The viewer jumped somewhere else in the video.
  reset() {
    this.work.abort()
    this.work = new AbortController()
    this.idle?.()
    this.queue = []
    this.held = this.said = this.open = ""
    this.tail = undefined
    this.blanks = 0
    this.closing = this.breath = this.talking = false
    this.io.mood("")
  }
  stop() {
    this.work.abort()
    this.idle?.()
    this.lull?.()
    this.queue = []
  }
}

type Row = { id: number; source: string; target?: string; failed?: boolean; shown?: number; read?: number }
const settled = (row?: Row) => !!row && (row.target !== undefined || !!row.failed)
// Puts the lines on screen one at a time. Several can arrive together, and each needs long enough to be read.
export class Reel {
  private rows: Row[] = []
  private timer?: () => void
  private hearing = false
  constructor(
    private show: (source: string, target: string, state: "" | "pending" | "failed") => void,
    private after: (seconds: number, run: () => void) => () => void,
    private now: () => number,
  ) {}
  line(id: number, source: string, target?: string, failed?: boolean) {
    this.hearing = false
    let row = this.rows.find((r) => r.id === id)
    // A translation for a line that already left the screen.
    if (!row && (target !== undefined || failed)) return
    if (!row) this.rows.push((row = { id, source }))
    if (target !== undefined || failed) Object.assign(row, { target, failed })
    this.turn()
  }
  // Someone is speaking and there is nothing to show yet.
  wait(on: boolean) {
    this.hearing = on
    if (!this.rows.length) this.turn()
  }
  clear() {
    this.timer?.()
    this.rows = []
    this.hearing = false
    this.show("", "", "")
  }
  private turn = () => {
    this.timer?.()
    const [head, next] = this.rows
    if (!head) {
      this.show("", "", this.hearing ? "pending" : "")
      if (this.hearing) this.timer = this.after(12, () => this.wait(false))
      return
    }
    const now = this.now()
    head.shown ??= now
    if (settled(head)) head.read ??= now
    this.show(head.source, head.target ?? "", head.failed ? "failed" : settled(head) ? "" : "pending")
    const size = Math.max(measure(head.source), measure(head.target ?? ""))
    let until = Infinity
    if (next) {
      // Reading time, less of it when lines are piling up, and a moment more if the next one is not translated yet.
      const read = Math.min(3, Math.max(1.2, size * 0.04)) * (this.rows.length > 2 ? 0.7 : 1)
      // A translation that is still on its way gets four seconds to arrive.
      until = (head.read === undefined ? head.shown + 4 : head.read + read) + (settled(next) ? 0 : 1)
    } else if (head.read !== undefined) until = head.read + Math.min(8, Math.max(3.5, size * 0.09))
    if (until <= now) {
      this.rows.shift()
      this.turn()
    } else if (until < Infinity)
      this.timer = this.after(until - now, () => {
        this.rows.shift()
        this.turn()
      })
  }
}
