// Tasks M5 and T138: which files of this computer the window may be shown. A path comes from
// an answer of the model or from a page in the preview, so it is judged both as written and as
// it really is on the disk: a junction inside the project must not lead out of it.

import { isInside, isInServiceFolder } from './artifact-files-pure'

export interface OpenedFiles {
  /** The project and its connected sources, as written and as they really are. */
  roots: readonly string[]
  /** Our attachments folder, or a file the person picked in a dialog of main. */
  own: (path: string) => boolean
  realPath: (path: string) => string
}

/** The file belongs to something the person has opened to the program. */
export function isOpenedFile(path: string, files: OpenedFiles): boolean {
  return [path, files.realPath(path)].every((one) => isInside(files.roots, one) || files.own(one))
}

/** T138: a file the window may read whole to show it — an opened one, except the project's
 *  service folder. With the core on another machine the project's paths are not this
 *  computer's: only what the person picked here stays readable. */
export function mayReadMedia(
  path: string,
  files: OpenedFiles & {
    remote: boolean
    picked: (path: string) => boolean
    /** The project folder, as written and as it really is. */
    fence: readonly string[]
  }
): boolean {
  if (files.remote) return files.picked(path)
  return (
    isOpenedFile(path, files) &&
    [path, files.realPath(path)].every((one) => !isInServiceFolder(files.fence, one))
  )
}
