// Задача 3.27. Проверяется то, что человек может сломать или чем может
// воспользоваться чужой текст: адрес картинки, который написала модель, и имя
// файла, которое подставляет окно.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { mainT } from './i18n'

import {
  classifySaveSource,
  extensionForMediaType,
  fetchSaveImage,
  isSaveImageUrl,
  nameForSavedImage,
  planSaveDialog,
  readDataUrl,
  SAVE_IMAGE_HOSTS,
  safeFileName,
  saveRemoteRefused
} from './save-out-pure'

const PNG = 'data:image/png;base64,iVBORw0KGgo='

describe('откуда берётся картинка', () => {
  it('data: — это байты, их сохраняем', () => {
    expect(classifySaveSource(PNG)).toEqual({
      kind: 'bytes',
      base64: 'iVBORw0KGgo=',
      suggestedName: 'image.png'
    })
  })

  it('адрес в интернете — отказ со ссылкой на браузер, а не тихая загрузка', () => {
    expect(classifySaveSource('https://example.com/cat.png')).toEqual({
      kind: 'refused',
      error: saveRemoteRefused()
    })
    expect(classifySaveSource('HTTP://example.com/cat.png').kind).toBe('refused')
  })

  it('картинка с хоста, который окно показывает (GitHub, T113), — скачивается для сохранения', () => {
    expect(classifySaveSource('https://raw.githubusercontent.com/o/r/main/logo%20big.png')).toEqual(
      {
        kind: 'remote',
        url: 'https://raw.githubusercontent.com/o/r/main/logo%20big.png',
        suggestedName: 'logo big.png'
      }
    )
    expect(classifySaveSource('https://avatars.githubusercontent.com/u/1?v=4').kind).toBe('remote')
    expect(classifySaveSource('https://github.com/o/r/raw/main/a.svg').kind).toBe('remote')
    for (const other of [
      'http://raw.githubusercontent.com/o/r/a.png',
      'https://githubusercontent.com.evil.io/a.png',
      'https://evilgithubusercontent.com/a.png',
      'https://user:pw@raw.githubusercontent.com/a.png',
      'https://raw.githubusercontent.com:8443/a.png'
    ]) {
      expect(classifySaveSource(other), other).toEqual({
        kind: 'refused',
        error: saveRemoteRefused()
      })
    }
  })

  it('хосты сохранения — ровно хосты картинок из CSP окна', () => {
    const html = readFileSync(join(__dirname, '..', 'renderer', 'index.html'), 'utf-8')
    const imgSrc = /img-src ([^;"]+)/.exec(html)?.[1] ?? ''
    const cspHosts = imgSrc
      .split(/\s+/)
      .filter((source) => source.startsWith('https://'))
      .map((source) => source.slice('https://'.length))
      .sort()
    expect(cspHosts.length).toBeGreaterThan(0)
    expect([...SAVE_IMAGE_HOSTS].sort()).toEqual(cspHosts)
  })

  it('чужая схема отказывается по имени — отказ должен читаться', () => {
    const refusal = classifySaveSource('javascript:alert(1)')
    expect(refusal.kind).toBe('refused')
    expect(refusal.kind === 'refused' && refusal.error).toContain('javascript:')
  })

  it('локальный путь уходит на проверку принадлежности проекту', () => {
    expect(classifySaveSource('reports/plan.png')).toEqual({
      kind: 'path',
      value: 'reports/plan.png',
      suggestedName: 'plan.png'
    })
  })

  it('file:// — тоже путь, и имя берётся расшифрованным', () => {
    expect(classifySaveSource('file:///C:/work/%D0%BF%D0%BB%D0%B0%D0%BD.png')).toEqual({
      kind: 'path',
      value: 'file:///C:/work/%D0%BF%D0%BB%D0%B0%D0%BD.png',
      suggestedName: 'план.png'
    })
  })

  it('пустое и не-строка — отказ, а не падение', () => {
    expect(classifySaveSource(undefined).kind).toBe('refused')
    expect(classifySaveSource('   ').kind).toBe('refused')
  })

  it('управляющие символы в адресе — отказ (то же правило, что у артефактов)', () => {
    expect(classifySaveSource('reports/pl\u0000an.png').kind).toBe('refused')
  })

  it('испорченный data: не становится файлом с мусором', () => {
    expect(classifySaveSource('data:image/png,not-base64').kind).toBe('refused')
    expect(classifySaveSource('data:image/png;base64,!!!').kind).toBe('refused')
  })
})

describe('readDataUrl', () => {
  it('тип без параметров читается', () => {
    expect(readDataUrl('data:image/gif;base64,R0lGOD')).toEqual({
      mediaType: 'image/gif',
      base64: 'R0lGOD'
    })
  })

  it('base64 может быть не последним параметром', () => {
    expect(readDataUrl('data:image/png;charset=utf-8;base64,AAA')?.mediaType).toBe('image/png')
  })

  it('без типа — октеты, а не догадка', () => {
    expect(readDataUrl('data:;base64,AAA')?.mediaType).toBe('application/octet-stream')
  })
})

describe('расширение по типу содержимого', () => {
  it('известные типы', () => {
    expect(extensionForMediaType('image/jpeg')).toBe('jpg')
    expect(extensionForMediaType('IMAGE/SVG+XML')).toBe('svg')
    expect(extensionForMediaType('image/vnd.microsoft.icon')).toBe('ico')
  })

  it('незнакомый тип берёт свой подтип, а не притворяется png', () => {
    expect(extensionForMediaType('image/heic')).toBe('heic')
    expect(extensionForMediaType('image/x-tga')).toBe('tga')
  })

  it('мусор становится .bin', () => {
    expect(extensionForMediaType('нечто')).toBe('bin')
  })
})

describe('имя файла для диалога', () => {
  it('от пути остаётся только имя — папку выбирает человек', () => {
    expect(safeFileName('C:\\Windows\\System32\\drivers\\etc\\hosts', 'x')).toBe('hosts')
    expect(safeFileName('../../../secret.txt', 'x')).toBe('secret.txt')
  })

  it('знаки, которые Windows не принимает, убираются', () => {
    expect(safeFileName('от"чёт<>|?*.png', 'x')).toBe('отчёт.png')
  })

  it('точка и пробел в конце убираются — иначе файл окажется не там, где назван', () => {
    expect(safeFileName('report.png. ', 'x')).toBe('report.png')
  })

  it('управляющие символы убираются', () => {
    expect(safeFileName('re\u0007port.png', 'x')).toBe('report.png')
  })

  it('пустое и не-строка дают запасное имя', () => {
    expect(safeFileName('', 'untitled')).toBe('untitled')
    expect(safeFileName('///', 'untitled')).toBe('untitled')
    expect(safeFileName(42, 'untitled')).toBe('untitled')
  })

  it('очень длинное имя обрезается', () => {
    expect(safeFileName(`${'a'.repeat(400)}.png`, 'x')).toHaveLength(120)
  })
})

describe('план диалога сохранения', () => {
  it('подсказка имени не может принести с собой папку', () => {
    expect(planSaveDialog({ defaultPath: 'C:\\Windows\\System32\\evil.exe' }, 'untitled')).toEqual({
      defaultPath: 'evil.exe'
    })
  })

  it('заголовок и фильтры проходят, пустые — нет', () => {
    expect(
      planSaveDialog(
        { title: 'Экспорт профиля', filters: [{ name: 'profile', extensions: ['tar.gz'] }] },
        'untitled'
      )
    ).toEqual({
      defaultPath: 'untitled',
      title: 'Экспорт профиля',
      filters: [{ name: 'profile', extensions: ['tar.gz'] }]
    })
  })

  it('запрос без полей всё равно даёт имя', () => {
    expect(planSaveDialog(undefined, 'untitled')).toEqual({ defaultPath: 'untitled' })
  })
})

describe('переходы при скачивании картинки (T113)', () => {
  it('каждый адрес цепочки — с тех же хостов, только https', () => {
    expect(isSaveImageUrl('https://objects.githubusercontent.com/x')).toBe(true)
    expect(isSaveImageUrl('https://example.com/x')).toBe(false)
    expect(isSaveImageUrl('http://github.com/x')).toBe(false)
    expect(isSaveImageUrl('not a url')).toBe(false)
  })
})

describe('скачивание картинки для сохранения (T113)', () => {
  const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
  const image = (status = 200, type = 'image/png', body: BodyInit = PNG_BYTES): Response =>
    new Response(body, { status, headers: { 'content-type': type } })
  const via = (...answers: Response[]): { fetchImpl: typeof fetch; asked: string[] } => {
    const asked: string[] = []
    const fetchImpl = (async (url: string) => {
      asked.push(url)
      return answers.shift() ?? new Response('', { status: 500 })
    }) as typeof fetch
    return { fetchImpl, asked }
  }

  it('картинка — байты и её расширение', async () => {
    const { fetchImpl } = via(image())
    expect(await fetchSaveImage('https://raw.githubusercontent.com/a.png', fetchImpl)).toEqual({
      ok: true,
      bytes: Buffer.from(PNG_BYTES),
      extension: 'png'
    })
  })

  it('переход на тот же GitHub — идёт; на чужой хост — отказ, туда не ходит', async () => {
    const hop = new Response('', {
      status: 302,
      headers: { location: 'https://objects.githubusercontent.com/x' }
    })
    const ok = via(hop, image())
    expect((await fetchSaveImage('https://github.com/o/r/raw/a.png', ok.fetchImpl)).ok).toBe(true)
    expect(ok.asked).toEqual([
      'https://github.com/o/r/raw/a.png',
      'https://objects.githubusercontent.com/x'
    ])

    const away = via(
      new Response('', { status: 302, headers: { location: 'https://evil.example/x.png' } })
    )
    expect(await fetchSaveImage('https://github.com/a.png', away.fetchImpl)).toEqual({
      ok: false,
      error: saveRemoteRefused()
    })
    expect(away.asked).toHaveLength(1)
  })

  it('не картинка, ошибка сервера, слишком большая — отказ словами', async () => {
    const page = await fetchSaveImage(
      'https://github.com/a.png',
      via(image(200, 'text/html', '<html>')).fetchImpl
    )
    expect(page.ok).toBe(false)
    const missing = await fetchSaveImage('https://github.com/a.png', via(image(404)).fetchImpl)
    expect(missing.ok === false && missing.error).toContain('404')
    const big = await fetchSaveImage(
      'https://github.com/a.png',
      via(image(200, 'image/png', new Uint8Array(11))).fetchImpl,
      10
    )
    expect(big.ok).toBe(false)
  })
})

describe('скачивание картинки: ревью T111–T113', () => {
  it('тело без длины больше предела обрывается на чтении, а не после', async () => {
    let pulled = 0
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1
        controller.enqueue(new Uint8Array(4))
      }
    })
    const fetchImpl = (async () =>
      new Response(endless, { headers: { 'content-type': 'image/svg+xml' } })) as typeof fetch
    const result = await fetchSaveImage('https://github.com/a.svg', fetchImpl, 10)
    expect(result.ok === false && result.error).toBe(mainT('saveOut.imageTooLarge'))
    expect(pulled).toBeLessThan(10)
  })

  it('кривой адрес перехода и переход без адреса — отказ словами', async () => {
    const answer = (headers: Record<string, string>): typeof fetch =>
      (async () => new Response('', { status: 302, headers })) as typeof fetch
    const broken = await fetchSaveImage(
      'https://github.com/a.png',
      answer({ location: 'http://[' })
    )
    expect(broken.ok === false && broken.error).toContain(mainT('saveOut.downloadFailed', ''))
    const empty = await fetchSaveImage('https://github.com/a.png', answer({}))
    expect(empty.ok === false && empty.error).not.toContain('redirects')
  })
})

describe('имя сохраняемой картинки — по её настоящему типу (T113)', () => {
  it('чужое или пустое расширение заменяется, своё остаётся', () => {
    expect(nameForSavedImage('logo.png', 'png')).toBe('logo.png')
    expect(nameForSavedImage('photo.jpeg', 'jpg')).toBe('photo.jpeg')
    expect(nameForSavedImage('page.html', 'svg')).toBe('page.svg')
    expect(nameForSavedImage('github', 'png')).toBe('github.png')
    expect(nameForSavedImage('a.v2', 'png')).toBe('a.png')
  })
})
