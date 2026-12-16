<!--
PROVENANCE. Adapted from the core's skill `llm-wiki` v2.2.0, `references/typed-graph.md`
(hermes-agent tag v1.0.3, commit 0d1146454c1f98757ec420f14ab480c29dc8367e), MIT license,
(c) Nous Research; see Credits for its own source. Sections kept in their order.

Edits:
 1. The example and relation names are from design documentation; the schema section may be
    called `## Связи` (the default SCHEMA is in Russian).
 2. `source` is our citation path (`<source_id>/<rel_path>#<locator>`), `evidence` a verbatim
    quote that passed `rag_check_quote`.
 3. Pages change only through `wiki_write_page`, after `wiki_edited`; a merge is an ordinary
    update plus Archiving.
 4. The extra lint checks are code: `wiki_lint` runs them when the schema has the section.
 5. Queries read the pages with the file tools or a short `execute_code` script; nothing is
    written but pages, and an answer is filed only on request (SPEC UR6).
 6. Said first: the index has a graph of its own (`rag_overview`, `rag_query`).
-->

# Typed Graph Mode (opt-in)

Read this only when the person explicitly asks for graph-shaped work on the wiki: typed
relations ("what feeds what", "which requirement constrains which system"), multi-hop
questions ("which systems depend on the technical conditions of the water utility"), merging
duplicate pages ("ТП-1" and "Трансформаторная подстанция 1"), or a timeline of events
(editions, approvals). Ordinary ingest, query and lint stay exactly as SKILL.md describes.
Nothing here runs automatically, and a wiki whose `SCHEMA.md` has no `## Связи`
(`## Relations`) section is not in graph mode.

## Ground rules

- **Opt-in per wiki.** Graph mode is on only after the person approves the `## Связи` section
  in `SCHEMA.md`. Never add it on your own initiative.
- **Additive.** Typed relations live in a new optional `relations:` frontmatter field.
  Existing `[[wikilinks]]`, page bodies, tags and thresholds are untouched.
- **Merges and bulk rewrites need approval.** Propose; the person confirms; then apply. An
  erroneous merge silently fuses two subjects' facts and is far worse than a missed one.
