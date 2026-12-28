import { SpeechFrames } from "./audio"
declare const sampleRate: number
declare class AudioWorkletProcessor {
  port: MessagePort
}
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void
class Capture extends AudioWorkletProcessor {
  private chunks = this.fresh()
  constructor() {
    super()
    this.port.onmessage = (event) => {
      if (event.data === "reset") this.chunks = this.fresh()
    }
  }
  private fresh() {
    return new SpeechFrames(
      sampleRate,
      (phrase) => this.port.postMessage(phrase, [phrase.pcm.buffer]),
      () => this.port.postMessage("voice"),
    )
  }
  process(input: Float32Array[][]) {
    this.chunks.push(input[0] ?? [])
    return true
  }
}
registerProcessor("rove-speech", Capture)
