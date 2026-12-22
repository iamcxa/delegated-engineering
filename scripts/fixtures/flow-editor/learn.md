---
commissioned-by: spacedock@0.28.0
entity-type: change
id-style: slug
entity-label: change
entity-label-plural: changes
trunk: main
extensions: [progress]
state: .spacedock-state
generated-from: delegated-engineering@0.8.0
input-carries: ["title", "rests_on", "expects"]
input-from: ["person", "outside: nightly pass"]
output-results: ["PASSED", "REJECTED"]
output-hands-back: "the change kept or reverted, with one line under Kept or Reverted of LEARNING.md, or a declined proposal archived with its ruling"
description: "One smallest change of how the work is done, ended kept or reverted on a number."
load:
  - file: "${{ plugin }}/PROTOCOL.md"
  - skill: "delegated-engineering:learn"
on:
  workflow_dispatch: {}
  schedule:
    - name: "nightly pass"
      cron: "0 1 * * *"
inputs:
  title:
    description: "The change, in one line."
  rests_on:
    description: "The LEARNING.md entries or cards it starts from."
  expects:
    description: "One number and its direction."
outputs:
  results: ["PASSED", "REJECTED"]
  description: "the change kept or reverted, with one line under Kept or Reverted of LEARNING.md, or a declined proposal archived with its ruling"
stages:
  defaults:
    concurrency: 1
    worktree: false
  states:
    - name: proposed
      description: "The council rules on the change, or he does when it touches what PROTOCOL keeps his."
      initial: true
      gate: true
      calls: "council"
      wait: true
      on-result: ["ruled=next", "his=next", "unavailable=next"]
      with:
        title: "the change's title"
        asked_by: "learn/<slug> of this change"
    - name: trial
      description: "The change is in force and tasks run under it."
    - name: closed
      description: "Kept or reverted on the expected number; a revert is a development task."
      terminal: true
      calls: "dev"
      wait: false
      with:
        title: "the revert, in one line"
---
