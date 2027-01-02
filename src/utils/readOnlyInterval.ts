export interface ReadOnlyIntervalState {
  isStart: boolean
  readOnlyMode: boolean
  readonly readOnlyInterval: number
  readOnlyIntervalId: NodeJS.Timeout | null
}

export function startReadOnlyInterval(
  state: ReadOnlyIntervalState,
  onTick: () => void,
  schedule: (callback: () => void, delay: number) => NodeJS.Timeout = setInterval,
): void {
  if (!state.isStart || !state.readOnlyMode || state.readOnlyIntervalId) {
    return
  }
  state.readOnlyIntervalId = schedule(() => {
    if (state.isStart && state.readOnlyMode) {
      onTick()
    }
  }, state.readOnlyInterval)
}
