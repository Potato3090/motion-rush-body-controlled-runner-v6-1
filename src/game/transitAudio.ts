export type Cue = 'three' | 'two' | 'one' | 'go' | 'coin' | 'impact'

const COIN_MIN_INTERVAL = 0.14
const COIN_MAX_DURATION = 0.13

const cues: Cue[] = ['three', 'two', 'one', 'go', 'coin', 'impact']

export class TransitAudio {
  private context?: AudioContext
  private samples = new Map<Cue, Promise<AudioBuffer>>()
  private musicWanted = false
  private musicBuffer?: Promise<AudioBuffer>
  private music?: { source: AudioBufferSourceNode; gain: GainNode; started: number; duration: number }
  private musicOffset = 0
  private lastCoinAt = -Infinity
  muted = false

  unlock() {
    try {
      const Constructor = window.AudioContext || (window as Window & {
        webkitAudioContext?: typeof AudioContext
      }).webkitAudioContext
      if (!Constructor) return
      const context = this.context ??= new Constructor()
      if (context.state === 'suspended') void context.resume().catch(() => undefined)
      return context
    } catch {
      return undefined
    }
  }

  private prepare(context: AudioContext, cue: Cue) {
    let sample = this.samples.get(cue)
    if (!sample) {
      sample = fetch(`${import.meta.env.BASE_URL}assets/cue-${cue}.mp3`).then(async (response) => {
        if (!response.ok) throw new Error(`The ${cue} audio cue is unavailable`)
        return context.decodeAudioData(await response.arrayBuffer())
      }).catch((error: unknown) => {
        this.samples.delete(cue)
        throw error
      })
      this.samples.set(cue, sample)
    }
    return sample
  }

  warmUp() {
    const context = this.unlock()
    if (context) void Promise.allSettled(cues.map((cue) => this.prepare(context, cue)))
  }

  play(cue: Cue) {
    if (this.muted) return
    const context = this.unlock()
    if (!context) return
    const requestedAt = performance.now()
    void this.prepare(context, cue).then((sample) => {
      if (this.muted || context.state !== 'running' || performance.now() - requestedAt > 250) return
      if (cue === 'coin') {
        if (context.currentTime - this.lastCoinAt < COIN_MIN_INTERVAL) return
        this.lastCoinAt = context.currentTime
      }
      const source = context.createBufferSource()
      const gain = context.createGain()
      source.buffer = sample
      gain.gain.value = cue === 'impact' ? 0.4 : cue === 'coin' ? 0.24 : 0.26
      source.connect(gain).connect(context.destination)
      source.onended = () => { source.disconnect(); gain.disconnect() }
      if (cue === 'coin') source.start(0, 0, Math.min(sample.duration, COIN_MAX_DURATION))
      else source.start()
    }).catch(() => undefined)
  }

  setMusic(wanted: boolean) {
    this.musicWanted = wanted
    if (!wanted) {
      this.stopMusic()
      return
    }
    const context = this.unlock()
    if (!context || this.music) return
    const load = this.musicBuffer ??= fetch(`${import.meta.env.BASE_URL}assets/north-quay-loop.mp3`)
      .then(async (response) => {
        if (!response.ok) throw new Error('The soundtrack is unavailable')
        return context.decodeAudioData(await response.arrayBuffer())
      }).catch((error: unknown) => {
        this.musicBuffer = undefined
        throw error
      })
    void load.then((buffer) => {
      if (!this.musicWanted || this.music || this.context !== context) return
      const now = context.currentTime
      const source = context.createBufferSource()
      const gain = context.createGain()
      source.buffer = buffer
      source.loop = true
      gain.gain.setValueAtTime(0, now)
      gain.gain.linearRampToValueAtTime(0.50, now + 0.42)
      source.connect(gain).connect(context.destination)
      source.onended = () => { source.disconnect(); gain.disconnect() }
      source.start(now, this.musicOffset % buffer.duration)
      this.music = { source, gain, started: now, duration: buffer.duration }
    }).catch(() => undefined)
  }

  private stopMusic() {
    const active = this.music
    const context = this.context
    if (!active || !context) return
    this.music = undefined
    const now = context.currentTime
    this.musicOffset = (this.musicOffset + now - active.started) % active.duration
    if (typeof active.gain.gain.cancelAndHoldAtTime === 'function') {
      active.gain.gain.cancelAndHoldAtTime(now)
    } else {
      const currentGain = active.gain.gain.value
      active.gain.gain.cancelScheduledValues(now)
      active.gain.gain.setValueAtTime(currentGain, now)
    }
    active.gain.gain.linearRampToValueAtTime(0, now + 0.18)
    active.source.stop(now + 0.19)
  }

  dispose() {
    this.setMusic(false)
    if (this.context) void this.context.close().catch(() => undefined)
    this.context = undefined
    this.musicBuffer = undefined
    this.musicOffset = 0
    this.samples.clear()
    this.lastCoinAt = -Infinity
  }

}
