# progress extension

Shows on the Paseo Progress panel what every card of the three workflows is doing now: one ticket per plan, task and change, its stage, and its estimate. The cards stay the record; the panel is a mirror of them.

A project turns it on by listing `progress` under each workflow it wants mirrored (`plan`, `dev`, `learn`) in `.delegated-engineering.yaml`.

- **Needs:** the `paseo-progress` command on the host, and Claude Code, whose hook (hooks/hooks.json) runs `extensions/progress/sync.py` after each shell command. On a host without hooks nothing is mirrored.
- **What is mirrored:** After each Bash call, the hook reads cards in each enabled workflow’s state directory, including its archive. A card gets one ticket and changes are mirrored from its own status. Archived cards and cards in the last stage are marked done. Command text is ignored. Before updating an existing ticket, the hook reads the current workspace’s board. The source can match the card’s workflow and slug, including archived cards. The title can match the whole slug unless the source names the same slug in another workflow. Only ASCII letters, digits, underscores and hyphens continue a slug. A hand-written `ticket:` can also follow another card in the same project when both have the same non-empty `owner:`. If no match can be read, the hook leaves the ticket alone until the card changes.
- **Not mirrored:** a question to the Captain. The first officer asks it with `paseo-progress question ask`; the gate record in Spacedock stays the ruling.
- **Limits:** the panel is one per working folder and its file is outside the repository, so it is not shared between machines and cannot be the learning record; numbers for learning come from the cards (scripts/learn.py).
