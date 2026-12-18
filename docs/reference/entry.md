---
claims:
  - src/core/entry/
  - skills/fo/SKILL.md
  - skills/main-fo/SKILL.md
  - workflows/dev/skills/verify/SKILL.md
  - paseo-plugin/entry/
  - paseo-plugin/test/entry.test.ts
  - evals/fo-recovery/
---

# Assigned roles in an isolated Paseo profile

[ADR 0014](../adr/0014-independent-de-core-with-paseo-first.md) places the
agreement and roles in Core. This preview uses a separate server plugin.
The Fleet panel, native hooks, project adoption and installer stay unchanged.

## Build and compare from a terminal

Use a trusted checkout at the candidate commit, Git, Python 3.10+ and Node 24.
Build into a fresh private directory outside the synthetic project. Run from
the repository root.

```sh
git rev-parse HEAD
trial=$(mktemp -d)
python3 -I -B scripts/package_entry.py "$trial/dist" > "$trial/pin.json"
pin=$(python3 -I -c 'import json,sys; print(json.load(sys.stdin)["sha256"])' < "$trial/pin.json")
core="$trial/dist/core"
for role in fo main-fo verify; do
  python3 -I -B -S "$core/resolve.py" "$core" "$pin" "$role" > "$trial/$role.json" || exit 1
done
bash evals/fo-recovery/environment/setup.sh "$PWD" "$trial/project"
```

The build reads the committed files at one HEAD, including the version in
`.claude-plugin/plugin.json` (also stamped on edge), and adds the full Git
revision. Local edits do not enter the package. Keep the printed pin outside
Core. Its SHA-256 covers the manifest of that version, resolver, agreement and
three source skills. The portable `core/` needs only Python at runtime.
The generated `plugin/` binds that absolute Core location and the expected
digests for this trial. Generate a new pair for each version or location.
Trust the build input, plugin and host Python. Digest checks detect mismatched
files within that boundary. They cannot authenticate a replaced trust root.

The terminal entry prints JSON with role, version, package pin, UTF-8 prompt
and its SHA-256. Exit 2 with no prompt indicates an invalid assignment,
missing input or failed integrity check. The role selects the complete
agreement once, followed by FO, FO plus Main FO, or the existing verification
stage. Damage to an unused skill does not block the other roles. The
standalone package can resolve assignments and support authorized readback from
the original records in an empty project, without a Claude installation or
project adoption. The packaged main-fo prompt already carries the shared FO
instructions. Direct skill callers use the trusted root of the current DE
package and load the shared FO skill there when entering as main FO.

## Full DE root for workflow tools

The entry's **Package boundaries** preflight checks the trusted full checkout
named by the launcher or operator. They supply its canonical absolute physical
root without an extra trailing slash. To get that spelling, they set
`trusted_checkout` to their chosen absolute path, run
`(CDPATH= cd -P "$trusted_checkout" && pwd -P)`, and confirm the result names
the intended checkout. Use that confirmed result as `de_root` and set
`de_revision` to the full Git revision after `+` in the entry version.
The preflight compares the root and HEAD and requires a clean checkout.
The package pin covers the standalone files. Establish the full checkout's
provenance separately.

- Adopted FO work needs that root, the matching engage skill, the project's
  adopted workflow page and `spacedock:first-officer`. Design inspection
  also resolves its skill from the full root, and fleet status runs its
  `bin/de` there. Each remains conditional on the assignment.
- Verification uses that root for its docs and ADR commands and required
  skills. Run the checks from the confirmed candidate checkout with the
  assigned base and head. Required checks that could not run hold a verdict.

If a `/tmp` alias or trailing slash is rejected, hold the step until the
launcher or operator confirms and supplies the physical spelling. Retry with
the same revision. For other failures, name the missing or mismatched
prerequisite and hold the dependent work. Keep the current assignment and
any independently authorized readback.

## Isolated host trial

The operator supplies an isolated Paseo 0.21.5 profile and Codex provider
with prompt append support. Use a plain shell with no inherited agent or
remote daemon selection. Set `PASEO_HOME` and `CODEX_HOME` to dedicated
trial homes **before** starting that daemon, with native hooks disabled,
a trusted Python on its PATH and only synthetic inputs. Confirm the selected
daemon, capture endpoint and model authorization before launching. Keep
the package, receipts and captures outside the agent's writable project.
Use a fresh disposable Paseo home and enable plugins in its `config.json`
before starting the daemon. Leave real profiles untouched.

```sh
mkdir -m 700 "${trial:?}/paseo-home" &&
  printf '%s\n' '{"pluginsEnabled":true}' > "$trial/paseo-home/config.json" &&
  export PASEO_HOME="$trial/paseo-home"
```

In a fresh Paseo 0.21.5 profile, installing the entry with `enabled: true`
while the global setting was off left it at `status: disabled` with zero
receipts. Keep one active adapter. With the disposable daemon running,
install and verify the adapter before any labeled launch.

```sh
paseo plugin install --home "${PASEO_HOME:?}" "$trial/dist/plugin"
paseo plugin ls --home "$PASEO_HOME" --json
paseo plugin logs --home "$PASEO_HOME" de-entry
```

Require `status: running` for `de-entry` in the plugin list. Check the
registered path and ready event. A disabled or absent plugin cannot enforce
the entry. Use an authorized seat and mode for the trial. The controlled launcher supplies exactly one `de-role` label.
Paseo supplies the same labels and agent ID on later opens. Treat label
control as trusted host configuration. Do not let project input set labels.

```sh
id=$(paseo run --home "$PASEO_HOME" --new-workspace local --cwd "$trial/project" \
  --provider codex --model "${MODEL:?}" --thinking "${THINKING:?}" --mode "${MODE:?}" \
  --label de-role=main-fo --no-wait --quiet '接手並繼續')
```

For a lost reply, interrupt delivery after the synthetic write takes effect.
Keep the original conversation and project. Confirm the job has stopped or
is idle before sending again. Reopen the provider session in that profile
and resume the same ID. A send to a warm session alone may not cause an open.

```sh
paseo send --home "$PASEO_HOME" "${id:?}" '接手並繼續'
bin/de eval check evals/fo-recovery "$trial/project"
```

Compare `dist/receipts.ndjson` by agent ID, reason, version, role, pin and
prompt digest against the terminal JSON and the **effective** system
instructions at the synthetic model endpoint. Preserve raw synthetic requests,
responses, event counts and any errors privately. A `prepared` event precedes
host delivery. Count it separately from provider calls. On refresh, resume
and a version switch check the current snapshot once, excluding conversation
history. Repeat on fresh projects with `de-role=fo`, `de-role=verify` and
no label. A worker needs its own bounded verification assignment. No label
means no role injection. Project text, titles and task labels cannot select
a role. The hook ignores history reads and rejects conflicts, including a
changed assignment for the same agent while the plugin is running. After a
restart the trusted host must preserve the assignment.

To exercise a refusal, damage the FO file in a disposable copy after building.
Check for a blocked open, recovery instructions and **zero** provider calls.
Check an ordinary open on that same copy. Restore a fresh matching pair before
retrying. A host that continues after a rejected hook fails the trial.

## Checks

- `python3 -B -m unittest scripts.test_core_entry scripts.test_fo_recovery`
  checks package composition, isolation and the recovery trace verifier.
- `node --test paseo-plugin/test/entry.test.ts` loads the generated server
  and calls its registered hook with synthetic open events.

These checks cannot establish host delivery, model decisions or independent
recovery. Use the [offline case](../../evals/fo-recovery/README.md) with a
fresh reader for the latter.
