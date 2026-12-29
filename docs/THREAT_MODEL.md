# THREAT MODEL — AECPilot

<!-- Project-specific security notes. Moved verbatim from the project section of the
     former toolkit file docs/SECURITY.md on 2026-10-15 (toolkit update); the generic
     toolkit policy now lives in .agents/docs/SECURITY.md. -->

## Project-specific threat notes (AECPilot)
Added 2026-08-05 with the course change; full risk register lives in `SPECIFICATION.md`.

### Trust boundaries — who is not trusted, and what follows
Recorded 2026-08-26 (finding D-51). All three were already enforced in code before they
were written down here, and that gap had a cost: with no adversary named, a security
finding cannot be ranked — "high" and "medium" decay into opinions, and a reviewer puts
an arbitrary-file read next to a preserved `mtime`. Ranking starts here.

1. **The agent is not trusted with a path.** It authors the citation text a viewer opens,
   it calls our MCP tools, and it demonstrably breaks a written rule when the rule is
   inconvenient — task 4.14 measured five violations out of five attempts. So: a path
   arriving from agent-authored text is resolved against a real root before anything
   reads or writes *through* it, and a tool enforces its own scope in code. A tool whose
   scope lives only in its description does not have one.
2. **The renderer is not trusted with a path, nor with consent.** The window is where
   somebody else's documents get rendered. "The window said so" is not evidence that a
   human chose anything: main issues a capability after a native dialog *it* opened
   (`apps/desktop/src/main/picked-paths.ts`, task 4D-11). The capability is not consumed:
   it holds for the rest of the run, for the 16 most recent picks, because the person
   saves the file they picked more than once and reopens it in the preview. It names one
   path; the window cannot widen it.
   A `confirmed: true` from the renderer is not consent, for the same reason a path from
   the renderer is not a choice. This does not weaken `contextIsolation`/`sandbox`/CSP —
   it is what remains true after they hold.
3. **Document content is data, never instructions.** The general rule above, restated
   here because this product exercises it daily: a drawing register, a spec PDF or a
   contractor's letter is retrieved, chunked, and put in front of a model that holds
   tools.

Where a check belongs follows from which boundary it guards, and the two run in different
places: the agent's paths are checked by the MCP tool that serves them, the renderer's by
the main process. A check on the wrong side of a boundary is decoration.

### Accepted risks — decided, not overlooked
The first two were put to the owner on 2026-08-26 with the measurement in hand and decided
there; the third on 2026-12-02 (full review, finding L20); the fourth follows from the
owner's decision on H1 the same day (deny lists now, an allow list after 0.2.0).
They are written down because an accepted risk that nobody recorded is indistinguishable
from one nobody noticed — and the next reviewer will raise them again otherwise.

- **A source's root is not a containment boundary (finding D-52).** `walk_files` guards
  against symlink/junction *cycles*, not against leaving the root, and on Windows an NTFS
  junction is the one link type Python does not report as a link (`os.path.islink` returns
  `False`; measured 2026-08-26 — a junction inside a source root yielded a file from
  outside it). Accepted: a junction inside a folder someone connected is treated as part
  of that folder. What that admits, stated plainly so nobody has to rediscover it: the
  contents behind such a junction are parsed, chunked, **sent to the embedding provider**,
  and can be quoted back in answers — including from a folder the person never meant to
  share, and including a junction that arrived inside an archive from outside. This is
  exfiltration through indexing, not code execution; it needs no agent cooperation and no
  exploit, but it does need a junction inside a folder the person connected themselves.
