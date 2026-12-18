// Waiting for a server that is not reachable yet (stage 6 review, UR67): the laptop starts before
// its Wi-Fi, or wakes far from it. The client reconnects by itself only after a connection that
// was ready once, so the first one is repeated here.

/** The pauses, in seconds; the last one repeats. */
const PAUSES = [3, 5, 10, 20, 40, 60] as const

/** Repeats *attempt* until it is done with. `current` — false once the person chose another
 *  connection or the program quits. */
export async function keepTrying(
  attempt: () => Promise<'again' | 'done'>,
  current: () => boolean,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
): Promise<void> {
  for (let turn = 0; current(); turn += 1) {
    if ((await attempt()) === 'done') return
    await wait(PAUSES[Math.min(turn, PAUSES.length - 1)] * 1000)
  }
}

/** A refusal of the server is not repeated: a wrong key tried again and again gets the address
 *  banned there, and nothing changes until the person acts. */
export const worthRepeating = (sshError: string | undefined): boolean =>
  sshError === 'timeout' || sshError === 'unreachable'
