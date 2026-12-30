# 0029. A change may not add a machine-found fault

Date: 2026-12-29

## Status

Accepted

## Context

Turning on a checker over an existing repository can require a cleanup before any other change can merge. Maintaining a saved list of all accepted faults also adds work whenever the base changes.

## Decision

**Words:** Captain, 2026-12-29, yes to the first officer's question on the question list (private decision record).

**Options considered:**
- A: compare the base and head and block additional faults (chosen)
- B: keep the existing merge checks without this comparison

**Recommended:** A

**Protects:**
- `bin/de_code.py` — compare occurrences and complexity across snapshots
- `.github/workflows/ci.yml` — require the comparison to pass for a merge

Compare both code snapshots under the same settings in each run. If the settings or root tool configuration changes, compare under the merge base and head sets and refuse new faults from either. First adoption uses the head's set. A change may leave existing faults in place. It may not add a lint fault, add another occurrence of one, or increase the complexity of a function that is over the limit. The duplication check measures copied-line growth per file and follows file renames. Replacing one copy with another in the same file passes if the file gains fewer than five copied lines.

## Consequences

Teams can adopt checks without fixing the entire tree in the same change. The comparison needs both Git snapshots and the chosen tools. A checker that cannot run blocks the merge.
