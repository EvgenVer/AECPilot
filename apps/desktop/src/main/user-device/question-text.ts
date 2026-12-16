// The words of the consent card (task T132). The core sends its one-line summary in English
// (`tools/user_device/dispatch.py`, `_DESCRIBE`); a person reads it in the language of the window.
// The full text of the action (`detail`) goes to the card as it came: that is what will run.
import type { DeviceAuthorizeParams } from '../../shared/user-device'
import { mainT } from '../i18n'

const FIRST_LINE_MAX = 300

function clip(text: string): string {
  const line = text.trim().split(/\r?\n/)[0] ?? ''
  return line.length > FIRST_LINE_MAX ? `${line.slice(0, FIRST_LINE_MAX)}…` : line
}

function action({ detail, summary, tool }: DeviceAuthorizeParams): string {
  const rest = (pattern: RegExp): string => clip(pattern.exec(summary)?.[1] ?? '')
  switch (tool) {
    case 'terminal':
      return /^Start a background command/.test(summary)
        ? mainT('device.background', clip(detail ?? ''))
        : mainT('device.command', clip(detail ?? ''))
    case 'read_file':
      return mainT('device.read', rest(/^Read ([\s\S]*)$/))
    case 'write_file':
      return mainT('device.write', rest(/^Write ([\s\S]*)$/))
    case 'patch':
      return mainT('device.edit', rest(/^Edit ([\s\S]*)$/))
    case 'search_files':
      return mainT('device.search', rest(/^Search ([\s\S]*?) for /))
    case 'computer_use':
      return mainT('device.screen')
    case 'process_manage':
      return mainT('device.poll')
    default:
      return mainT('device.other', clip(tool))
  }
}

/** The card's fields to put in place of the core's. *source* — the read-only folder it names;
 * empty — the list of those folders could not be read. */
export function describeDeviceAction(
  params: DeviceAuthorizeParams,
  source: null | string
): { summary: string } {
  const said = action(params)
  const folder = /^(?:Run a command|Start a background command) in (.+?): /.exec(
    params.summary
  )?.[1]
  return {
    summary: [
      ...(source === null
        ? []
        : [source === '' ? mainT('device.sourcesUnknown') : mainT('device.source', source)]),
      ...(folder ? [mainT('device.folder', folder)] : []),
      said
    ].join(' ')
  }
}