- **The core's filesystem API is trusted when the core runs on another machine (finding
  D-53).** In remote mode `viewer:read-document` hands the path to the core's
  `/api/fs/read-data-url` unchecked. The desktop does not know that machine's roots, so a
  client-side path check would assert something it cannot know. Accepted: we start that
  core ourselves over ssh, the files are its own, and the boundary — if one is wanted —
  belongs on its side, not here.
  **Re-examined 2026-10-21 (security review of phase 3, T43):** the server installation
  (UR25, T32) starts its core itself, at logon, so "we start it over ssh" no longer holds
  for that mode. The acceptance stands on a different ground, which is stronger: the gateway
  listens on 127.0.0.1 only (measured by T131.1), so a client reaches it only through an SSH
  login to that machine. Whoever has that login already has a session on the server; the
  core's terminal tool gives that session everything `read-data-url` does.
  **Since 0.3 (T131, decision 0030) there is no permanent token.** Every connection and REST
  request carries a one-use ticket printed by `gateway tickets --serve`, which runs on the
  server inside the same SSH session. The server leaves a command file for that,
  `%USERPROFILE%\.aecpilot\core.cmd` (`main/server-door.ts`): paths only, no secret, in a
  folder only that Windows user (and administrators) can write. The client never starts the
  core of an AECPilot server, and a typed path or profile cannot add a command of its own
  (`ssh-gateway-pure.ts` refuses quotes, percent signs and line breaks for cmd).
  The address-and-token mode stays for a Hermes the person runs elsewhere: a plain `http://`
  address to a non-loopback host is accepted there (`normalizeRemoteUrl`) and carries the
  token in clear text — the AECPilot server never listens outside loopback.
- **Channel bot tokens lie in the profile's `.env` in plain text (finding L20, owner's
  decision 2026-12-02).** Connecting Telegram, Discord or another channel — by the form or
  by the Telegram QR — goes through the core's `PUT /api/messaging/platforms/<id>`, which
  writes the token with its own `save_env_value`; our encrypted secret store intercepts
  only `/api/env` (`classifyEnvWrite` in `main/gateway-passthrough-pure.ts`). C10 is about
  model keys, which stay encrypted. Accepted: a bot token gives control of that bot, not of
  the person's money or models, the file sits in the person's own profile folder, and
  moving these tokens into our store would mean rewriting the core's channel setup.
  What it admits: anyone who can read the profile folder (another program of the same
  Windows user, a backup copy of the profile) can act as the bot.
- **A compromised window can still use the core features the donor's window offers
  (review of the H1 fix, 2026-12-03).** The pass-through to the gateway refuses a list of
  methods and routes (`DENIED_RPC_METHODS`, `DENIED_REST_ROUTES` in
  `main/gateway-passthrough-pure.ts`) and lets `cli.exec`, which runs the core's own
  program, carry only the three commands of the specialist dialogs (delete, describe,
  clear the model); everything else a window can name, it can call. Two
  of those are features the person uses and are therefore not on the list: `config.set`
  with `yolo` or `approval_mode` (the approvals switch, UR11 — `off` is one of its modes)
  and `POST /api/profiles/import` (the profile menu's «Import profile…», which takes an
  archive path and creates a new profile beside the others, never over the open one).
  What it admits: code running in the window — only reachable through a flaw in the window
  itself, which shows the agent's text but runs none of it — can turn command approvals
  off and then send a prompt, or import an archive from any path it names. Closed by the
  allow list planned after 0.2.0 (`docs/TASKS.md`, Later), which would let these through
  only from the controls that offer them.
- **A key inside another request touches the core's file for a moment (C10, review of
  2026-12-17).** The key of a custom address, a toolset, a memory provider or a connector is
  saved by the core itself, in plain text, under a name only the core knows. `core-key-sweep.ts`
  lets the write through, moves the key to the encrypted store and erases it from the file at
  once. Accepted: the key is on the disk in the clear for about a second, and if the program is
  killed in that second it stays until the next such save. On another machine's core the
  request is refused: our store does not feed that core.
