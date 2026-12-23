# Review instructions

The worst failure in this project: the engineer gets a wrong value, or a quotation the source
does not contain, and it looks confirmed. Equally bad: a document, a key or a chat leaves the
computer without the person's consent. Both are always Important.

- A claim about behaviour needs a file and a line as evidence.
- If a problem is part of a pattern, name every place.
- A path or a consent that comes from the agent or from the window is not trusted: the check
  belongs in the MCP tool or in the main process (`docs/THREAT_MODEL.md`).
- When quotations, the index or the answers change, check that an unknown value still gives a
  refusal and that text inside a document is not followed as an instruction.
- When the start of the core changes, check that no process stays behind and that the
  owner's profile is not written to.
- In the donor zone check the provenance header and the six allowed edits, not the style.
- Skip generated files, lock files and what lint or the tests already check.
- Risks listed as accepted in `docs/THREAT_MODEL.md` are decided; report one only when the
  change makes it worse.
- Style and naming are a Nit. Report five at most. Errors and technical debt have no limit.
