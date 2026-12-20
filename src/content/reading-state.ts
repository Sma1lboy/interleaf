// Both bundles run in the extension's isolated world. Share one busy bit, not DOM events or text.
type Signal = { busy: boolean; changed?: (busy: boolean) => void }
const world = globalThis as typeof globalThis & { roveReading?: Signal }

export function readingBusy(busy: boolean) {
  if (window.top !== window) return
  const state: Signal = (world.roveReading ??= { busy: false })
  if (state.busy === busy) return
  state.busy = busy
  state.changed?.(busy)
}
export function observeReading(changed: (busy: boolean) => void) {
  const state: Signal = (world.roveReading ??= { busy: false })
  state.changed = changed
  changed(state.busy)
}
