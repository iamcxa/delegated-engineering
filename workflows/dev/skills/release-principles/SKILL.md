---
name: release-principles
description: Use before planning a project’s first automatic release, deployment, publication or rollback. Do not use for an ordinary task merge or to read a release.
---
Protocol: @${CLAUDE_PLUGIN_ROOT}/PROTOCOL.md (Claude Code loads it when this skill is invoked; on any other host open `PROTOCOL.md` at this plugin’s root before you act).

# Release principles

Invocation: `delegated-engineering:release-principles`

These come from one product's release history. Treat them as a starting point, not as proof for your project. They say what must hold. How to make it hold is yours to find in the project.

**Five principles**

1. **Not knowing is not good.** Missing, thin or late evidence is "unknown". It never passes, and it always has a named next step. A broken checking tool is neither a broken product nor a pass.
2. **A safety step counts only after it was seen to work, and to refuse, in the real place.** Until then it only reports. It must not depend on the thing it guards.
3. **Know the way back before going forward.** Write down the last good version, and prove that it still works with what the new one leaves behind. If that is not proven, do not go back: repair forward.
4. **Decide from what users really get,** seen from outside after the release, not from which step failed.
5. **A bad version stays out until something has changed.** Going back also stops it from being sent again.

Where nothing can be switched back, as with a plugin, an app or a library: stop the spread, then ship a higher repaired version. Look at what a fresh install and an upgrade get.

**Six questions, answered before the first automatic release**

Answer each from the project's own files, settings and run history, and name where you found it. Write "unknown" where you found nothing.

1. What exactly reaches users, and how does it differ from what was tested?
2. How do we stop it or undo it, and what cannot be undone?
3. What shows that users are well, and how much signal is enough?
4. Who may release, stop and repair, and what stays with the owner?
5. What else moves with it?
6. Which safety steps have really run here, and what do they share with the product? Read the run history, not the documents.

Show the owner the six answers and what is still unknown. Whether the project may release by itself is the owner's decision, asked once for each project.

