---
name: number-guards
description: Reserve migration and ADR numbers at build dispatch and check a candidate against its task's reservations and applied migrations.
---

# Number guards

At build dispatch, the first officer fetches the code base and runs the following command once per required kind (`adr` or `migration`). Use the adopted workflow directory in the main checkout and the card in its state checkout. The workflow page supplies `trunk:`, `adr-path:` and `migrations-path:`. For projects with no migrations, declare `migrations-path: none`.

    python3 <package>/scripts/number_guards.py reserve --kind <kind> --workflow-dir <workflow-dir> --repo <repo> --task <card>

Record the printed `Migration: NNNN` or `ADR: NNNN` under `## Number guards` on the live card and commit and push the card before dispatch. Include those lines in the dispatch. Reserve and publish one task at a time. Each task holds one number per kind. Return a task needing a second number to the first officer.

Before deploying a migration to a persistent shared environment, record `Applied at: <environment> <sha>` on the card. Replace it with `Not applied: <environment> <sha> - <evidence>` only when the push failed or the deploy was confirmed not to have run. If nothing was pushed, record `Applied: none as of <sha>` at verify dispatch. Only a task with a migration reservation needs these lines.

At build exit, verify, and on the fetched candidate before merge, run:

    python3 <package>/scripts/number_guards.py check --workflow-dir <workflow-dir> --repo <candidate worktree> --task <card>

Report the exit code. Exit 1 returns findings to build. Exit 2 holds for the first officer to correct the configuration. A POC reserves no migration and changes nothing under the migration directory. Report R6 as a persistent-state boundary crossing.

For a collision, keep the number already on the base or applied to a persistent environment. The other task removes its reservation, reserves again and renumbers before the next build. If renumbering would change an applied migration, hold for the Captain.
