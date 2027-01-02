import { startReadOnlyInterval } from '../../utils/readOnlyInterval'
import assert from 'assert'

const state = {
  isStart: false,
  readOnlyMode: true,
  readOnlyInterval: 100,
  readOnlyIntervalId: null as NodeJS.Timeout | null,
}
let tick: (() => void) | undefined
let advances = 0
const timer = {} as NodeJS.Timeout
const schedule = (callback: () => void, delay: number) => {
  assert.strictEqual(delay, 100)
  tick = callback
  return timer
}
const advance = () => advances++

startReadOnlyInterval(state, advance, schedule)
assert.strictEqual(tick, undefined)
assert.strictEqual(state.readOnlyIntervalId, null)
state.isStart = true
startReadOnlyInterval(state, advance, schedule)
assert.strictEqual(state.readOnlyIntervalId, timer)
const firstTick = tick as unknown as () => void
firstTick()
assert.strictEqual(advances, 1)
startReadOnlyInterval(state, advance, () => { throw new Error('duplicate timer') })
state.isStart = false
firstTick()
state.isStart = true
state.readOnlyMode = false
firstTick()
assert.strictEqual(advances, 1)
console.log('PASS read-only interval runs only during active practice')
