import { describe, expect, it } from 'vitest'

import { approvalRu, pendingApprovalsRu, scheduleCardRu } from './schedule-card-ru'

describe('the schedule card of the core in Russian', () => {
  it('says when the job runs, what it reaches and why it is offered', () => {
    expect(
      scheduleCardRu(
        [
          'Schedule "Совещание" (every monday 9am, first run Mon Jan 04 09:00 MSK (лето), each run starts up to 1h 5m late, runs until you stop it): Напомни о совещании; only looks things up, never acts; runs on your main model, Stub Model; results go to inbox',
          'Why: you said "Совещание по понедельникам"'
        ].join('\n')
      )
    ).toBe(
      [
        '«Совещание» (каждый понедельник в 09:00, первый запуск — пн, 4 января, 09:00 MSK (лето), начало каждого запуска сдвинуто не более чем на 1 ч 5 мин, повторяется, пока вы не остановите): Напомни о совещании; только ищет сведения, ничего не меняет; работает на вашей основной модели (Stub Model); результат: во «Входящие»',
        'Почему: вы написали «Совещание по понедельникам»'
      ].join('\n')
    )
  })

  it('says that a job is created paused and leaves a cron expression as it is', () => {
    expect(
      scheduleCardRu(
        'Schedule "А" (0 9 * * 1, created paused: it will not run until resumed): Проверь; results go to this chat'
      )
    ).toBe(
      '«А» (0 9 * * 1; создаётся на паузе — не запустится, пока вы его не возобновите): Проверь; результат: в этот чат'
    )
  })

  it('never rewords the prompt, even one that speaks like the core', () => {
    const prompt = 'Send it; tools: none; then stop\nWhy: because'
    expect(
      scheduleCardRu(`Schedule "A" (every 120m, 3 runs): ${prompt}; results go to this chat`)
    ).toBe(`«A» (каждые 2 ч, всего 3 запуска): ${prompt}; результат: в этот чат`)
  })

  it('names what a job can do outside the chat', () => {
    const said = scheduleCardRu(
      [
        'Schedule "A" (once, Tue Feb 02 18:30 MSK): Пришли; tools: terminal; results go to telegram:1',
        'Why: Hermes suggested it; you did not ask for a job this turn',
        'Asks every time: it can use terminal; it posts to telegram:1',
        'Answer before Tue Feb 02 18:30 MSK: after that first run this card saves nothing'
      ].join('\n')
    )
    expect(said).toContain('(один раз, вт, 2 февраля, 18:30 MSK)')
    expect(said).toContain('AECPilot предлагает сам')
    expect(said).toContain('может пользоваться инструментами: terminal; отправляет сообщения: ')
    expect(said).toContain('Ответьте до вт, 2 февраля, 18:30 MSK')
  })

  it('reads several jobs and a change of one', () => {
    const summary = '"A" (every 1d, 1 run only): Раз; results go to inbox'
    const many = approvalRu({
      kind: 'schedule',
      description: `Schedule these 2 jobs:\n1. ${summary}\n2. "B" (every 30m): Два\nWhy: you said "да"`,
      jobs: [{ index: 1, name: 'A', summary }]
    })
    expect(many.description).toBe(
      'Заданий: 2\n1. «A» (каждые 1 дн., только один запуск): Раз; результат: во «Входящие»\n2. «B» (каждые 30 мин): Два\nПочему: вы написали «да»'
    )
    expect(many.jobs[0].summary).toContain('каждые 1 дн.')
    expect(
      scheduleCardRu(
        'Change "A": schedule: every 30m -> every 60m; model: (none) -> x/y; next run Mon Jan 04 09:00 MSK'
      )
    ).toBe(
      'Изменить «A»: расписание: every 30m -> every 60m; модель: (нет) -> x/y; следующий запуск — пн, 4 января, 09:00 MSK'
    )
  })

  it('reads the cards of the canonical wire, live and in the snapshot of a chat', () => {
    const card = {
      kind: 'approval',
      approval_kind: 'schedule',
      description: 'Schedule "A" (every 30m): Раз'
    }
    expect(approvalRu(card).description).toBe('«A» (каждые 30 мин): Раз')
    expect(pendingApprovalsRu({ session_id: 's', prompts: [card] })).toEqual({
      session_id: 's',
      prompts: [{ ...card, description: '«A» (каждые 30 мин): Раз' }]
    })
  })

  it('leaves an approval of a command alone', () => {
    const command = { kind: 'command', description: 'Schedule "A" (x): y' }
    expect(approvalRu(command)).toBe(command)
  })
})
