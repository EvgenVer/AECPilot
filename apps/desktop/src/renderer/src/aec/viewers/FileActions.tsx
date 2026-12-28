// Task T151 (UR80): what the header of every viewer offers for the open file — its folder in the
// file manager, the versions kept before the agent's edits and, for a report, export to Word.
//
// The donor puts the same buttons on the header of its own preview, but the project's documents
// open in OUR viewer, so a person would never meet them there. The version dialog and the export
// menu are the donor's own; only their place is ours.

import { useStore } from '@nanostores/react'
import { FolderOpen } from '../../donor/lib/icons'
import { useMemo } from 'react'

import { ReportExportMenu } from '../../donor/app/chat/right-rail/report-export-menu'
import { FileHistoryButton } from '../../donor/components/chat/file-history-button'
import { Tip } from '../../donor/components/ui/tooltip'
import { notifyError } from '../../donor/store/notifications'
import { useAecT } from '../../shared/i18n'
import { $openProject } from '../project/project-list'

import { reportText } from './report-text-pure'
import { $openDocument } from './viewer-store'

/** The whole path of a file of the open project, as the core knows it. */
function useProjectFile(relPath: string): string | null {
  const project = useStore($openProject)
  if (!project) return null
  const mark = project.vaultPath.includes('\\') ? '\\' : '/'
  return `${project.vaultPath.replace(/[\\/]+$/, '')}${mark}${relPath.replaceAll('/', mark)}`
}

export function FileActions({ relPath }: { relPath: string }): React.JSX.Element {
  const t = useAecT()
  const sourceId = useStore($openDocument)?.sourceId
  const path = useProjectFile(relPath)

  const show = async (): Promise<void> => {
    const result = await (sourceId
      ? window.aecpilot.showSourceEntryInExplorer(sourceId, relPath)
      : window.aecpilot.showVaultEntryInExplorer(relPath))
    if (!result.ok) notifyError(new Error(result.error), t('viewer.showInExplorer'))
  }

  return (
    <>
      <Tip label={t('viewer.showInExplorer')}>
        <button
          aria-label={t('viewer.showInExplorer')}
          className="text-muted-foreground hover:bg-accent/55 hover:text-foreground focus-visible:outline-ring grid size-6 shrink-0 cursor-pointer place-items-center rounded-md transition-colors focus-visible:outline-2"
          onClick={() => void show()}
          type="button"
        >
          <FolderOpen className="size-3.5" />
        </button>
      </Tip>
      {/* A source folder is read-only: the agent never changes a file there, so it has no
          versions, and nothing may be written back into it. */}
      {path && !sourceId ? <FileHistoryButton className="size-6" filePath={path} /> : null}
    </>
  )
}

/** «Export» of a Markdown report of the project; the files go into a folder beside it. */
export function ReportExport({
  relPath,
  text
}: {
  relPath: string
  text: string
}): React.JSX.Element | null {
  const t = useAecT()
  const path = useProjectFile(relPath)
  const pageAbbr = t('citations.pageAbbr')
  const exported = useMemo(() => reportText(text, pageAbbr), [pageAbbr, text])
  return path ? <ReportExportMenu filePath={path} text={exported} /> : null
}
