// Builds the clips that `npm run study:speech` plays: synthetic voices with known words, and excerpts of real
// recordings when their files are in .local/asr/raw (see docs/speech.md for where they come from).
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"

const dir = resolve(".local/asr")
const raw = dir + "/raw"
const out = dir + "/clips"
mkdirSync(out, { recursive: true })

const texts = {
  en: `Most people think a bridge is held up by its towers, but that is only half of the story. The cables carry the weight of the road, and the towers simply push that weight down into the ground. When the wind blows across the deck, the whole structure moves a little, which is exactly what the engineers intended. A bridge that could not move at all would crack within a few years. So how do you test a design before anyone drives over it? You build a small model, put it in a wind tunnel, and watch what happens. In nineteen forty, one famous bridge twisted itself apart in a moderate breeze, because nobody had tried that. Since then, every long bridge has been tested this way, and the lesson has never been forgotten.`,
  zh: `很多人以为，学一门语言最难的是背单词，其实真正难的是开口说话。刚开始的时候，你会觉得自己说的每一句话都不对，别人好像也听不懂。可是只要坚持下去，三个月以后，情况就完全不一样了。我有一个朋友，去年搬到了东京，一句日语都不会说。他每天早上去同一家咖啡店，和店员聊五分钟。到了年底，他已经可以用日语开会了。所以，方法其实很简单：每天说一点，不要怕说错。你觉得这个办法怎么样？如果你也想试试，今天就可以开始。`,
  ja: `東京の地下鉄は、世界でいちばん複雑だと言われています。初めて乗る人は、路線図を見ただけで頭が痛くなるかもしれません。でも、実際に使ってみると、思ったより簡単です。駅にはそれぞれ番号がついていて、色で路線を見分けることができます。電車はほとんど時間どおりに来ますし、乗り換えの案内も丁寧です。朝のラッシュの時間だけは、避けたほうがいいでしょう。とても混んでいて、身動きが取れなくなることもあります。それでも、一度慣れてしまえば、これほど便利な乗り物はありません。みなさんも、ぜひ試してみてください。`,
  hi: `आज हम नदी के किनारे चलेंगे और पुरानी चक्की देखेंगे। यह चक्की सौ साल से भी ज़्यादा पुरानी है, और आज भी पानी से चलती है। गाँव के लोग यहाँ अपना गेहूँ पिसवाने आते हैं। क्या आपने कभी ऐसी चक्की देखी है? पहले हर गाँव में एक चक्की होती थी, लेकिन अब बहुत कम बची हैं। इसके बाद हम सब लोग पहाड़ी के ऊपर वाले मंदिर तक जाएंगे। वहाँ से पूरी घाटी दिखाई देती है, और शाम को सूरज डूबते समय नज़ारा बहुत सुंदर होता है। रास्ता थोड़ा लंबा है, इसलिए पानी साथ रखना मत भूलिए। अगर आप थक जाएं, तो बीच में चाय की एक छोटी दुकान भी है। चलिए, अब शुरू करते हैं।`,
}
const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { stdio: ["ignore", "ignore", "pipe"] })
  if (r.status !== 0) throw Error(cmd + " failed: " + r.stderr.toString().slice(-400))
}
const ff = (...args) => run("ffmpeg", ["-y", "-v", "error", ...args])
const pcm = ["-ar", "48000", "-ac", "1", "-c:a", "pcm_s16le"]
const info = {}
function say(name, lang, voice, rate, text) {
  const aiff = out + "/" + name + ".aiff"
  run("say", ["-v", voice, "-r", String(rate), "-o", aiff, text])
  ff("-i", aiff, ...pcm, out + "/" + name + ".wav")
  info[name] = { lang, text, kind: "synthetic" }
}
say("en-say", "en", "Samantha", 170, texts.en)
say("en-fast", "en", "Samantha", 250, texts.en)
say("zh-say", "zh", "Tingting", 180, texts.zh)
say("ja-say", "ja", "Kyoko", 180, texts.ja)
say("hi-say", "hi", "Lekha", 170, texts.hi)
// The same fast voice with every pause taken out: nobody breathes for forty seconds.
ff(
  "-i",
  out + "/en-fast.wav",
  "-af",
  "silenceremove=stop_periods=-1:stop_duration=0.09:stop_threshold=-42dB",
  ...pcm,
  out + "/en-nonstop.wav",
)
info["en-nonstop"] = { lang: "en", text: texts.en, kind: "synthetic" }

