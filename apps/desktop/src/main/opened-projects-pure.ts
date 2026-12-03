// Review of the full-review fixes (M13): an editor tab whose unsaved edit outlives a project
// switch writes that edit into the project it was loaded from. The window names that project
// by its folder, so the main process accepts only a folder it opened itself in this run —
// never an arbitrary path the window sends.
import { resolve } from 'node:path'

export class OpenedProjects {
  private readonly byKey = new Map<string, string>()

  private static key(vaultPath: string): string {
    return resolve(vaultPath).toLowerCase()
  }

  remember(vaultPath: string): void {
    this.byKey.set(OpenedProjects.key(vaultPath), vaultPath)
  }

  /** The folder to write into: the current project when the tab names none, the named
   *  project when it was opened in this run, otherwise `undefined` (refused). */
  target(named: unknown, current: string): string | undefined {
    if (named === undefined) return current
    if (typeof named !== 'string' || named.length === 0) return undefined
    return this.byKey.get(OpenedProjects.key(named))
  }
}
