// Task T111 (debt from T109): bridge members the donor checks for presence. Their code reads
// «is this member there?» and, with our old stand-in, heard «yes» and then got a refusal:
// «Копировать путь» always failed, and the remote-server form's check said «…is not bridged
// in AECPilot». Now two members are real (through the main process) and the rest are
// declared absent, so the donor takes the branch it wrote for a host without them.

import { expect, test } from '@playwright/test'

import { hideFirstRunSurfaces, mainWindow, openProject, standFixture } from '../lib/app'

const stand = standFixture({ mode: 'mock', label: 'blocks-t111-bridge' })

type Bridge = Record<string, ((...args: unknown[]) => Promise<unknown>) | undefined>

test('T111.1 текст из окна ложится в буфер обмена ОС через главный процесс', async () => {
  const page = await mainWindow(stand.get())
  await openProject(stand.get(), page)
  await hideFirstRunSurfaces(page)
  const text = `T111 ${Date.now()}`
  // The person's own clipboard is put back afterwards.
  const before = await stand.get().app.evaluate(({ clipboard }) => clipboard.readText())
  // A process started by an agent has no access to the Windows clipboard at all.
  const reachable = await stand.get().app.evaluate(async ({ clipboard }) => {
    try {
      await clipboard.writeText('aecpilot-clipboard-check')
      return (await clipboard.readText()) === 'aecpilot-clipboard-check'
    } catch {
      return false
    }
  })
  test.skip(!reachable, 'the OS clipboard is closed to this process')
  try {
    const written = await page.evaluate(
      (value) =>
        (window as unknown as { hermesDesktop: Bridge }).hermesDesktop.writeClipboard!(value),
      text
    )
    expect(written).toBe(true)
    expect(await stand.get().app.evaluate(({ clipboard }) => clipboard.readText())).toBe(text)
  } finally {
    await stand.get().app.evaluate(({ clipboard }, saved) => clipboard.writeText(saved), before)
  }
})

test('T111.2 проба адреса сервера: вход по токену, недоступный и чужой адрес — по-русски', async () => {
  const page = await mainWindow(stand.get())
  const probe = (url: string): Promise<unknown> =>
    page.evaluate(
      (target) =>
        (window as unknown as { hermesDesktop: Bridge }).hermesDesktop.probeConnectionConfig!(
          target
        ),
      url
    )

  expect(await probe(`http://127.0.0.1:${stand.get().restPort}`)).toMatchObject({
    reachable: true,
    authMode: 'token'
  })
  expect(await probe('http://127.0.0.1:9')).toMatchObject({
    reachable: false,
    authMode: 'unknown',
    error: expect.stringMatching(/^Сервер по этому адресу не отвечает/)
  })
  expect(await probe('ftp://srv')).toMatchObject({
    reachable: false,
    error: 'Адрес не похож на адрес сервера'
  })
})

test('T111.3 члены с веткой донора «без моста» объявлены отсутствующими', async () => {
  const page = await mainWindow(stand.get())
  const kinds = await page.evaluate(() =>
    ['renamePath', 'trashPath', 'fetchLinkTitle', 'readPluginSource'].map(
      (name) => typeof (window as unknown as { hermesDesktop: Bridge }).hermesDesktop[name]
    )
  )
  expect(kinds).toEqual(['undefined', 'undefined', 'undefined', 'undefined'])
})
