<p align="center">
  <img src="apps/desktop/build/icon.svg" width="96" height="96" alt="AECPilot">
</p>

<h1 align="center">AECPilot</h1>

<p align="center">
  <b>A desktop workspace for building-design engineers, with an AI agent that answers from
  your project documents and cites the file and page.</b>
</p>

<p align="center">
  <a href="https://github.com/EvgenVer/AECPilot/releases/latest"><b>Download for Windows</b></a> ·
  <a href="docs/quickstart.en.md">Quickstart</a> ·
  <a href="#what-it-does">Features</a> ·
  <a href="#install">Install</a> ·
  <a href="#your-data">Your data</a> ·
  <a href="LICENSE.txt">MIT license</a>
</p>

---

A design project's input data sits in network folders as hundreds of PDFs, scans, Word files
and spreadsheets: briefs from other disciplines, technical conditions, client letters, survey
reports. Answering "what load is given in the latest electrical brief?" usually means opening
them one by one.

AECPilot connects those folders to a project and indexes them. The agent answers in seconds.
Every answer cites the file and page and quotes the source word for word. Click a citation and
the document opens at that place.

![The agent answers with citations to the electrical brief](docs/assets/readme/chat.png)

## What it does

### Answers from your documents

- **Cited answers.** Every claim links to its place in a document and carries a verbatim
  excerpt, and the excerpt is checked against the source text.
- **Numbers are checked.** Figures with units in an answer are compared with the passages
  found. A figure the documents do not contain is flagged under the answer next to the value
  the document gives, for example 30 mm against 25 mm.
- **No answer, no guess.** When the documents hold no answer, the agent says so instead of
  inventing a value.
- **PDF, scans, Word, Excel.** The agent reads PDF (scanned pages are recognised with OCR),
  Word, Excel, plain text and Markdown.
- **Fast first, thorough later.** The text layer is searchable within seconds of
  indexing; scanned pages are recognised in the background. You can index a whole project, one
  folder or one file. An interrupted run resumes from the first unfinished page.
- **Knowledge graph on demand.** You mark the folders or files that should go into the graph
  and see the size of the job before it starts. Afterwards a map shows how the documents
  connect.
- **Reading without an index.** When there is no index yet, or the index has no answer, the
  agent reads the source documents directly.
- **The index lives on disk**, inside the project folder, and each project's index is separate
  from the others.

### Keeping track of the project

- **New revisions.** On a schedule the app compares file hashes and lists the source files that
  changed. It offers what to do next and acts only when you confirm.
- **Duplicates.** Identical and near-identical documents are found and listed, including
  revisions of one document saved under different names. Nothing is deleted.
- **Project wiki.** On request the agent records a document, a link, meeting minutes or a
  decision in the project wiki. You read and edit the pages in the app.
- **Sources are read-only.** The agent never writes, moves or deletes anything in a connected
  source folder. It keeps its notes, wiki and drafts in the project folder.

### Tasks, schedule and canvases

- **Task board.** One board per project. Its columns are statuses, and you add, rename,
  recolour, reorder and hide them. A card has:
  - a type (task, milestone or sub-task), a priority and dates;
  - effort and progress;
  - assignees and labels;
  - dependencies;
  - attachments, including files from source folders;
  - a comment thread.
- **Gantt chart and plan layout.** Bars follow the card dates, and moving a task moves the tasks
  that depend on it. Ask for "spread this across three people": the app works the plan out from
  effort, dependencies and roles, shows it as a draft, and you apply or reject it with one
  button.
- **Canvases** built on Excalidraw. A canvas holds shapes, arrows, freehand drawing, sticky
  notes, frames, images, charts from a pasted table and diagrams from a Mermaid description.
- **PDF sheets on a canvas.** PDF and drawing pages go on a canvas as sharp images linked to
  their page; you draw and mark up on top. When a new revision of the file arrives under the
  same name, the image is marked "file updated".
- **Live links between tasks and canvases.** A task placed on a canvas stays live: its status,
  due date and assignee update by themselves. Any canvas object can be linked to a task.
- **The agent works on tasks and canvases too.** It reads, creates and edits tasks, comments on
  them and draws diagrams. One button undoes everything it changed in a request.
