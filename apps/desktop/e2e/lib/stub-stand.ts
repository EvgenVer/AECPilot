// The free stand of the REAL core: everything is real but the model, which does what the test
// says (`stub-model.ts`). The profile is a temporary copy without any provider key.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { Page } from '@playwright/test'

import { hideFirstRunSurfaces, launchStand, mainWindow, openProject, type Stand } from './app'
import { prepareProfile, removeProfile, stopProfileGateway } from './core'
import { startStubModel, type StubModel } from './stub-model'

export interface StubStand {
  close(): Promise<void>
  model: StubModel
  page: Page
  stand: Stand
}

/** `config` may add to the profile's `config.yaml`; `files` puts files into the project first. */
export async function launchStubStand(
  label: string,
  prepare: { config?: (yaml: string) => string; files?: (projectDir: string) => void } = {}
): Promise<StubStand> {
  const model = await startStubModel()
  const profile = prepareProfile({ withoutProviderKey: true })
  let stand: Stand | undefined
  const close = async (): Promise<void> => {
    await stand?.close()
    stopProfileGateway(profile)
    removeProfile(profile)
    await model.close()
  }
  try {
    const file = join(profile, 'config.yaml')
    const yaml = readFileSync(file, 'utf-8').replace(
      /^model:\r?\n(?:[ \t]+.*\r?\n)+/m,
      `${model.configYaml}\n`
    )
    writeFileSync(file, prepare.config?.(yaml) ?? yaml)
    stand = await launchStand({
      mode: 'live',
      label,
      withoutProviderKey: true,
      profileDir: profile
    })
    prepare.files?.(stand.projectDir)
    const page = await mainWindow(stand)
    await hideFirstRunSurfaces(page)
    await openProject(stand, page)
    // Without a key the memory says so in a notice that covers the chat: close it as a person would.
    await page.addLocatorHandler(
      page.getByText('У долговременной памяти нет провайдера').first(),
      async () => {
        await page.getByRole('button', { name: 'Закрыть уведомление' }).first().click()
      }
    )
    return { close, model, page, stand }
  } catch (error) {
    await close()
    throw error
  }
}
