# donor/ — vendored Hermes Desktop code

Files here are **not ours**. They are copied verbatim from Hermes Desktop
(`apps/desktop/src/**` in the hermes-agent repository) at the pinned snapshot
point, under MIT. The point of this zone is that the next donor update costs a
re-copy instead of a merge.

- Snapshot point: `DONOR_SHA` in [`runtime/donor-env.mjs`](../../../../../runtime/donor-env.mjs)
  (`node runtime/donor-env.mjs` verifies the on-disk tree against it).
- Read source: `runtime/.hermes-src/apps/desktop/src/**`.
- Policy: `docs/plan-details.md` § «Слой донора — как именно берётся их код»; the hard rules
  are restated in `AGENTS.md` § Project rules.

## Layout

Their path structure is mirrored under this directory, so `src/app/chat/…`
upstream becomes `donor/app/chat/…` here. Their `@/…` import alias resolves to
this directory (see the renderer's vite/tsconfig aliases), which is what lets
their intra-tree imports survive the copy unedited.

Two more of their source roots are reached from the renderer and get a mirror
of their own: `apps/shared/src` (their `@hermes/shared` package) lands in
`donor/hermes-shared/…` behind our alias stand-in `shared/hermes-shared/`, and
`apps/desktop/electron` (their main process, imported by relative path
`../electron/…`) lands in `donor/hermes-electron/…` behind a re-export stub of
ours at `renderer/src/electron/<name>.ts`. Only renderer-safe modules (types,
constants, pure helpers) may be taken from the electron root.

Some of their imports reach a root by a RELATIVE path that our mirror cannot
reproduce. Each is answered outside the zone, never by editing the importer:

- `../../../shared/src/<name>` — a re-export stub of ours at
  `renderer/shared/src/<name>.ts`, like the electron stubs:
  `session-http-mutations` (0.23.0), `desktop-wait-budgets`,
  `ssh-gateway-attach-errors` and `ui-preferences-merge` (v1.0.3);
- `../../shared/src/<name>` from one level deeper — the same kind of stub at
  `renderer/src/shared/src/<name>.ts`: `ui-preferences-merge`, `user-device`
  (v1.0.3);
- `../electron/<name>` — the stubs at `renderer/src/electron/<name>.ts` described
  above; v1.0.3 added `cloud-machines-types`, `connection-target`,
  `gateway-service-types`, `presence` and `user-device/bridge-types` (types and
  constants only);
- `../../../../../shared/src/catalog-curation.json`
  (`app/capabilities/catalog/catalog-curation.ts`) — an exact-match alias in
  `electron.vite.config.ts` to `hermes-shared/catalog-curation.json`, typed for
  tsc by `renderer/shared/src/catalog-curation.d.json.ts`
  (`allowArbitraryExtensions`);
- `./src/lib/playback-source-cache` (`vitest.setup.ts`, which sits at THEIR app
  root) — an exact-match alias to `lib/playback-source-cache.ts`, so the setup
  clears the same module instance the code fills;
- `./src/test/jsdom` (`vitest.setup.ts` again) — an exact-match alias to the
  vendored `test/jsdom.ts`. A re-export stub of ours used to sit at
  `donor/src/test/jsdom.ts`, inside the zone; it went with the full review of
  2026-12-02 (L25);
- `./src/test/reset-desktop-state` (`vitest.setup.ts`, v1.0.3) — an exact-match
  alias to the vendored `test/reset-desktop-state.ts`, which resets every store
  between tests.

## Files that cannot carry a header

A font, a data line file or a license text has no comment syntax a header could
use, so it is recorded here. Each is copied byte for byte from
`apps/desktop/src/<same path>` at `DONOR_SHA`, with no edits (checked with `cmp`
on 2026-12-03; the fonts again on 2026-12-14 at v1.0.3):

- `components/chat/intro-copy.jsonl` — the lines of their chat intro;
- `debug/README.md` — their note on the debug helpers next to it;
- `plugins/hermes-bots/LICENSE` — the license of their bots plugin;
- `fonts/*.woff2`, `fonts/*.ttf` — see `fonts/README.md`.

`DESIGN.md` (their design notes, which the design-system page reads for its
"Still to unify" section) carries the same header as an HTML comment. It lives at
`src/renderer/src/DESIGN.md`, outside this folder, for the same reason as the relative
stubs above: their `app/redesign/design-system/sources.ts` imports it as
`../../../../DESIGN.md?raw`, which from their `apps/desktop/src` reaches `apps/desktop`.

## Provenance header — required on every file

```ts
/**
 * Vendored from Hermes Desktop — do not refactor. See donor/README.md.
 * Source:  apps/desktop/src/app/chat/message-list.tsx
 * Commit:  e624e9fde561e1add9388384012b295fde669ade (v2026.8.18)
 * License: MIT — Copyright (c) 2025 Nous Research (LICENSE.donor)
 * Edits:
 *   [1] gateway client → shared/gateway-bridge
 *   [3] removed the cron surface registration (SPEC §Non-Goals HX…)
 * (no other edits)
 */
```

`Edits:` lists **only** the six allowed kinds below, by number, one line each,
each naming what was touched. `(no other edits)` closes the list — the diff of
our changes must be reconstructible from this header alone when the file is
re-copied from a newer commit. A file copied unchanged says `Edits: none`.

A JSON file cannot carry a comment, so it lands byte-identical and the same
header block sits in a `<name>.json.provenance` sidecar next to it (written by
`runtime/vendor-donor.mjs`); `donor-report.mjs` reads the sidecar as the vendored
entry, and edits to the JSON are listed there. First case: their slash-command
registry `lib/desktop-slash-registry.json` (v2026.9.14, task 3.B5).

## Exactly six allowed edits

Anything else is not an edit — it means the file does not belong in this zone.

1. **Backend client** — their way of reaching the backend → ours. The common
   case is their gateway client (`@/hermes`) → `shared/gateway-bridge`, because
   the renderer never opens a WebSocket itself (SPEC C9). The same edit covers a
   single call that must land somewhere else to satisfy a SPEC constraint —
   e.g. their provider-key field wrote the key into the core's env store in
   plaintext, and rule R2 puts provider keys in our safeStorage, so that one
   call goes to our bridge while the rest of their screen is untouched.
2. **i18n** — their i18n import → our catalog. Their keys, our strings.
   Text they write straight into a component goes through `aecLit('Their English')`
   (`shared/i18n/donor-literals.ts`); the Russian pair is keyed by that text, so after a
   re-copy only the wrapper has to come back. A table built at module load is wrapped where
   it is shown. `shared/i18n/donor-literals.test.ts` lists what a re-copy left unwrapped.
3. **Registration tables** — changing WHICH contributions are registered:
   removing one that SPEC excludes (§ Non-Goals, or a constraint like R2 that
   forbids the mechanism it is built on), or registering one of ours (a
   locale, a surface) in the same table. The table, never the logic — if the
   logic has to be understood to make the change, the file is a rewrite, not a
   copy. Worked example: `i18n/{types,languages,catalog}.ts` carry a one-line
   `ru` entry each, because SPEC C7 requires a Russian interface and the locale
   list is exactly such a table.
4. **Missing imports** — dropping imports we do not have: their cloud, their
   brand (`@nous-research/ui`), their telemetry.
5. **Their product name in a string a person can see** → ours (SPEC C12, owner
   decision 2026-08-20). Only the name, only in user-visible text. Never in a
   storage key, a data attribute, a module path, an event name, or anything else
   the product depends on — renaming one of those is a rewrite wearing this
   edit's number. The most common kind by count: 47 of the 90 edits in this zone
   (measured 2026-09-08; kind 3 is second at 36). The count is prose, so re-measure
   it rather than trusting it — and exclude this file, whose examples look like
   headers:

   ```
   grep -rhoE '^ \*   \[[0-9]\]' --include='*.ts' --include='*.tsx' --include='*.css'      apps/desktop/src/renderer/src/donor | sort | uniq -c
   ```

6. **Provider-picker defaults** — which provider the first-run picker recommends
   and the order of its rows (owner decision 2026-10-06, D-174: OpenAI by key
   first, then the ChatGPT subscription, Nous Portal last). Only the constants
   (`FEATURED_ID`, `PROVIDER_ORDER`, the name of a row in `API_KEY_OPTIONS`) and
   the order of the rows — a row of ours comes in under [3]. The sign-in and key
   flows stay theirs. One row constant is ours for a reason that is not taste:
   the OpenAI key row is named `OpenAI-API`, because their key flow finds the
   core's provider by the row's name and the core calls it `openai-api` (D-188,
   owner decision 2026-10-07).

Not allowed, and not negotiable per-file: renaming, reformatting, restyling,
"while I'm here" fixes, adapting to our lint preferences, or replacing their
state atoms with ours.

Our formatter and linter therefore skip `*.ts`/`*.tsx`/`*.css` in this
directory (`.prettierignore`, `eslint.config.mjs`) — their config is not ours,
and the only legal response to a finding inside their file is to leave it. What
still guards this code: the provenance header, the six edits above, the
renderer socket guard (`shared/renderer-socket-guard.test.ts`, SPEC C9), and
the tests that come with the file.

## Edit kind 1 in practice — the gateway seam

Their client (`@/hermes`) opens a WebSocket from the renderer and holds the
session token to do it; SPEC C9 says ours does neither. `shared/gateway-bridge`
presents the same surface — `request`, `on`/`onAny`/`onEvent`/`onState`,
`connect`/`close` — over our IPC bridge, so their ~200 typed wrappers work
unedited. `connect` and `close` are deliberately no-ops: main owns the
connection. Their `pluginSocket` (a raw WebSocket with the token in the query
string) has no counterpart and must not be vendored as-is.

## Updating to a newer donor commit

Re-copy the file from the new `DONOR_SHA` and re-apply the edits listed in its
header. Never patch a vendored file toward a new upstream version.

**The zone carries mixed commits, and that is correct.** Only files that
actually changed upstream get re-copied, so a file whose content is identical
across the two commits keeps the older stamp — the header records the copy it
came from, not the pin it is compatible with. After the 0.20.0 → 0.20.4 raise
(task 3.B0) 457 files still say `v2026.8.3` and 357 say `v2026.8.18`, and every
one of them matches the 0.20.4 tree byte for byte. The question "is this zone
current" is answered by `node runtime/donor-report.mjs <ref>` — zero changed
files means current — never by reading the stamps.

## Files we did NOT vendor

A file left behind has no header to record itself in, so it is recorded here.
This list is part of the port: on the next `DONOR_SHA` raise, check each line
still holds instead of re-copying the file by reflex.

| File                                               | Why not                                                                                                                                                                                                                        |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `plugins/hermes-bots/pet.tsx`                      | The pet is SPEC HX1. Its only importer (`avatar-picker.tsx`) drops the import as edit [3].                                                                                                                                     |
| `plugins/hermes-bots/pet.test.tsx`                 | Tests the file above.                                                                                                                                                                                                          |
| `plugins/hermes-bots/relay-deliver-budget.test.ts` | Reads source text by a path hardcoded to THEIR repo layout (`src/plugins/hermes-bots/relay.ts`, `../../hermes_cli/config_defaults.py`). It cannot resolve here, and repointing the paths is not one of the five allowed edits. |

**v1.0.3 (task T123).** Files of excluded surfaces that their code reaches only
through an importer we cut were not kept: the closure of the re-port brought them
in, and `prune` removed every new file nothing we ship reaches — the pet overlay,
gallery, avatar picker and bridge (HX1), the free-tier sign-in, the cloud
onboarding end card and the usage-stats dialog (HX3, HX31), the web-access
settings page (HX33), their first-run onboarding and its metrics (HX26, HX31),
the desktop metrics hooks (HX31), the wake-word routing and its "unheard" notice
(HX19), the portal voice options menu and its metrics (HX19), the preview
sign-ins boot (HX36). Voice-conversation files that were vendored earlier stay,
verbatim and with no caller, as `shared/voice-boundary.test.ts` requires, and so
do the new helpers they import. Their `app/settings/cloud-team-change.ts` and
`app/shell/wslg-window-controls.tsx` are gone upstream and went with them.
Later in the same task the vault and real-profile settings (`vault-settings.tsx`,
`vault-rows.tsx`, `browser-real-profile-panel.tsx`, `lib/preview-signins.ts` — HX24,
HX36) and the browser terminal socket (`lib/browser-terminal.ts`, HX7-прим.) were
dropped once the edits [3] and [1] in their importers left them with no caller.
Session import (`session-import`) is kept: HX30 was cancelled for 0.3 (task T130).

**v1.1.2 (task T147).** Not vendored: the real-profile browser panel and pickers and
`lib/preview-signins.ts` (HX36), the welcome and the cloud sign-in of their «Light» build
(`components/remote-setup/light-*`, `use-portal-setup.ts` — HX3, HX4), the phone app notice
(`store/mobile-app-notice.ts`), `hermes-electron/user-device/target.ts` and the socket client
`shared/json-rpc-gateway.ts` (SPEC C9). `store/agent-transfer.ts` and
`lib/agent-transfer-profiles.ts` are kept for `transferOwner` only; the transfer has no screen.
Their device-access card and its stores were replaced by ours in `aec/user-device/`: ours is off by
default, has three modes and checks source folders (decision 0031), so it is carried by hand at
every lift.

Separately, one vendored test is temporarily excluded from the run rather than
dropped — see `DONOR_TEMPORARILY_OFF` in `apps/desktop/vitest.config.ts`, which
carries the measured reason.

## Our own surfaces do not live here

Explorer, sources, viewers, wiki, indexing status — those are ours and
live in `renderer/src/aec/**`. They are written in the same stack, but they are
not donor code and carry no provenance header.
