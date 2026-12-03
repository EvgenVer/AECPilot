// Full review 2026-12-02 (H6). The Markdown editor is built without a frontmatter plugin,
// so a YAML header given to it came back as a horizontal rule and a level-2 heading with
// escaped brackets — one typed character rewrote a wiki page's type, tags and sources.
// The header is cut off before the editor sees the text and put back verbatim on save.

// A header opens on the very first line with `---` and closes with a line of `---` or `...`
// (the YAML document end the agent's skill and Obsidian both accept). The blank lines after
// it stay with it, so the body the editor returns does not lose them. An empty header
// (`---` right after `---`) is one too (review of the H6 fix).
const FRONTMATTER =
  /^(?:\uFEFF)?---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)(?:[ \t]*\r?\n)*/

export function splitFrontmatter(text: string): { header: string; body: string } {
  const match = FRONTMATTER.exec(text)
  if (!match) return { header: '', body: text }
  return { header: match[0], body: text.slice(match[0].length) }
}
