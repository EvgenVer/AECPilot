// Task T113 (debt from T109): the window shows GitHub pictures (the CSP's img-src allows
// GitHub's image hosts since T109), and «Сохранить» on such a picture used to refuse with
// «open it in the browser». Now the main process downloads it — following GitHub's redirect
// only within the same hosts — and writes it where the person chose. NETWORK: github.com.
// Mock gateway, no core, no model calls: free.

import { expect, test } from '@playwright/test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { mainWindow, standFixture } from '../lib/app'

const stand = standFixture({ mode: 'mock', label: 'live-t113-save-github-image' })

type SaveBridge = { saveImageFromUrl: (url: string) => Promise<unknown> }

test('T113.1 картинка с GitHub сохраняется туда, куда указал человек', async () => {
  const page = await mainWindow(stand.get())
  const { app } = stand.get()
  const outside = mkdtempSync(join(tmpdir(), 'aecpilot-e2e-t113-'))
  try {
    const target = join(outside, 'avatar.png')
    await app.evaluate(({ dialog }, chosen) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath: chosen })) as never
    }, target)

    // github.com answers with a redirect to avatars.githubusercontent.com — one hop.
    const saved = await page.evaluate(
      (url) =>
        (window as unknown as { hermesDesktop: SaveBridge }).hermesDesktop.saveImageFromUrl(url),
      'https://github.com/github.png'
    )
    expect(saved).toBeTruthy()
    const bytes = readFileSync(target)
    expect(bytes.subarray(0, 4).toString('hex'), 'a PNG, not a page').toBe('89504e47')

    // Any other site stays a link for the browser.
    const refusal = await page.evaluate(() =>
      (window as unknown as { hermesDesktop: SaveBridge }).hermesDesktop
        .saveImageFromUrl('https://example.com/cat.png')
        .then(
          () => '',
          (error: Error) => error.message
        )
    )
    expect(refusal).toContain('браузере')
  } finally {
    rmSync(outside, { recursive: true, force: true })
  }
})
