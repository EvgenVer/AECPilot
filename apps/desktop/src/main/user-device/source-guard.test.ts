import { describe, expect, it } from 'vitest'

import { namedSource } from './source-guard'

const HOME = 'C:\\Users\\Инженер'
const NORMS = 'D:\\Нормы'
const DOCS = 'D:\\My Docs\\ГОСТ (новые)'
const SHARE = '\\\\nas\\norms'
const IN_HOME = 'C:\\Users\\Инженер\\Исходники'
const BANG = 'D:\\!Архив\\(старое) лето'
const QUOTED = "D:\\O'Neil"
const DEEP = 'D:\\Проекты\\Объект 1\\Исходные'
const ENV = { OneDrive: 'C:\\Users\\Инженер\\Исходники', Path: 'C:\\a;D:\\b' }
const named = (text: string, ...more: string[]) =>
  namedSource([text, ...more], [NORMS, DOCS, SHARE, IN_HOME, BANG, QUOTED, DEEP], HOME, ENV)

describe('a command that names a source folder is recognised in every spelling', () => {
  it.each([
    ['cp a.pdf "D:\\Нормы\\a.pdf"', NORMS],
    ['cp a.pdf D:/Нормы/a.pdf', NORMS],
    ['rm -rf /d/Нормы', NORMS],
    ["rm -rf '/d/Нормы'", NORMS],
    ['rm -rf /d/НОРМЫ/*', NORMS],
    ['cd -- /d/Нормы || exit 126\nrm x', NORMS],
    ['rm /cygdrive/d/Нормы/a', NORMS],
    ['echo x >/d/Нормы/a.txt', NORMS],
    ['tool --out=/d/Нормы', NORMS],
    ['powershell -Command "Remove-Item \'D:\\\\Нормы\\\\a\'"', NORMS],
    ['rm /d/Временное/../Нормы/a', NORMS],
    ['rm /d/./Нормы/a', NORMS],
    ['touch "/d/My Docs/ГОСТ (новые)/a"', DOCS],
    ['touch /d/My\\ Docs/ГОСТ\\ \\(новые\\)/a', DOCS],
    ['del \\\\nas\\norms\\a', SHARE],
    ['rm //nas/norms/a', SHARE],
    ['tar -C /tmp:/d/Нормы', NORMS],
    ['rm ~/Исходники/a', IN_HOME],
    ['rm "$HOME/Исходники/a"', IN_HOME],
    ['rm ${HOME}/Исходники/a', IN_HOME],
    ['cmd /c del %USERPROFILE%\\Исходники\\a', IN_HOME],
    ['cmd /c del %HOMEDRIVE%%HOMEPATH%\\Исходники\\a', IN_HOME],
    ['rm "$OneDrive/a"', IN_HOME],
    // Glued to what stands before it (review of T132).
    ["python -c \"open(r'D:\\Нормы\\a','w')\"", NORMS],
    ['7z x a.zip -oD:\\Нормы', NORMS],
    ['7z x a.zip -o/d/Нормы', NORMS],
    ['tar xf a.tar -C/d/Нормы', NORMS],
    // A name that starts with a character the shell escapes.
    ['rm "D:\\!Архив\\(старое) лето\\a"', BANG],
    ['rm /d/\\!Архив/\\(старое\\)\\ лето/a', BANG],
    ['Write D:\\!Архив\\(старое) лето\\a.txt', BANG],
    ['rm "D:\\O\'Neil\\a"', QUOTED],
    ["rm /d/O\\'Neil/a", QUOTED],
    ['rm "D:/Мои док/../Нормы/a"', NORMS],
    ['rm /d/a/b/../../Нормы/a', NORMS]
  ])('%s', (command, source) => {
    expect(named(command)).toBe(source)
  })

  it('reads every text it is given', () => {
    expect(named('ls', 'cat /d/Нормы/a')).toBe(NORMS)
  })
})

describe('a command that reaches a source from the folder above it', () => {
  it.each([
    ['cd /d && rm -rf Нормы', NORMS],
    ['cd /d; echo x > Нормы/a.txt', NORMS],
    ['cd /d && touch ./Нормы/a', NORMS],
    ['cd /d/Временное && rm ../Нормы/a', NORMS],
    ['rm -rf /d/Норм*', NORMS],
    ['rm -rf /d/*', NORMS],
    ['cd /d && rm -rf Норм?', NORMS],
    ['rm -rf "/d/Проекты/Объект 1"', DEEP],
    ['rm -rf /d/Проекты/', DEEP],
    ['mv "D:\\Проекты" E:\\Старое', DEEP],
    ['cd "/d/Проекты/Объект 1" && rm Исходные/a', DEEP],
    ['cd /d/Проекты && rm -rf "Объект 1"', DEEP],
    // Commands start in the home folder.
    ['rm -rf Исходники', IN_HOME],
    ['echo x > Исходники/a', IN_HOME]
  ])('%s', (command, source) => {
    expect(named(command)).toBe(source)
  })

  it('the folder a command starts in is read together with it', () => {
    expect(named('rm -rf Нормы', '/d')).toBe(NORMS)
    expect(named('rm a.pdf', '/d/Нормы')).toBe(NORMS)
  })
})

describe('other commands go through', () => {
  it.each([
    'ls -la',
    'rm -rf /d/Нормы2',
    'rm -rf /d/Нормы-старые',
    'rm -rf /e/Нормы',
    'echo Нормы',
    'cd -- /c/Users/Инженер && ls',
    'rm "/d/Старые Нормы/a"',
    'cd /d/Проекты && rm -rf Другое',
    'rm /d/Проекты/Другое/a',
    'cd "/d/Проекты/Объект 1" && python build.py > out.txt',
    'cd /d/Проекты && ls',
    'mkdir -p /d/Проекты/Другое && cp a.pdf /d/Проекты/Другое/',
    'Run a command: rm a.pdf',
    'pip install -r requirements.txt && pytest -q',
    "sed -n 's/Исход/x/p' a.txt"
  ])('%s', (command) => {
    expect(named(command)).toBeNull()
  })

  it('no sources: nothing is held', () => {
    expect(namedSource(['rm -rf /d/Нормы'], [], HOME)).toBeNull()
  })

  it('a whole drive as a source', () => {
    expect(namedSource(['rm /e/a'], ['E:\\'], HOME)).toBe('E:\\')
    expect(namedSource(['rm /d/a'], ['E:\\'], HOME)).toBeNull()
  })
})
