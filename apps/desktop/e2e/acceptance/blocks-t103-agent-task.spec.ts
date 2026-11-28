// Task T103 on the mock gateway (UR58): a task given to «AECPilot» on the board starts a
// new chat of the project with the task's text; the agent's answer comes back as a
// comment and the task moves to «На проверку». The mock answers every prompt «PONG».

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { hideFirstRunSurfaces, mainWindow, openProject, standFixture } from '../lib/app'
import { record } from '../lib/evidence'

const stand = standFixture({ mode: 'mock', label: 'blocks-t103' })

test('T103 назначение «AECPilot» создаёт сеанс проекта; итог — комментарием, статус «На проверку»', async () => {
  const page = await mainWindow(stand.get())
  await hideFirstRunSurfaces(page)
  await openProject(stand.get(), page)
  const id = await page.evaluate(async () => {
    const reply = await window.aecpilot.tasksCreate({
      title: 'Проверить анкеровку узла У-5',
      description: 'Лист КЖ-3, узел У-5.'
    })
    if (!reply.ok) throw new Error(reply.error)
    return reply.value.id
  })
  const submitsBefore = stand.get().mockOutput().split('MOCK_RPC prompt.submit').length

  await page.evaluate(() => {
    window.location.hash = '#/aec-tasks'
  })
  const opened = stand.get().app.waitForEvent('window')
  await page.getByTestId('open-board').click()
  const board = await opened
  await expect(board.getByTestId('board')).toBeVisible({ timeout: 30000 })
  await board.getByTestId('card').first().click()
  // The checkbox follows the file: it turns on once the main process has written it.
  await board.getByRole('checkbox', { name: 'AECPilot' }).click()

  // One new prompt reached the core, with the task in it.
  await expect
    .poll(() => stand.get().mockOutput().split('MOCK_RPC prompt.submit').length, {
      timeout: 15000
    })
    .toBe(submitsBefore + 1)
  // The mock logs the first 40 characters of a prompt: the start of the task's prompt.
  expect(stand.get().mockOutput()).toMatch(
    /prompt\.submit session_id='[^']+' text='(Тебе назначена задача проекта «Пр|You are assigned the project task «Пр)/
  )

  await expect(board.getByTestId('card-comments')).toContainText('PONG', { timeout: 20000 })
  await expect(board.getByTestId('card-comments')).toContainText('AECPilot')
  await expect(board.getByTestId('card-status')).toHaveValue('review')
  const dir = join(stand.get().projectDir, 'tasks')
  const file = readdirSync(dir).find((name) => name.startsWith(`${id}-`))!
  const text = readFileSync(join(dir, file), 'utf8')
  expect(text).toContain('status: "review"')
  expect(text).toContain('PONG')
  await record(test.info(), board)
})
