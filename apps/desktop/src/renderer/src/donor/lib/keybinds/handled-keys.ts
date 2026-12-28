/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/lib/keybinds/handled-keys.ts
 * Commit:  d8778557d325ba4ad5c7da02ec9717c7e7b72e66 (v1.1.2)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits: none
 */
// Keydowns the window keybind dispatcher ran as a Hermes action, keyed to the
// action that ran. It cancels every chord it matches in capture, including one
// whose passthrough handler then declines, so `defaultPrevented` alone doesn't
// say an action ran. xterm ignores `defaultPrevented`; the terminal asks here
// before sending a key to the PTY.
const handled = new WeakMap<Event, string>()

export function markKeybindHandled(event: Event, actionId = ''): void {
  handled.set(event, actionId)
}

export function keybindHandled(event: Event): boolean {
  return handled.has(event)
}

/** The action the dispatcher ran for this keydown, or undefined when none ran. */
export function keybindHandledAction(event: Event): string | undefined {
  return handled.get(event)
}