- **Separate windows.** The board, the Gantt chart and every canvas open in their own windows,
  which you can move to another screen.

Tasks, the team list and canvases are ordinary files in the project folder, so they travel with
the project.

![The project's task board](docs/assets/readme/board.png)

![Gantt chart with a draft plan laid out by the app](docs/assets/readme/gantt.png)

![A project canvas](docs/assets/readme/canvas.png)

### The agent

- **Ready for structural design.** Out of the box the agent is set up as an assistant to a
  structural design engineer. Its persona and toolset can be changed.
- **Specialists.** You create agents with their own role, model, memory and tools, such as a
  standards checker or a cost estimator. They can meet in group chats with a goal and shared
  notes, and they run routines on a schedule.
- **Sub-agents on the right model.** The agent can hand a sub-task to a cheaper model for a
  quick search or to a stronger one for the conclusion.
- **Long-term memory** of facts across conversations, powered by Mem0.
- **Any model.**
  - Gemini, OpenAI, Anthropic, OpenRouter and the core's other providers.
  - Your own OpenAI-compatible endpoint.
  - A subscription supported by the first-run wizard.
  - Embeddings and the indexing model are chosen separately. Embeddings can also run locally
    inside the app.
- **Local dictation.** Press the microphone button and your speech (Russian) is recognised on
  this computer by faster-whisper. The audio never leaves the machine.
- **Works on your machine, with confirmation.** The agent runs commands and code after you
  approve them. It searches the web and looks at images, scans and drawings.
- **Revit and LIRA-SAPR** through their own MCP servers, which you connect separately.
  - An explicit request to change a model is carried out right away.
  - A change the agent decides on itself is shown as a plan first.
- **Skills, plugins and MCP servers.** Install them from the Hermes catalogue or add your own.
  Before anything is installed, the app shows what it does and asks you.
- **Agent backup.** "Save agent to file" writes profiles, settings, memory, skills, schedules
  and chat history into one file, for example before reinstalling Windows.
- **Outside channels**, all off by default:
  - messaging apps;
  - agent-to-agent (A2A);
  - signed webhooks.

### A document window like an Obsidian vault

- **Links and images in Markdown.** `[[page]]` and `[[file.pdf]]` links open the file, and
  images are shown inline.
- **PDF** scrolls as one continuous strip.
- **Word and Excel** open in the same window.
- **Live updates.** Files the agent creates or changes show up at once. When you have unsaved
  edits, the app asks whether to keep yours or take the agent's.
- **"Mention in chat"** on any file or folder gives the agent its exact location to read.

### Server and laptop

- **Two machines.** Install the heavy part on the machine that holds the documents and connect
  a laptop to it through an SSH tunnel.
- **Work continues without the laptop.** The server indexes and checks the sources even while
  the laptop is closed.
- **Nothing exposed to the network.** The server listens only on `127.0.0.1`.
- **Board, Gantt and canvases** work in local mode in this version.

## Install

[Download](https://github.com/EvgenVer/AECPilot/releases/latest)
`AECPilot-<version>-win-x64.exe` and run it. The [quickstart](docs/quickstart.en.md) walks
through the install, the first run and the server setup.

| | |
|---|---|
| **System** | Windows 10 or 11, 64-bit |
| **Disk** | about 4 GB free for the program, plus room for project indexes |
| **Model access** | an API key from a model provider, or a supported subscription |
| **Prerequisites** | none: Python, Node.js and Git ship inside the installation |
| **Rights** | no administrator rights needed |
| **Modes** | *Everything on this computer*, *Server only*, *App only* |

**SmartScreen.** The installer is not code-signed, so Windows may warn you. Choose "More
info", then "Run anyway".

**Installation is slow.** It takes 10 to 40 minutes, and the installer has not hung. The
package has about 72,000 files and the antivirus checks each one, which matters more than the
computer's speed.

**Silent install** for administrators:

```powershell
.\AECPilot-0.2.0-win-x64.exe /S /MODE=full /D=C:\AECPilot
```

The modes are `full`, `server` and `client`. `/D=` goes last, without quotes.

**Checking the download.** Compare the installer's hash with `SHA256SUMS.txt` on the release
page:

```powershell
Get-FileHash .\AECPilot-0.2.0-win-x64.exe -Algorithm SHA256
```

## Your data

- **Everything stays in the install folder.** That folder holds the program, the agent runtime
  and a `data` folder with chats, agent memory, settings and schedules. The app writes nothing
  to `AppData` or your user profile.
- **Model keys** are kept encrypted with Windows' own data protection.
- **A project is your folder.** Notes, wiki, tasks and canvases live in it, and the index sits
  in its `.aecpilot` subfolder. Connected source folders are only read.
- **What leaves the machine.**
  - Your chosen model provider receives your questions and the document passages found.
  - With cloud embeddings, the provider also receives document text during indexing.
  - The app checks GitHub for a new version, and loads the skills catalogue when you open that
    tab.
- **Fully local option.** With local embeddings and local dictation, document text and audio
  stay on the machine.
- **Nothing goes to the author.** The app sends none of your documents or data to its author.

## Updating

**With the installer.** When a new version is out, the app shows a notice with a "Download"
button. Close AECPilot, including its tray icon, run the new installer and pick the same
folder. `data` and project indexes are kept.

**From the zip**, for example on a computer where installing from the network is not allowed:

1. Close AECPilot.
2. Unpack the new zip into a **new** folder, for example `C:\AECPilot-0.2`. Do not unpack it
   over the old folder, because files the new version no longer has would stay and get in the
   way.
3. Move the `data` folder from the old folder into the new one.
4. Start `AECPilot.exe` from the new folder and check that your projects and chats are there.
5. Once everything works, delete the old folder and update your shortcuts.

**Uninstalling** removes the program and leaves `data` and your projects. Removing `data` and
project indexes are two separate checkboxes, both off by default.

## How it is built

AECPilot is an Electron app.

- **Window.** Its interface builds on Hermes Desktop.
- **Agent.** It talks to the [Hermes Agent](https://github.com/NousResearch/hermes-agent) core
  (pinned at 0.23.3) through the core's gateway. The core is used as is, not forked.
- **Our own parts.** The project index, the source tools, tasks and canvases are AECPilot's own
  MCP servers, skills and windows.
- **Index.** The pipeline has four parts:
  - pdfium reads the PDF text layer;
  - RapidOCR recognises scans;
  - Docling reads Word and Excel;
  - SQLite holds full-text search and vectors (FTS5, sqlite-vec), and LightRAG holds the
    knowledge graph.
- **Tasks and plans** come from dotpm; canvases use Excalidraw.

The project's documentation is a site in [`docs/`](docs/):

- [what we build](docs/PRODUCT.md);
- [architecture](docs/ARCHITECTURE.md);
- [decisions](docs/decisions/);
- [operations](docs/operations.md);
- [work log](docs/TASKS.md).

## For developers

You need Windows, Node.js with corepack (pnpm), [`uv`](https://docs.astral.sh/uv/) and `git`.

```bash
corepack pnpm install && uv sync && node runtime/setup.mjs
```

`setup.mjs` installs the Hermes Agent core at its pinned version and builds both shipped
runtimes (`runtime/core` and `runtime/mcp`). Details are in [runtime/README.md](runtime/README.md).

| Command | What it does |
|---|---|
| `corepack pnpm dev` | runs the app in development mode |
| `corepack pnpm build` then `corepack pnpm app` | builds and runs the app from the working copy |
| `corepack pnpm test` | unit tests (Vitest and pytest) |
| `corepack pnpm e2e` | end-to-end tests of the window against a mock core |
| `corepack pnpm lint` | linters, type check, formatting and dependency audit |
| `corepack pnpm -C apps/desktop run dist:win` | builds the installer and zip into `apps/desktop/release` (30–60 minutes) |

The rules for AI coding agents working on this repository are in [AGENTS.md](AGENTS.md).

## License

AECPilot is free and open source under the [MIT license](LICENSE.txt): you may use, copy,
modify, distribute and sell it, keeping the copyright notice.

- **Third-party components** keep their own licenses. They are listed in
  `THIRD-PARTY-NOTICES.txt` in the program folder, and the app opens that list from Ctrl+K →
  "Third-party licenses".
- **Notes on AI output and data** are in [NOTICE.txt](NOTICE.txt).
