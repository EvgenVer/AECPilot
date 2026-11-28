# vendor/dotpm — copied dotpm code

Files here come from [dotpm](https://github.com/dotpm/obsidian-pm) (obsidian-pm, MIT,
`LICENSE` in this folder), the task-management plugin whose task model, YAML format and
Gantt rendering the project's tasks are built on (decision 0025, 2026-11-26).

- Commit copied from: `51e574f64af8f4cb4ef273e520555f264ad9eddf` (2026-10-10).
- Rule (`AGENTS.md` §Project rules, «dotpm copy»): unlike the donor zone, edits are free,
  but every file carries a provenance header — source path, commit, license and the list
  of edits made to it.
- Our own task and canvas code lives in `src/main/workbench/` (the service, the only writer
  of `tasks/`) and `src/renderer/src/aec/workbench/` (the windows).

| File             | From                                                | What it holds                           |
| ---------------- | --------------------------------------------------- | --------------------------------------- |
| `types.ts`       | `packages/core/src/types.ts`                        | the task model, statuses, priorities    |
| `yaml-parser.ts` | `packages/core/src/store/YamlParser.ts`             | frontmatter reading, YAML writing       |
| `yaml-task.ts`   | `YamlSerializer.ts`, `YamlHydrator.ts`, `utils.ts`  | a task ↔ its file                       |
| `scheduler.ts`   | `packages/core/src/store/Scheduler.ts` (+ its test) | moving the tasks waiting on a moved one |

Taking a fix from upstream: read the change in a clone of the repository, copy the changed
function, and add the commit to the file's header.
