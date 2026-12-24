---
commissioned-by: spacedock@0.28.0
entity-type: task
id-style: slug
entity-label: task
entity-label-plural: tasks
trunk: main
adr-path: docs/adr
migrations-path: none
extensions: [progress, anchor]
state: .spacedock-state
generated-from: delegated-engineering@0.8.0
input-carries: ["title"]
input-from: ["plan/filed", "learn/closed", "learn/proposed", "review/repair", "person"]
output-results: ["PASSED"]
output-hands-back: "the change merged on the trunk, with its entry in LEARNING.md"
description: "One outcome he can accept. He decides once, on the scope; the mechanism carries it to the merge."
load:
  - file: "${{ plugin }}/PROTOCOL.md"
  - skill: "delegated-engineering:dev"
on:
  workflow_call:
    from:
      - flow: plan
        step: filed
      - flow: learn
        step: closed
      - flow: learn
        step: proposed
      - flow: review
        step: repair
  workflow_dispatch: {}
inputs:
  title:
    description: "The task, in one line."
outputs:
  results: ["PASSED"]
  description: "the change merged on the trunk, with its entry in LEARNING.md"
stages:
  defaults:
    concurrency: 2
    worktree: false
  states:
    - name: scope
      description: "The first officer states the task and its proof, and he confirms it."
      skills:
        - "delegated-engineering:decision-records"
        - skill: "delegated-engineering:design-align"
          if: "a ui task with no design he said yes to"
      initial: true
      gate: true
    - name: build
      description: "A worker builds the outcome in its own worktree and opens a Draft pull request."
      skills:
        - "delegated-engineering:build"
        - skill: "delegated-engineering:number-guards"
          if: "the task adds a migration or an ADR"
      worktree: true
      steps:
        - uses: roborev
          if: "extensions.roborev"
          at: before-report
    - name: verify
      description: "A fresh worker of another model family checks the exact head against the scope."
      skills:
        - "delegated-engineering:verify"
        - skill: "delegated-engineering:design-director"
          if: "the scope has a Design line"
      worktree: true
      fresh: true
      feedback-to: build
      rounds: 2
      on-limit: rethink
    - name: review
      description: "A review of the pull request; findings to fix return to build. Then it is merged."
      skills: ["delegated-engineering:review"]
      calls: "review"
      wait: true
      on-result: ["PASSED=next", "REJECTED=build"]
      results: ["PASSED", "REJECTED"]
      with:
        title: "the task's title"
        pr: "the task's pull request"
    - name: learn
      description: "A fresh worker appends the task's entry to LEARNING.md."
      skills: ["delegated-engineering:learn"]
      fresh: true
    - name: done
      description: "Closed with merge guard; scratch and agents are cleaned up."
      terminal: true
---
