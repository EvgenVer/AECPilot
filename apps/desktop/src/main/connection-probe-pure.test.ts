import { describe, expect, it } from 'vitest'

import { probeRemoteServer } from './connection-probe-pure'

const TEXT = { badAddress: 'плохой адрес', unreachable: (why: string) => `нет связи: ${why}` }

function answering(status: number, body: unknown): typeof fetch {
  return (async () => new Response(JSON.stringify(body), { status })) as typeof fetch
}

describe('проба адреса сервера до входа (T111, их probeConnectionConfig)', () => {
  it('сервер ответил без токена отказом — он есть, вход по токену', async () => {
    const probe = await probeRemoteServer('https://srv.example:9119/', answering(401, {}), TEXT)
    expect(probe).toEqual({
      authMode: 'token',
      baseUrl: 'https://srv.example:9119',
      providers: [],
      reachable: true,
      version: null
    })
  })

  it('сервер ответил статусом — берётся его версия', async () => {
    const probe = await probeRemoteServer(
      'http://10.0.0.5:9119',
      answering(200, { version: '0.23.3' }),
      TEXT
    )
    expect(probe).toMatchObject({ reachable: true, authMode: 'token', version: '0.23.3' })
  })

  it('спрашивает только статус и без токена', async () => {
    const seen: { url: string; headers: unknown }[] = []
    const spy = (async (url: string, init?: RequestInit) => {
      seen.push({ url, headers: init?.headers })
      return new Response('{}', { status: 401 })
    }) as typeof fetch
    await probeRemoteServer('http://10.0.0.5:9119', spy, TEXT)
    expect(seen).toEqual([{ url: 'http://10.0.0.5:9119/api/status', headers: undefined }])
  })

  it('недоступный сервер — честное «нет связи», способ входа неизвестен', async () => {
    const down = (async () => {
      throw new TypeError('fetch failed')
    }) as typeof fetch
    const probe = await probeRemoteServer('http://127.0.0.1:9', down, TEXT)
    expect(probe).toEqual({
      authMode: 'unknown',
      baseUrl: 'http://127.0.0.1:9',
      error: 'нет связи: fetch failed',
      providers: [],
      reachable: false,
      version: null
    })
  })

  it('ответил, но не как наш сервер (страница 404, HTML) — вход неизвестен', async () => {
    const html = (async () =>
      new Response('<html>', {
        status: 200,
        headers: { 'content-type': 'text/html' }
      })) as typeof fetch
    expect(await probeRemoteServer('https://example.com', html, TEXT)).toMatchObject({
      reachable: true,
      authMode: 'unknown'
    })
    expect(await probeRemoteServer('https://example.com', answering(404, {}), TEXT)).toMatchObject({
      reachable: true,
      authMode: 'unknown'
    })
  })

  it('запрос и фрагмент адреса не меняют путь пробы', async () => {
    const seen: string[] = []
    const spy = (async (url: string) => {
      seen.push(url)
      return new Response('{}', { status: 401 })
    }) as typeof fetch
    await probeRemoteServer('http://host:9119/x?a=#frag', spy, TEXT)
    await probeRemoteServer('http://host:9119/#', spy, TEXT)
    expect(seen).toEqual(['http://host:9119/x/api/status', 'http://host:9119/api/status'])
  })

  it('не http(s) — в сеть не ходит', async () => {
    const never = (async () => {
      throw new Error('must not be called')
    }) as typeof fetch
    for (const url of ['file:///C:/x', 'ftp://srv', 'srv.example', '']) {
      expect(await probeRemoteServer(url, never, TEXT)).toMatchObject({
        reachable: false,
        authMode: 'unknown',
        error: 'плохой адрес'
      })
    }
  })
})
