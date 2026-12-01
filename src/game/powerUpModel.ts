export const POWER_UPS = {
  magnet: { label: 'Coin Magnet', duration: 11 },
  jetpack: { label: 'Jetpack', duration: 7 },
  pogo: { label: 'Pogo Boost', duration: 8 },
  double: { label: '2× Score', duration: 13 },
} as const

export type PowerUpKind = keyof typeof POWER_UPS

export const POWER_UP_ORDER: readonly PowerUpKind[] = ['magnet', 'jetpack', 'pogo', 'double']
export type PowerUpSnapshot = { kind: PowerUpKind; remaining: number; duration: number }

export const JETPACK_HEIGHT = 6.4
export const POGO_VELOCITY = 17.4

export class PowerUps {
  private remaining: Record<PowerUpKind, number> = { magnet: 0, jetpack: 0, pogo: 0, double: 0 }

  has(kind: PowerUpKind) {
    return this.remaining[kind] > 0
  }

  activate(kind: PowerUpKind) {
    if (kind === 'jetpack') this.remaining.pogo = 0
    if (kind === 'pogo') this.remaining.jetpack = 0
    this.remaining[kind] = POWER_UPS[kind].duration
  }

  step(delta: number) {
    for (const kind of POWER_UP_ORDER) {
      this.remaining[kind] = Math.max(0, this.remaining[kind] - delta)
    }
  }

  reset() {
    for (const kind of POWER_UP_ORDER) this.remaining[kind] = 0
  }

  snapshot(): PowerUpSnapshot[] {
    return POWER_UP_ORDER.filter((kind) => this.has(kind)).map((kind) => ({
      kind,
      remaining: this.remaining[kind],
      duration: POWER_UPS[kind].duration,
    }))
  }
}
