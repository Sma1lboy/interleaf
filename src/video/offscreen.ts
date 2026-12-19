import { reply, translateText } from "../core/bridge"
import { codeOf, fail } from "../core/errors"
import { isTarget } from "../core/language"
import type { Endpoint, Pair } from "../core/model"
import { transcribe } from "../background/transport"
import { toWav } from "./audio"

type Start = { streamId: string; token: string; speech: Endpoint; pair: Pair }
type Message = { to: "offscreen" } & (({ cmd: "start" } & Start) | { cmd: "stop" | "reset"; token: string })
class AudioSession {
  controller = new AbortController()
  stream?: MediaStream
  context?: AudioContext
  node?: AudioWorkletNode
  source?: MediaStreamAudioSourceNode
  sequence = 0
  shown = 0
  spokenAt = -Infinity
  phrases = new AbortController()
  inFlight = 0
  backpressure?: Int16Array
  failures = 0
  constructor(readonly opts: Start) {}
  private notify(kind: string, data: Record<string, string>) {
    if (!this.controller.signal.aborted)
      void chrome.runtime.sendMessage({ kind, token: this.opts.token, ...data }).catch(() => this.stop())
  }
  async start() {
    const audio = {
      mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: this.opts.streamId },
    } as MediaTrackConstraints
    this.stream = await navigator.mediaDevices.getUserMedia({ audio, video: false })
    if (this.controller.signal.aborted) {
      this.stop()
      fail("canceled")
    }
    this.context = new AudioContext({ latencyHint: "interactive" })
    const ctx = this.context
    this.source = ctx.createMediaStreamSource(this.stream)
    this.source.connect(ctx.destination)
    await ctx.audioWorklet.addModule(chrome.runtime.getURL("pcm.js"))
    if (this.controller.signal.aborted) fail("canceled")
    const node = (this.node = new AudioWorkletNode(ctx, "rove-speech", {
      numberOfInputs: 1,
      numberOfOutputs: 0,
    }))
    node.port.onmessage = (e) => void this.consume(e.data)
    node.onprocessorerror = () => this.notify("speech-ended", { error: "capture" })
    this.source.connect(node)
    for (const track of this.stream.getTracks())
      track.addEventListener("ended", () => this.notify("speech-ended", {}), { once: true })
    await ctx.resume()
  }
  private async consume(chunk: Int16Array) {
    const signal = this.phrases.signal
    if (signal.aborted || this.controller.signal.aborted) return
    if (this.inFlight >= 2) {
      this.backpressure = chunk
      return
    }
    this.inFlight++
    const seq = ++this.sequence
    try {
      const text = await transcribe(this.opts.speech, toWav(chunk), signal)
      if (signal.aborted || !text || this.shown >= seq) return
      if (this.shown === seq - 1 && performance.now() - this.spokenAt > 1500)
        this.notify("speech-line", { text, translated: "" })
      const translated = isTarget(text, this.opts.pair)
        ? text
        : await translateText(text, this.opts.pair, "caption", signal)
      if (signal.aborted || this.shown >= seq) return
      this.shown = seq
      this.spokenAt = performance.now()
      this.failures = 0
      this.notify("speech-line", { text, translated })
    } catch (error) {
      if (signal.aborted) return
      const code = codeOf(error)
      if (++this.failures > 1 || ["auth", "params", "notFound", "access", "rate"].includes(code))
        this.notify("speech-ended", { error: code })
    } finally {
      this.inFlight--
      const next = this.backpressure
      this.backpressure = undefined
      if (next && !signal.aborted) void this.consume(next)
    }
  }
  reset() {
    this.phrases.abort()
    this.phrases = new AbortController()
    this.backpressure = undefined
    this.shown = this.sequence
    this.spokenAt = -Infinity
    this.node?.port.postMessage("reset")
  }
  stop() {
    this.controller.abort()
    this.phrases.abort()
    this.node?.port.close()
    this.source?.disconnect()
    for (const track of this.stream?.getTracks() ?? []) track.stop()
    if (this.context?.state !== "closed") void this.context?.close()
    this.backpressure = undefined
  }
}
let session: AudioSession | undefined
async function start(message: Start) {
  if (session) fail("audioBusy")
  const active = (session = new AudioSession(message))
  try {
    await active.start()
  } catch {
    active.stop()
    if (session === active) session = undefined
    fail("capture")
  }
}
chrome.runtime.onMessage.addListener((msg: Message, sender, respond) => {
  if (
    msg?.to !== "offscreen" ||
    sender.id !== chrome.runtime.id ||
    sender.url !== chrome.runtime.getURL("worker.js")
  )
    return
  if (msg.cmd === "start") return reply(start(msg), respond)
  if (msg.cmd === "reset" && session?.opts.token === msg.token) session.reset()
  if (msg.cmd === "stop" && session?.opts.token === msg.token) {
    session.stop()
    session = undefined
  }
  respond({ ok: true })
})
