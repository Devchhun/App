/** At most `size` holders at once; the rest wait their turn in order. A
 * freed slot goes straight to the next one waiting, so the count never
 * goes over. `take()` resolves with a release function (calling it twice
 * is harmless). */
export interface Slots {
  take(): Promise<() => void>
  /** How many hold a slot, and how many wait (for tests and logs). */
  state(): { busy: number; waiting: number }
}

export function createSlots(size: number): Slots {
  const limit = Math.max(1, Math.floor(size))
  let busy = 0
  const waiting: Array<() => void> = []
  return {
    take: () =>
      new Promise((resolve) => {
        const grant = (): void => {
          let released = false
          resolve(() => {
            if (released) return
            released = true
            const next = waiting.shift()
            if (next) next()
            else busy--
          })
        }
        if (busy < limit) {
          busy++
          grant()
        } else {
          waiting.push(grant)
        }
      }),
    state: () => ({ busy, waiting: waiting.length })
  }
}
