// Поиск чужого имени в словаре — общий для тестов `no-hermes*.test.*`.

/** Аргументы для строк-функций: значения не важны, важен результат. */
const DUMMY = ['X', 2, 'Y', 3, 'Z', 4, 'W', 5]

function stringsOf(value: unknown, path: string, out: [string, string][]): void {
  if (typeof value === 'string') {
    out.push([path, value])
    return
  }

  if (typeof value === 'function') {
    for (let arity = 0; arity <= 4; arity += 1) {
      try {
        const rendered = (value as (...args: unknown[]) => unknown)(...DUMMY.slice(0, arity))
        if (typeof rendered === 'string') {
          out.push([`${path}()`, rendered])
          return
        }
      } catch {
        // не та арность — пробуем следующую
      }
    }
    return
  }

  if (Array.isArray(value)) {
    value.forEach((item, index) => stringsOf(item, `${path}[${index}]`, out))
    return
  }

  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      stringsOf(child, path ? `${path}.${key}` : key, out)
    }
  }
}

export function mentions(source: unknown): string[] {
  const out: [string, string][] = []
  stringsOf(source, '', out)
  return out.filter(([, text]) => /hermes/i.test(text)).map(([path, text]) => `${path}: ${text}`)
}