const music = raw + "/piano.mp3"
function mix(name, from, base, gap) {
  // Speech at -18 LUFS, the piano `gap` dB under it.
  ff(
    "-i",
    out + "/" + from + ".wav",
    "-ss",
    "125",
    "-i",
    music,
    "-filter_complex",
    `[0]loudnorm=I=-18[a];[1]loudnorm=I=${-18 - gap}[b];[a][b]amix=inputs=2:duration=first:normalize=0`,
    ...pcm,
    out + "/" + name + ".wav",
  )
  info[name] = { ...base, music: gap }
}
if (existsSync(music)) {
  mix("en-music", "en-say", info["en-say"], 6)
  ff("-ss", "125", "-t", "40", "-i", music, "-af", "loudnorm=I=-20", ...pcm, out + "/music-only.wav")
  info["music-only"] = { lang: "en", text: "", kind: "no speech" }
}
ff("-f", "lavfi", "-t", "30", "-i", "anoisesrc=color=pink:amplitude=0.004", ...pcm, out + "/hiss-only.wav")
info["hiss-only"] = { lang: "en", text: "", kind: "no speech" }

// Real voices. LibriSpeech comes with the words; the others are judged against a slow whole-file pass.
const cut = (name, lang, file, from, seconds) => {
  if (!existsSync(file)) return
  ff("-ss", String(from), "-t", String(seconds), "-i", file, ...pcm, out + "/" + name + ".wav")
  info[name] = { lang, kind: "real" }
}
cut("zh-real", "zh", raw + "/zh.mp3", 25, 80)
cut("ja-real", "ja", raw + "/ja.mp3", 30, 80)
cut("en-speech", "en", raw + "/jfk.ogg", 512, 80)
cut("en-talk", "en", raw + "/talk.mp3", 620, 80)
cut("en-story", "en", raw + "/story.mp3", 45, 70)
const chapter = raw + "/libri/LibriSpeech/test-clean/121/127105"
if (existsSync(chapter)) {
  const words = new Map(
    readFileSync(chapter + "/121-127105.trans.txt", "utf8")
      .trim()
      .split("\n")
      .map((row) => [row.slice(0, row.indexOf(" ")), row.slice(row.indexOf(" ") + 1)]),
  )
  const files = readdirSync(chapter)
    .filter((f) => f.endsWith(".flac"))
    .sort()
    .slice(0, 14)
  const list = out + "/libri.txt"
  writeFileSync(list, files.map((f) => `file '${chapter}/${f}'`).join("\n"))
  ff("-f", "concat", "-safe", "0", "-i", list, ...pcm, out + "/en-real.wav")
  info["en-real"] = {
    lang: "en",
    kind: "real",
    text: files.map((f) => words.get(f.slice(0, -5))).join(" "),
    spelled: true,
  }
  if (existsSync(music)) mix("en-real-music", "en-real", info["en-real"], 6)
}
// The study needs to know when each word was said. The same model, given the whole clip at once, says so.
const cli = resolve(".local/whisper/build/bin/whisper-cli")
const model = resolve(".local/ggml-large-v3-turbo-q5_0.bin")
mkdirSync(dir + "/ref", { recursive: true })
for (const [name, clip] of Object.entries(info)) {
  const ref = dir + "/ref/" + name
  if (existsSync(ref + ".json") || !existsSync(cli)) continue
  ff("-i", out + "/" + name + ".wav", "-ar", "16000", "-ac", "1", ref + ".16k.wav")
  // One word to a segment, split at spaces except where the language is written without them.
  // No memory of the lines before: with it, a long clip can end in one word repeated to the end.
  const whole = ["zh", "ja"].includes(clip.lang) ? [] : ["-sow"]
  run(cli, [
    "-m",
    model,
    "-l",
    clip.lang,
    "-ml",
    "1",
    "-mc",
    "0",
    ...whole,
    "-oj",
    "-of",
    ref,
    "-np",
    ref + ".16k.wav",
  ])
}
writeFileSync(out + "/clips.json", JSON.stringify(info, null, 2) + "\n")
console.log(Object.keys(info).join(" "))
