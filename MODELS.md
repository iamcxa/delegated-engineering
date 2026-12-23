# Models

Every seat, at `cost: standard` and `cost: low`, is dispatched in Paseo permission mode `auto`.

Family order: Codex, Claude, Gemini. New work takes the first; checking takes the first family that differs from the previous step's. A first officer takes Claude first, then Codex, then Gemini.

| Seat | Codex | Claude | Gemini |
|---|---|---|---|
| normal simple | gpt-6.1-terra at medium | claude-sonnet-5-6 at medium | gemini-4-hydrogen at medium |
| normal medium | gpt-6.2-sol at high | claude-sonnet-5-6 at medium | gemini-4-neon at medium |
| normal complex | gpt-6.3-astra at high | claude-opus-5-6 at high | gemini-4-neon at high |
| special simple | = normal medium | = normal medium | = normal medium |
| special medium | = normal complex | = normal complex | = normal complex |
| special complex | gpt-6.3-astra at xhigh | claude-opus-5-6 at max | gemini-4-neon at xhigh |
| first officer | gpt-6.3-astra at medium | claude-sonnet-5-6 at high | gemini-pro-orchestrator-argon at high |
| special first officer | gpt-6.3-astra at medium | claude-opus-5-6 at medium | gemini-pro-orchestrator-argon at high |

Source: [Artificial Analysis Intelligence Index v5.1](https://artificialanalysis.ai/models), cost per task, fetched 2026-12-22. Every measured cell is on its family's cost-efficiency (Pareto) line except Astra medium, which is near the line (Sol max scores 0.13 more at $0.06 less per task, while Astra medium has stronger Terminal-Bench and FrontierCode results). Sonnet high is the reasoning seen working as a first officer; per task it costs $1.42 against $1.62 for Opus medium. Argon is unlisted.

## Special roles

A first officer that runs one piece of work takes the `first officer` row. The main first officer, who coordinates the others, and the first officer of an exceptionally complex piece of work take `special first officer`; pass `--special`.

A seat is special when it judges or advises on work it did not produce and its answer decides something for others: council member, design director, an independent assurance reviewer on a contested or hard-to-reverse claim. Verify, review and the learning-entry reviewer are normal checking seats; plan try, build, test, learn and nightly workers are normal new work.
Level: by the question judged — simple (one fact or one file), medium (one task's decision), complex (across components, irreversible, or still contested after a rejected round).
Family: council seats one per family at that level; any other special seat takes the order's first family that differs from the author of the work it judges.

Tried: Paseo `list_models` (2026-12-22) lists every measured cell's model and reasoning option. The previous listing (2026-12-15) recorded that `gemini-pro-orchestrator-argon` has no reasoning options; Argon is no longer listed by Paseo, so that first-officer cell cannot be dispatched today. Codex models default to `xhigh` when no reasoning is passed, so every dispatch must pass the cell's reasoning.


- Use `simple` for a version string or one line of text and `complex` for work across components or code the worker has not seen. The scope's `Models:` line names the level. Use `medium` when it names none.
- The first build of a `complex` task runs at `complex`. A later small fix round on that task is dispatched one level down, at `medium`, under the same family rules.
- The council starts with one seat per family in the special row for its question's level. For a seat that cannot run, replace it with an available cell from the other council row at that cell's reasoning, from a different family than the out seat and a model not already sitting. If no eligible cell can answer, leave that seat out.
- When a family's quota is out, use another family's cell on the same level without putting build and verify or review in the same family. For verify or review, pass `--after` for the previous family and `--family` for the replacement; the two must differ.
- Set `cost: low` in the project's `.delegated-engineering.yaml` to step every worker seat except verify down one row, using that row's reasoning. The first officer keeps its row at every level. The default is `standard`. Use the original level even with `--small-fix`: a later small build or test fix on a complex task and low cost together still give one step. Simple stays simple. Medium and complex builds and tests stay at least medium.
- When Claude's quota is out, use the Codex cell on the same level. If Codex built the work being verified or reviewed, use the Gemini cell on that level to keep the checking family different. A council seat follows the council rule above instead.
