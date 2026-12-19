import { SpeechFrames } from "./audio"
declare const sampleRate: number
declare class AudioWorkletProcessor {
  port: MessagePort
}
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void
class Capture extends AudioWorkletProcessor {
  private chunks = new SpeechFrames(sampleRate, (pcm) => this.port.postMessage(pcm, [pcm.buffer]))
  constructor() {
    super()
    this.port.onmessage = (event) => {
      if (event.data === "reset")
        this.chunks = new SpeechFrames(sampleRate, (pcm) => this.port.postMessage(pcm, [pcm.buffer]))
    }
  }
  process(input: Float32Array[][]) {
    this.chunks.push(input[0] ?? [])
    return true
  }
}
registerProcessor("rove-speech", Capture)
