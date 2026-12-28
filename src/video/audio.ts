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

// `paused` says the speaker stopped there. Otherwise they were still talking, and the last words may be cut short.
export type Phrase = { pcm: Int16Array; paused: boolean }

const FRAME = 320 // 20 ms at 16 kHz
const LEAD = 10 // frames kept from before the first sound, so the first consonant isn't clipped
// Most sentences end in a pause within five seconds. A speaker who goes on past that is passed on every three.
const LONGEST = 250
const STEP = 150
const FLOOR = 0.000033
// A pause ends the phrase. One right after the first words is more often a hesitation, so it has to be longer.
const pauseFor = (frames: number) => (frames < 75 ? 24 : frames < 125 ? 15 : 10)

// Cuts the sound into phrases at the speaker's pauses. Loudness is judged against the quietest and the loudest
// recent moments, so steady noise or music under a voice does not count as someone talking.
export class SpeechFrames {
  private frame = new Int16Array(FRAME)
  private pos = 0
  private energy = 0
  private clip = new Int16Array(FRAME * LONGEST)
  private frames = 0
  private limit = LONGEST
  private pre = new Int16Array(FRAME * LEAD)
  private preIndex = 0
  private speech = 0
  private voiced = 0
  private quiet = 0
  private active = false
  private sum = 0
  private count = 0
  private phase = 0
  private lows = new Float32Array(8).fill(Infinity)
  private low = Infinity
  private seen = 0
  private peak = 0
  constructor(
    private rate: number,
    private emit: (phrase: Phrase) => void,
    private heard?: () => void,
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
      if (this.pos === FRAME) this.flushFrame()
    }
  }
  // The quietest half second of the last four is the room, the hiss or the music.
  private loud(level: number) {
    this.low = Math.min(this.low, level)
    if (++this.seen % 25 === 0) {
      this.lows.copyWithin(0, 1)
      this.lows[7] = this.low
      this.low = Infinity
    }
    this.peak = Math.max(level, this.peak * 0.994)
    const floor = Math.min(this.low, ...this.lows)
    return level > Math.max(FLOOR, floor * 4, this.peak * 0.04)
  }
  private flushFrame() {
    const level = this.energy / FRAME
    const voiced = this.loud(level)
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
        this.frames = LEAD
        this.limit = LONGEST
        this.voiced = this.speech
        this.heard?.()
      }
    } else if (voiced) this.voiced++
    this.pre.set(this.frame, this.preIndex)
    this.preIndex = (this.preIndex + FRAME) % this.pre.length
    if (!this.active) return
    this.clip.set(this.frame, this.frames++ * FRAME)
    if (this.quiet >= pauseFor(this.frames)) {
      // A cough or a click is not worth a request.
      if (this.voiced >= 12) this.send(this.frames - Math.max(0, this.quiet - 6), true)
      this.active = false
      this.quiet = 0
      this.speech = 0
      this.frames = 0
    } else if (this.frames === this.limit) {
      // Nobody paused. Pass on what there is: the listener hears the unfinished end again with what follows.
      this.send(this.frames, false)
      this.frames = 0
      this.limit = STEP
      this.voiced = 12
    }
  }
  private send(frames: number, paused: boolean) {
    this.emit({ pcm: this.clip.slice(0, frames * FRAME), paused })
  }
}
