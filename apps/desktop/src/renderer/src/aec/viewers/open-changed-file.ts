// Task T159 (UR87): a row of the «changed files» table under an answer. The donor opens the git
// comparison of the file; a project folder is rarely under git, and a Word file has no lines to
// compare, so the row opened an empty panel. Here a document always opens itself, and a text
// under git keeps its comparison.

import { isGitRepoPath } from '../../donor/store/coding-status'
import { openReviewForPath } from '../../donor/store/review'

import { absoluteFrom, documentTargetFromHref } from './document-link-pure'
import { openLocalFile } from './open-local-file'

export async function openChangedFile(
  file: { path: string; diskPath: string },
  cwd: string,
  scopeCwd: string | null,
  scopeTarget: string
): Promise<void> {
  if (!documentTargetFromHref(file.diskPath) && (await isGitRepoPath(cwd))) {
    return openReviewForPath(file.path, scopeCwd, scopeTarget)
  }
  return openLocalFile(absoluteFrom(cwd, file.diskPath))
}
