import { describe, expect, it } from 'vitest'
import { createSlots } from './slots'

describe('createSlots', () => {
  it('never lets more than the limit run, and runs every job in order', async () => {
    const slots = createSlots(3)
    let running = 0
    let most = 0
    const order: number[] = []
    await Promise.all(
      Array.from({ length: 40 }, async (_, i) => {
        const release = await slots.take()
        running++
        most = Math.max(most, running)
        order.push(i)
        await new Promise((r) => setTimeout(r, 1))
        running--
        release()
        release() // twice is harmless
      })
    )
    expect(most).toBe(3)
    expect(order).toEqual(Array.from({ length: 40 }, (_, i) => i))
    expect(slots.state()).toEqual({ busy: 0, waiting: 0 })
  })

  it('a released slot goes to the one waiting, not to a newcomer', async () => {
    const slots = createSlots(1)
    const first = await slots.take()
    const got: string[] = []
    const waiter = slots.take().then((release) => {
      got.push('waiter')
      release()
    })
    first()
    const newcomer = slots.take().then((release) => {
      got.push('newcomer')
      release()
    })
    await Promise.all([waiter, newcomer])
    expect(got).toEqual(['waiter', 'newcomer'])
  })
})
