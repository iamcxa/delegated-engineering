# Models

Family order: Codex, Claude, Gemini. New work takes the first; checking takes the first family that differs from the previous step's.

| Seat | Codex | Claude | Gemini |
|---|---|---|---|
| normal simple | gpt-6.1-terra at medium | claude-haiku-5-5 at high | gemini-4-hydrogen at medium |
| normal medium | gpt-6.2-sol at high | claude-sonnet-5-5 at medium | gemini-4-neon at medium |
| normal complex | gpt-6.3-astra at high | claude-fable-5-2 at medium | gemini-4-neon at high |
| special simple | = normal medium | = normal medium | = normal medium |
| special medium | = normal complex | = normal complex | = normal complex |
| special complex | gpt-6.3-astra at xhigh | claude-fable-5-2 at high | gemini-4-neon at xhigh |
| first officer | gpt-6.3-astra at medium | claude-opus-5-5 at medium (preferred), claude-fable-5-2 at medium | gemini-pro-orchestrator-argon at high |

Source: Artificial Analysis Intelligence Index v5.0.2, cost per task, fetched 2026-12-15. Every cell except Argon (not listed) is on its family's line.

## Special roles

A seat is special when it judges or advises on work it did not produce and its answer decides something for others: council member, design director, an independent assurance reviewer on a contested or hard-to-reverse claim. Verify, review and the learning-entry reviewer are normal checking seats; plan try, build, test, learn and nightly workers are normal new work.
Level: by the question judged — simple (one fact or one file), medium (one task's decision), complex (across components, irreversible, or still contested after a rejected round).
Family: council seats one per family at that level; any other special seat takes the order's first family that differs from the author of the work it judges.

Tried: Paseo `list_models` (2026-12-15) lists every table cell's model with that reasoning option, except that `gemini-pro-orchestrator-argon` has no reasoning options at all, so its first-officer cell is the model with no reasoning setting. Codex models default to `xhigh` when no reasoning is passed, so every dispatch must pass the cell's reasoning.


- Set `cost: low` in the project's `.delegated-engineering.yaml` to step every worker seat except verify down one row, using that row's reasoning. The first officer retains the first officer row at every level. The default is `standard`. Use the original level even with `--small-fix`: a later small build or test fix on a complex task and low cost together still give one step. Simple stays simple. Medium and complex builds and tests stay at least medium.
- When Claude's quota is out, dispatch the `claude-sonnet-5-5` cell and the first officer's `claude-opus-5-5` seat through Paseo provider `antigravity` with the same model IDs. Both still count as Claude for family rules. The `claude-haiku-5-5` and `claude-fable-5-2` cells have no Antigravity route.