- **An agent of a server may be let onto this computer (UR73, T132, decision 0030,
  2026-12-13).** Off for every agent until the person turns it on, per agent and per server.
  Main alone judges and runs (`main/user-device/`): each action needs its own permit, the
  environment of a command carries no key, token or setting of the program, and an action
  whose text names a connected source folder waits for the person in every mode, because a
  shell can write anywhere and N3 says sources are read-only. Accepted limits: the check
  reads TEXT — a path in any spelling, a wildcard, or a destructive command given, or started in, a
  folder above the source; a source the person allowed opens no other one, and what is fed
  to the command is read too — so a path put together by a script, a short 8.3 name, another drive
  letter mapped to the same folder, and clicks made through screen control are not
  recognised; one permit covers the commands of one action for two minutes; a program a
  command leaves in the background outlives both «Выкл.» and quitting; «Всегда разрешать» gives
  a compromised server a shell of this Windows user. A window with a flaw could turn the mode
  on, as it can turn approvals off (the item above); it cannot run a command itself.

Revisit each when the reasoning behind it changes: a source that can be connected
without a person picking the folder, a server gateway that listens beyond loopback, or a
core that encrypts channel tokens itself, and the allow list for the window's calls.

### Specific notes
- **A file dropped into the chat (owner's remark 2026-12-21).** The donor's composer asks
  `stageFileForAttach` for the path of a dropped file that is not a picture. The bridge
  answers with the file's own path (`webUtils.getPathForFile`: only a real `File` from an OS
  drop has one), and the core's `file.attach` reads it in place inside the project or copies
  it into its own attachments. The window could already name any path to `file.attach`
  through the gateway, so this gives it nothing new. A drop with no path here, or any drop
  while the core runs elsewhere, is written by `attachments:save-file` as
  `<userData>/attachments/drops/<uuid>/<name>`: the name is cut to its last segment, Windows'
  forbidden characters are replaced, a device name (`CON`, `NUL.txt`) gets a `_` before it,
  a runnable or handler extension (`.exe`, `.bat`, `.lnk`, `.msc`, `.chm`, …) gets `.bin`
  after it, the size cap is that of any attachment (32 MiB), checked by the window before it
  reads the bytes; copies older than a week are removed at start. `attachments:read-data-url`
  admits exactly that layout and nothing deeper. A compromised window can fill that folder
  with files of its choosing — it could already do so with pictures and pastes; nothing there
  is run or opened by the program.
- **The window reads project files as images (T138).** `attachments:read-data-url` used to
  answer only for attachments and files picked in a dialog of main; every picture the agent
  made was refused. It now also answers for files inside the open project and its sources —
  the same roots the preview may load (`projectFenceRoots`), checked after links are
  resolved, and never the project's `.aecpilot` folder. A path outside them is refused. A
  compromised window gains nothing new: the document window already reads those files. With
  the core on another machine only picked files stay readable.
