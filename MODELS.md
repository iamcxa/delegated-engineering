# Models

The one model table for build, verify, review and `scripts/council.py`. Each cell is `<model id> at <reasoning>` as Paseo lists them (`list_models`). Workflow pages refer to a level, not a copy of its cells.

Every seat, at `cost: standard` and `cost: low`, is dispatched in Paseo permission mode `auto`.

| Level | Claude | Codex | Gemini (through Antigravity) |
|---|---|---|---|
| simple | claude-haiku-5-5 at medium | gpt-6-luna at medium | gemini-4-hydrogen at medium |
| medium | claude-sonnet-5-5 at medium | gpt-6.2-sol at high | gemini-4-neon at medium |
| complex | claude-fable-5-2 at medium | gpt-6.3-astra at high | gemini-4-neon at high |

- Use `simple` for a version string or one line of text and `complex` for work across components or code the worker has not seen. The scope's `Models:` line names the level. Use `medium` when it names none.
- Dispatch the build on Codex first, in a different family from the first officer. Verify and review prefer Gemini and must differ in family from the build.
- The first build of a `complex` task runs at `complex`. A later small fix round on that task is dispatched one level down, at `medium`, under the same family rules.
- Set `cost: low` in the project's `.delegated-engineering.yaml` to step every worker seat except verify down one row, using that row's reasoning. The first officer retains the seat in the note below at every level. The default is `standard`. Use the original level even with `--small-fix`: a later small build or test fix on a complex task and low cost together still give one step. Simple stays simple. Medium and complex builds and tests stay at least medium.
- At `medium`, dispatch a Codex build whose scope fixes the behaviour (pure implementation or writing tests) on `gpt-6.1-terra at medium`. Verify, review, and loosely scoped work stay on the medium row’s Codex cell. Artificial Analysis lists GPT-6.1 Terra (fetched 2026-12-08) but shows no point per reasoning level; medium is the level tried on two same-brief builds on 2026-12-08.
- The first officer's seat prefers Claude (`claude-opus-5-5 at medium`). Its other seats are `gpt-6.3-astra at xhigh` and `gemini-pro-orchestrator-argon at high`. A model the host lists as an Orchestrator can take the seat. The first officer may move up to `claude-fable-5-2 at medium` when the work needs it.
- The council starts with one seat per family, using the `medium` row for a simple question and the `complex` row for a complex question. For a seat that cannot run, try its Claude route below if applicable; otherwise replace it with an available cell from the other council row at that cell's reasoning, from a different family than the out seat and a model not already sitting. If no eligible cell can answer, leave that seat out.
- When a family's quota is out, use another family's cell on the same level without putting build and verify or review in the same family.
- When Claude's quota is out, dispatch the `claude-sonnet-5-5` cell and the first officer's `claude-opus-5-5` seat through Paseo provider `antigravity` with the same model IDs. Both still count as Claude for family rules. The `claude-haiku-5-5` and `claude-fable-5-2` cells have no Antigravity route.
- Worker cells were checked at their stated reasoning against the [Artificial Analysis Intelligence Index versus cost per task](https://artificialanalysis.ai/models) line, fetched 2026-12-08.
