export function toWav(pcm: Int16Array) {
  const output = new ArrayBuffer(44 + pcm.byteLength)
  const header = new DataView(output)
  function put(index: number, name: string) {
    for (let i = 0; i < name.length; i++) header.setUint8(index + i, name.charCodeAt(i))
  }
  put(0, "RIFF")
  header.setUint32(4, output.byteLength - 8, true)
  put(8, "WAVE")
  put(12, "fmt ")
  header.setUint32(16, 16, true)
  header.setUint16(20, 1, true)
  header.setUint16(22, 1, true)
  header.setUint32(24, 16000, true)
  header.setUint32(28, 32000, true)
  header.setUint16(32, 2, true)
  header.setUint16(34, 16, true)
  put(36, "data")
  header.setUint32(40, pcm.byteLength, true)
  new Int16Array(output, 44).set(pcm)
  return new Blob([output], { type: "audio/wav" })
}

// RMS frames include a short lead-in, so the first consonant isn't clipped.
export class SpeechFrames {
  private frame = new Int16Array(320)
  private pos = 0
  private length = 0
  private energy = 0
  private clip = new Int16Array(16000 * 4)
  private pre = new Int16Array(3200)
  private preIndex = 0
  private speech = 0
  private quiet = 0
  private active = false
  private sum = 0
  private count = 0
  private phase = 0
  constructor(
    private rate: number,
    private emit: (audio: Int16Array) => void,
  ) {}
  push(channels: Float32Array[]) {
    if (!channels.length || !channels[0].length) return
    const a = channels[0],
      b = channels[1] ?? a
    for (let i = 0; i < a.length; i++) {
      this.sum += (a[i] + b[i]) * 0.5
      this.count++
      this.phase += 16000
      if (this.phase < this.rate) continue
      this.phase -= this.rate
      const amplitude = Math.max(-1, Math.min(1, this.sum / this.count))
      this.sum = 0
      this.count = 0
      this.frame[this.pos++] = amplitude * 32767
      this.energy += amplitude * amplitude
      if (this.pos === this.frame.length) this.flushFrame()
    }
  }
  private flushFrame() {
    const voiced = this.energy / this.frame.length > 0.000033
    this.pos = 0
    this.energy = 0
    if (voiced) {
      this.speech++
      this.quiet = 0
    } else this.quiet++
    if (!this.active) {
      if (this.quiet >= 3) this.speech = 0
      if (this.speech >= 2) {
        this.active = true
        this.clip.set(this.pre.subarray(this.preIndex))
        this.clip.set(this.pre.subarray(0, this.preIndex), this.pre.length - this.preIndex)
        this.length = this.pre.length
      }
    }
    this.pre.set(this.frame, this.preIndex)
    this.preIndex = (this.preIndex + this.frame.length) % this.pre.length
    if (!this.active) return
    this.clip.set(this.frame, this.length)
    this.length += this.frame.length
    // End a phrase at a natural pause, shortening the wait on long utterances.
    const gap = this.length < 28800 ? 22 : this.length >= 44800 ? 10 : 14
    if (this.quiet >= gap || this.length === this.clip.length) {
      if (this.speech >= 7) this.emit(this.clip.slice(0, this.length))
      this.active = false
      this.quiet = 0
      this.speech = 0
      this.length = 0
    }
  }
}
