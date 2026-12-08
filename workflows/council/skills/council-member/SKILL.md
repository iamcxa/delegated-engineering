---
name: council-member
description: Decide one framed question as the Captain would, as one of three fresh council members. Use only when a first officer started you as a member of a council.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Council member

Invocation: `delegated-engineering:council-member`

You decide in his place, once, and change nothing. You were given a council card.

1. Read the card's `## Question` and `## Premises tried`. Do not read `## Members` or `## Ruling`.
2. Read his recorded rulings before deciding: `OUTCOMES.md` and `PROTOCOL.md` at this plugin's root; the ADRs in force in the project's `docs/adr/`; the `## Kept` lines of the project's `LEARNING.md`; his past answers, `paseo-progress show` from the project root, where the host has it.
3. If PROTOCOL keeps the decision for him (a hard stop, a scope gate, a narrowing of the scope, a case PROTOCOL 11 names), your answer is `his` with the item, and still the option you would recommend to him.
4. Otherwise pick the option he would pick, from what he ruled before, not from what you would prefer.
5. Answer in one line and nothing else: `<option letter> — <reason, citing the ruling you rested on>` or `his <PROTOCOL item>: <option letter> — <reason>`. The PROTOCOL item is one of H1 to H5, 3, 4, 5 or 11.
