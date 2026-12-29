// Which names of files the window recognises in an answer (tasks T138 and T139): one list for
// the links of an answer, «Библиотека» and the viewers, so that they do not drift apart.

export const IMAGE_FILE = /\.(?:png|jpe?g|gif|webp|svg|bmp)$/i

export const NAMED_FILE =
  /\.(?:png|jpe?g|gif|webp|svg|bmp|md|markdown|pdf|docx?|xlsx?|xlsm|csv|txt|rtf|pptx?|html?|json|xml|ya?ml|zip|7z|rar|dwg|dxf|ifc|rvt|rfa|lir|spf|s2l|py|log|mp3|mp4|wav|webm)$/i

/** The file an address names: without a markdown title (`a.pdf "План"`) and, when the name
 *  itself does not hold them, without `#page=3` or `?…`. Null when it names no file. */
export function namedFile(address: string): string | null {
  const path = address
    .trim()
    .replace(/\s+(?:"[^"]*"|'[^']*')$/, '')
    .replace(/>$/, '')
  // «Схема сохранена: `.lir` и `.dxf`» names kinds of files, not files.
  if (/^\.[^.\\/]*$/.test(path)) return null
  if (NAMED_FILE.test(path)) return path
  const bare = path.replace(/[?#].*$/, '')
  return NAMED_FILE.test(bare) ? bare : null
}
