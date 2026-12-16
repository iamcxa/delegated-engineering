---
name: shape
description: Ask about what to build and shape a plan's signing package. Use within the intent, cut and try stages of planning.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

Changed from [Anthropic's product-brainstorming skill](https://github.com/anthropics/knowledge-work-plugins/blob/a518709449b0a32276af38c9b2a2f38c3219f5bc/product-management/skills/product-brainstorming/SKILL.md). Licensed under the Apache License, Version 2.0. See [LICENSE](LICENSE).

# Shape

Invocation: `delegated-engineering:shape`

Ask as many questions about what to build as alignment needs. Show the cheapest thing that can be judged, ask again, and step back when it shows a wrong turn. Keep only what fills the signing package. This skill does not ask a process question. The plan’s one process question is the signing package at `try`. Keep his wireframe and mock-up approvals at `cut`. After two failed `try` rounds, ask him whether to narrow or drop the plan. Hard stops, narrowing (PROTOCOL 5) and the three cases of PROTOCOL 11 still need his first-hand word.

## Shape Up pitch

Use this as the skeleton of the signing package.

- **Problem:** the situation and what needs to change.
- **Appetite:** how much time or effort is worth spending.
- **Solution:** what is built and how. For anything he sees, align it with `delegated-engineering:design-align`.
- **Rabbit holes:** what could derail the work.
- **No-gos:** what the work leaves out.

## Jobs-to-be-Done (JTBD)

Think from the user's job, not from features or demographics.

**Structure**: "When [situation], I want to [motivation] so I can [expected outcome]."

**Tips:**
- The job is stable even when solutions change. People have been "hiring" solutions to share updates with colleagues for decades — memos, email, Slack, shared docs.
- Functional jobs (get something done) are easier to identify. Emotional jobs (feel confident, look competent) and social jobs (be seen as a leader) are often more powerful.
- Ask "What did they fire to hire your product?" — this reveals the real competitive set.

## The Mom Test

Ask about what happened, never "would you want". Ask about the last time, what he did, where he got stuck, and what the workaround cost. Use the answer to sharpen the intent and problem, not as a vote for a proposed solution.

## Opportunity Solution Trees

Map the path from outcome to experiment.

```
Desired Outcome
├── Opportunity A (user need / pain point)
│   ├── Solution A1
│   │   ├── Experiment: ...
│   │   └── Experiment: ...
│   └── Solution A2
│       └── Experiment: ...
├── Opportunity B
│   ├── Solution B1
│   └── Solution B2
└── Opportunity C
    └── Solution C1
```

**Tips:**
- Opportunities come from research, not imagination. Every opportunity should trace back to evidence.
- Compare solutions for the opportunity, then keep one task per context, as the plan's `cut` rule says.
- Find the cheapest way to test before building. Update the tree as you learn.

## Assumption Testing

Use when the cut names contracts that have not been tried. Find the weak points before investing in execution.

**What to do:**
- List every assumption the idea depends on — stated and unstated
- For each assumption, ask: "How confident are we? What evidence do we have? What would disprove this?"
- Identify the riskiest assumption — the one that, if wrong, kills the idea entirely
- Suggest the cheapest way to test the riskiest assumption before building anything
- At `try`, run the least certain guess first; keep the command, result and date with the contract. A failure is not a `Tried:` line.

## What each method fills

- **Jobs-to-be-Done:** intent and the pitch's problem, from the situation and the result he wants.
- **The Mom Test:** the examples and evidence behind intent and problem.
- **Shape Up pitch:** problem, appetite, solution, rabbit holes and no-gos.
- **Opportunity solution trees:** the tasks and the result each delivers.
- **Assumption testing:** the `Tried:` evidence and the answers that depend on it in the plan-signing `## PR FAQ`. Use the evidence to explain what could go wrong and what could be undone, within the three to five short answers. Group related consequences and keep every material cost, risk and limit on authority visible.