- **No retrofit sweeps.** Do not back-fill `relations:` across an existing wiki unless the
  person asks for that scope explicitly (SKILL.md's 10+ pages rule still applies).

## 1. Scope test

The index already holds a graph of entities and relations: `rag_overview` shows it and
`rag_query` searches it. Try it first. Graph mode in the wiki pays off when the relations must
be exact and cited, when questions are multi-hop, or when the same subjects recur across many
documents. If the person's questions are single-page lookups, say so and stop.

## 2. Relations schema

Start from 5-10 **competency questions**: the questions the graph must answer. They are the
spec and the test suite. Then propose this section for `SCHEMA.md`:

```markdown
## Связи
<!-- Graph mode. The From and To columns are page tags from the taxonomy. -->
Вопросы, на которые должен отвечать граф:
- Какие системы питаются от ТП-1 и какими заданиями это подтверждено?

| Связь | От (тег) | К (тег) | Примечание |
|---|---|---|---|
| ПИТАЕТ | building | system | свойство: мощность |
| ОГРАНИЧИВАЕТ | constraint | system | |
| ОТМЕНЯЕТ | task | task | новая редакция задания |

Имя страницы: полное название по документам; остальные формы — в `aliases:`.
События: согласование {документ, дата, кем}
```

Rules:
- Precise verb names (`ПИТАЕТ`, `ОГРАНИЧИВАЕТ`, `ОТМЕНЯЕТ`), never `СВЯЗАНО С`.
- Every relation has a domain and range expressed as existing taxonomy tags. A tag covers its
  narrower ones: `system` accepts a page tagged `system/ЭОМ`.
- Start minimal (10-30 relations). Walk each competency question through the table; a
  question you cannot path through means a missing relation, not a reason to add ten.
- If one relation keeps needing a qualifier (`роль: автор | проверил`), split it in two.
- The canonical-name rule is written here; merging (step 5) enforces it.
- Recurring relations that do not fit go in a list «Кандидаты в связи:» for the person to
  promote later, never forced into a wrong type.

To draft the table from existing content, read 3-5 representative pages or raw sources and
propose relations **with evidence quotes**; the person prunes. Never auto-accept an induced
schema. `SCHEMA.md` is the owner's file: write the section only after the approval.

## 3. Typed relations on pages

On ingest in graph mode, record each relation the source asserts on the subject's page:

```yaml
relations:
  - rel: ПИТАЕТ
    to: "[[Система ЭОМ]]"
    source: tasks/ЭОМ/задание_ред2.pdf#p12
    evidence: "Электроснабжение корпуса выполняется от ТП-1."
    since: 2026-03-14          # optional: the date of the document
    confidence: high
aliases: [Трансформаторная подстанция 1, ТП №1]   # optional, other forms of this name
```

- Extract relations only between pages that exist or meet the Page Thresholds. Relation
  extraction never invents subjects.
- **Domain/range check:** the subject page's tags must include the relation's From tag, the
  target's the To tag. A mismatch is rejected, not stored.
- **Evidence must assert the relation.** Standing in one paragraph is not a relation. No
  evidence quote that passes `rag_check_quote`, no relation.
- Still add the plain `[[wikilink]]` in the body as usual; `relations:` is metadata on top.
- Conflicting facts: keep both with `since`/`source` and follow the Update Policy. Which
  edition is valid is the engineer's decision.

**Events** (an approval, a new edition): only when the schema lists event types. An event is
its own page (`type: entity`, tag `event`, added to the taxonomy first) with typed arguments in
frontmatter (`args: {документ: "[[…]]", дата: …, кем: "[[…]]"}`). Never flatten an event with
several participants into pairs; you lose which date belonged to which document.

## 4. Quality gate

After the first graph-mode ingest (and per new kind of document), sample 50 new relations (all
of them if fewer) and check each against its evidence quote: is the subject real and correctly
tagged, does the sentence actually state the relation? Target 90%+ precision. Below that, fix
how you are extracting (schema definitions, what you read), remove the bad relations, and
re-run; recall improves with later passes, bad precision poisons every query.

## 5. Alias merging

Duplicates are the main reason graphs give confidently wrong answers: a path breaks at "ТП-1"
vs "Трансформаторная подстанция 1". Run this as an explicit operation, not on every ingest.

1. **Block**: group pages by the same type tag plus a cheap key (shared word of the name,
   abbreviation, number, `aliases:` overlap). Compare only within a block. `wiki_lint` already
   lists pages that share an alias.
2. **Match** on layered evidence: names and aliases; compatible attributes (building, axis,
   power); **shared neighbours** (two pages linking to the same three systems are one subject;
   same name, disjoint neighbours are two — "ТП-1" of two sites).
3. **Propose** a merge list to the person: pair, evidence, confidence. Apply only approved
   pairs.
4. **Apply** each merge through `wiki_write_page`: keep the canonical page per the schema rule;
   move content and `relations:` over, union `aliases:` and `sources:`, keep conflicting values
   side by side with sources; record `merged_from: [old name]`; archive the other page
   (SKILL.md, Archiving); rewrite inbound `[[old name]]` links; log
   `## [YYYY-MM-DD] merge | old name → canonical name`.

## 6. Graph queries

For multi-hop questions, walk the `relations:` of the pages (`search_files` with
`file_glob="*.md"` and the pattern `rel:`, or a short read-only `execute_code` script that
builds a throwaway table `subject | rel | object | source | since`). Treat it as derived data:
rebuild per query, never save it as a source of truth.

- Link the question's subjects to pages (names and `aliases:`).
- Retrieve **paths** between them, 1-2 hops; past 2 hops results turn to noise.
- Answer from the path, citing each hop's page and source: "[[ТП-1]] ПИТАЕТ [[Система ЭОМ]]
  [src: tasks/ЭОМ/задание_ред2.pdf#p12](#cite)". File the answer to `queries/` only on request.

## 7. Extra lint checks (graph mode only)

`wiki_lint` runs them when `SCHEMA.md` has the section, and reports them as `relation` and
`merge-candidate`:
- a relation missing `evidence` or `source`, or pointing at a missing page
- a relation name not in the schema table
- tags that violate the From/To columns
- two pages sharing an alias (report, never auto-merge)

## Pitfalls

- Turning graph mode on for a person who asked a single lookup question.
- Writing `relations:` on pages the person did not ask to touch.
- Auto-merging. Merges are always proposed first.
- Vague relation names; they make every later query ambiguous.
- Storing relations without evidence; you can neither audit nor merge them later.

## Credits

The source skill's text was adapted from
[codejunkie99/graph-engineering](https://github.com/codejunkie99/graph-engineering), itself
distilled from Southeast University's graduate Knowledge Graph course
([npubird/KnowledgeGraphCourse](https://github.com/npubird/KnowledgeGraphCourse), Prof. Peng
Wang). Upstream license:

> MIT License
>
> Copyright (c) 2026 codejunkie99
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of this
> software and associated documentation files (the "Software"), to deal in the Software
> without restriction, including without limitation the rights to use, copy, modify, merge,
> publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons
> to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or
> substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED,
> INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR
> PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE
> FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
> OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
> DEALINGS IN THE SOFTWARE.
