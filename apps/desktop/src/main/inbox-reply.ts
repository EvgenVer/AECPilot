// Answering a routine of the server from the laptop (stage 6 review, UR69).
//
// The core lets a person go on from a finished routine only in a window, and it knows a window by
// its word on the connection (`client.capabilities {desktop_local}`, `gateway/session_inbox.py`).
// Over SSH we do not give that word for good: it means «this core is my own computer». The server
// has no window at all, so without it nobody could answer its routines. It is therefore given for
// the length of sending one message and taken back; nothing else is sent in between by us, and
// the core keeps of it only that the routine's chat is a window's chat.

export interface RpcSocket {
  request(method: string, params?: unknown): Promise<unknown>
}

export async function submitAsWindow<T>(socket: RpcSocket, submit: () => Promise<T>): Promise<T> {
  // A core that does not know the word refuses only this call; the message still goes.
  const say = (on: boolean): Promise<unknown> =>
    socket.request('client.capabilities', { desktop_local: on }).catch(() => undefined)
  await say(true)
  try {
    return await submit()
  } finally {
    await say(false)
  }
}