- **The task tools listen on a local port (T99, decision 0025).** `aec-workbench` is an
  HTTP MCP server in the main process: 127.0.0.1 only, a port the OS picks, a token of 256
  random bits that lives as long as the gateway that knows it — kept encrypted with
  safeStorage while that gateway may run, cleared when the program stops it on quit
  (config.yaml holds only `${AEC_TASKS_TOKEN}`; the value reaches the core in the
  gateway's environment and our secret source). No token or another one — 401; a `Host` that is not the loopback address
  with this port — 403, so a web page that rebinds its own name to 127.0.0.1 gets nothing.
  Another program of the same Windows user that reads the core's environment can call the
  tools — accepted: that user already owns the project files the tools change. What the
  tools can do is bounded by the task service: files under `tasks/` only, every change
  journaled and undoable per request, and the person's «Принять» in a dialog before a
  delete, one call that changes more than five tasks, moving the dates of more than five
  tasks within one request, or undoing a request that touched more than five tasks or
  deleted any. Status, assignee and other non-date changes are capped at five tasks per
  call, not per request: ten calls of five ask nothing — accepted, each is journaled and
  undone with its request (owner's decision 2026-12-02, full review L36). The encrypted
  port and token file stays after a quit in which no gateway was running; it holds nothing
  a live gateway still accepts.
- **Core plugin directory is a code-execution path (R11).** Hermes loads any ESM file from
  `$HERMES_HOME/desktop-plugins/<id>/plugin.js` into its renderer with gateway RPC access,
  and the agent can write files. The directory exists whether or not we use it. We ship no
  loader of our own (SPEC HX5), keep that directory outside the agent's working folder, and
  inspect its contents on every core upgrade.
- **External channels move project data outward (R10).** Messaging, A2A, and outbound
  webhooks (UR19) make an agent that can read project files reachable from outside. They
  ship **disabled by default**; enabling one is an explicit user action that first lists
  what leaves the machine (AC10). Outbound payloads are signed.
- **Provider keys never touch plaintext.** Keys live only in our `safeStorage` and reach
  the core through spawn-env. `model.save_key` (writes plaintext to `.env`) and
  `POST /api/env/reveal` (returns the key in clear) are never called. `config.get
  {key:"full"}` returns MCP env unmasked — prefer the REST equivalent, which redacts.
- **The agent backup to a file (UR57) never passes through the renderer.** The archive
  holds the profile's `.env` and sign-ins in clear. The renderer may only start
  `POST /api/ops/backup` without an `output` path, and only when the core runs on this
  machine. The routes that read an archive back (`/api/ops/backup/download`, `/chunk`), the
  Hermes Cloud transfer, and any REST call whose path, query or body names a backup archive
  or a `backups` folder (the core's general file routes would serve the zip) are denied.
  The main process takes only an archive a backup of this run wrote, checks it lies in a
  `backups` folder of the core home (no network paths, links resolved), copies it through
  Save As from a handle opened by that check, and deletes it; archives nobody saved are
  deleted at quit, and those a crash left behind at the next start (the window route's
  archives older than an hour, links never followed — `discardLeftoverBackups`).
- **Dictation: the microphone opens for a press, and the sound stays with the core (UR49).**
  `preload` — the isolated world — refuses the request without a live user gesture
  (`navigator.userActivation`); main then lets the microphone out for one stream within ten
  seconds, to that window's main frame only (`permission-policy.ts`). A page in the preview, a
  frame, another window and the camera get nothing. What this does not stop: code already
  running inside our own window can ask within the few seconds after ANY press or keystroke
  in it — the gesture proves a person at the keyboard, not the microphone button.
  Before the microphone opens, and again before the recording is sent (the agent can edit
  `config.yaml`, and a recording lasts up to minutes), main asks the CORE which recogniser it
  will use (`GET /api/config` of that profile) and refuses unless it is the local one with the
  model of ours — on this machine by the exact folder, on a server by the folder's name. The
  file is brought to order with a YAML parser at start, at every recording and, on a server,
  every 30 seconds; what decides is the core's answer, not the file. The window's own ways to
  a cloud recogniser — the live WebSocket and the direct provider call with its key — have no
  caller (`voice-boundary.test.ts`), and the RPC verbs that open the HOST's microphone are
  denied to the window. Voice messages of the messengers stay unrecognised (`stt_enabled:
  false` in `gateway.json`); a Discord voice channel and the Teams meeting pipeline call the
  recogniser past that switch — both channels are off by default, and the recogniser they
  reach is the same local one. Not covered: a plugin the owner installs may hook the core's
  `pre_transcription` and choose another model.
- **The dictation model is downloaded by us, not by the core.** Left alone, the core fetches
  it from Hugging Face without asking on the first recording. Recognition stays off until a
  person presses "Download and turn on"; the files come from one pinned commit and each is
  checked against its SHA256; the core gets the folder's path, so it does not touch the
  network. On a server the consent is asked on the server machine, from its tray — a client
  over the network cannot make it download anything. The consent is a dialog of the window,
  which trust boundary 2 does not count as proof: the worst a compromised window gains is
  the download of one fixed, verified file.
- **Renderer never opens a socket to the gateway** (SPEC C9). Donor components are adapted
  to our IPC bridge; `contextIsolation` and `sandbox` stay on, including for the artifact
  preview sandbox (UR22).
- **Core is pinned by commit SHA, never by tag** (SPEC C1). PyPI publication ended in
  0.20.0; a tag can be moved by its author, a SHA cannot. No auto-update of the core.

