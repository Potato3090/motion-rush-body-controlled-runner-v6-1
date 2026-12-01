export type Cue = 'three' | 'two' | 'one' | 'go' | 'coin' | 'impact' | 'power' | 'board-break'

const COIN_STREAK_GAP = 0.64
const COIN_STREAK_RANGE = 16
const COIN_STREAK_DECAY = 0.855

const cues: Cue[] = ['three', 'two', 'one', 'go', 'coin', 'impact', 'power', 'board-break']

export class TransitAudio {
  private context?: AudioContext
  private samples = new Map<Cue, Promise<AudioBuffer>>()
  private lastCoinAt = -Infinity
  private coinStreak = 0
  private nextCoinAt = 0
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
      const file = cue === 'coin' ? 'cue-coin-light.wav' : `cue-${cue}.mp3`
      sample = fetch(`${import.meta.env.BASE_URL}assets/${file}`).then(async (response) => {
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
      const source = context.createBufferSource()
      const gain = context.createGain()
      source.buffer = sample
      gain.gain.value = cue === 'impact' ? 0.4 : cue === 'coin' ? 0.31 : 0.26
      if (cue === 'coin') {
        const now = context.currentTime
        this.coinStreak = now - this.lastCoinAt <= COIN_STREAK_GAP ? this.coinStreak + 1 : 0
        this.lastCoinAt = now
        // Large intervals announce the start of a streak. Longer streaks
        // continue to rise in smaller steps within the same soft register.
        const semitones = COIN_STREAK_RANGE * (1 - COIN_STREAK_DECAY ** this.coinStreak)
        source.playbackRate.value = 2 ** (semitones / 12)
        gain.gain.value *= 1 - semitones * 0.013
        const filter = context.createBiquadFilter()
        filter.type = 'lowpass'
        filter.frequency.value = 1460
        filter.Q.value = 0.25
        source.connect(filter).connect(gain).connect(context.destination)
        source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect() }
        const start = Math.max(now, this.nextCoinAt)
        this.nextCoinAt = start + 0.025
        source.start(start)
      } else {
        source.connect(gain).connect(context.destination)
        source.onended = () => { source.disconnect(); gain.disconnect() }
        source.start()
      }
    }).catch(() => undefined)
  }

  resetCoinStreak() {
    this.lastCoinAt = -Infinity
    this.nextCoinAt = 0
    this.coinStreak = 0
  }

  dispose() {
    if (this.context) void this.context.close().catch(() => undefined)
    this.context = undefined
    this.samples.clear()
    this.resetCoinStreak()
  }

}
