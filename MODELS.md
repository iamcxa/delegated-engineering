# Models

The one model table for every workflow and for `scripts/council.py`. Ids are as Paseo lists them (`list_models`). Each cell is `<model id> at <reasoning>`. A workflow page that names a model points here and does not copy it.

| Role | Claude | Codex | Gemini (through Antigravity) | First choice | Must differ in family from |
|---|---|---|---|---|---|
| design (first officer's seat) | claude-opus-5-5 at medium | gpt-6.2-astra at xhigh | gemini-pro-orchestrator-argon at high | Claude | build |
| build | claude-fable-5-2 at medium | gpt-6.2-sol at high | gemini-4-hydrogen at high | Codex | design, verify-review |
| verify-review simple | claude-opus-5-5 at medium | gpt-6.2-sol at high | gemini-4-hydrogen at high | Gemini | build |
| verify-review complex | claude-fable-5-2 at medium | gpt-6.2-astra at high | gemini-4-neon at high | Gemini | build |
| council simple | claude-sonnet-5-5 at high | gpt-6.2-sol at high | gemini-4-hydrogen at high | all three | one seat per family |
| council complex | claude-fable-5-2 at medium | gpt-6.2-astra at high | gemini-4-neon at high | all three | one seat per family |

- The first officer's seat may move up to claude-fable-5-2 at medium when the work needs it; watch the cost.
- Each cell is the point of that family nearest the Artificial Analysis cost line (Intelligence Index against cost per task), fetched 2026-12-08.
- When one family's quota is out, the work goes on with the other two: take that role's cell of another family; build and verify-review still differ in family. A council seat whose family is out stays empty and the council sits with two.
- A model the host lists as an Orchestrator can take the first officer's seat.
