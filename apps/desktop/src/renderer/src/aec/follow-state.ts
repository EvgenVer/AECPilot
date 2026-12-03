// A screen that shows a long run (ingest, graph) reads its state once and then follows
// its events. The two race: the first answer can come back after an event and would show
// «идёт» for a run that has already finished (full review 2026-12-02, L23). Here the first
// answer only counts while no event has arrived, and nothing is set after the screen closed.

/** Reads the state with `get`, follows `subscribe`, and hands every value to `set`; an
 *  event also goes to `onEvent`. Returns the cleanup for `useEffect`. */
export function followState<T>(
  get: () => Promise<T>,
  subscribe: (listener: (next: T) => void) => () => void,
  set: (value: T) => void,
  onEvent?: (next: T) => void
): () => void {
  let heard = false
  let closed = false
  void get().then((value) => {
    if (!heard && !closed) set(value)
  })
  const unsubscribe = subscribe((next) => {
    heard = true
    set(next)
    onEvent?.(next)
  })
  return () => {
    closed = true
    unsubscribe()
  }
}
