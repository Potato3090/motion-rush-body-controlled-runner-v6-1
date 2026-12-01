export type Cue = 'three' | 'two' | 'one' | 'go' | 'coin' | 'impact'

const cues: Cue[] = ['three', 'two', 'one', 'go', 'coin', 'impact']

export class TransitAudio {
  private context?: AudioContext
  private samples = new Map<Cue, Promise<AudioBuffer>>()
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
      const source = context.createBufferSource()
      const gain = context.createGain()
      source.buffer = sample
      gain.gain.value = cue === 'impact' ? 0.4 : 0.26
      source.connect(gain).connect(context.destination)
      source.onended = () => { source.disconnect(); gain.disconnect() }
      source.start()
    }).catch(() => undefined)
  }
}
