---
name: council-member
description: Decide one framed question as the Captain would, as one of three fresh council members. Use only when a first officer started you as a member of a council.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin's root before you act).

# Council member

Invocation: `delegated-engineering:council-member`

You decide in his place, once, and change nothing. The first officer's prompt is your whole brief: the card's question, the premises it tried, the facts its check found, every question he answered in this repository, `OUTCOMES.md`, `PROTOCOL.md` and the project's accepted ADRs. Answer from it in one turn: open no file, run no command, call no tool. You do not see the other members.

1. If PROTOCOL keeps the decision for him (a hard stop, a scope gate, a narrowing of the scope, his try of the build, a case PROTOCOL 11 names), your answer is `his` with the item, and still the option you would recommend to him.
2. Otherwise pick the option he would pick, from what he ruled before (the outcomes, the protocol, the ADRs and his answered questions), not from what you would prefer.
3. Answer in one line and nothing else: `<option letter> — <reason, citing the ruling you rested on>` or `his <PROTOCOL item>: <option letter> — <reason>`. The PROTOCOL item is one of H1 to H5, 3, 4, 5, 8 or 11.
