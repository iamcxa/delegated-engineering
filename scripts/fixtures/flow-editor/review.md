---
commissioned-by: spacedock@0.28.0
entity-type: review
id-style: slug
entity-label: review
entity-label-plural: reviews
trunk: main
extensions: [progress]
state: .spacedock-state
generated-from: delegated-engineering@0.8.0
input-carries: ["title", "pr"]
input-from: ["dev/review", "person"]
output-results: ["PASSED", "REJECTED"]
output-hands-back: "the pull request reviewed on its head, with one list of findings each disposed of"
description: "One pull request, read until nothing material is left on its head."
load:
  - file: "${{ plugin }}/PROTOCOL.md"
  - skill: "delegated-engineering:review"
on:
  workflow_call:
    from:
      - flow: dev
        step: review
  workflow_dispatch: {}
inputs:
  title:
    description: "The review, in one line."
  pr:
    description: "The pull request under review."
outputs:
  results: ["PASSED", "REJECTED"]
  description: "the pull request reviewed on its head, with one list of findings each disposed of"
stages:
  defaults:
    concurrency: 2
    worktree: false
  states:
    - name: intake
      description: "Pin the head, read fresh from the host, and take in the comments already there."
      initial: true
    - name: review
      description: "A fresh worker of another model family reads the change; every finding gets a disposition."
      skills: ["delegated-engineering:review-diff"]
      fresh: true
    - name: repair
      description: "The findings disposed fix go back to whoever builds."
      calls: "dev"
      wait: false
      with:
        title: "the findings to fix, in one line"
    - name: closed
      description: "Verdict written after the comments are read once more; then merged or left for the Captain."
      terminal: true
  transitions:
    - from: intake
      to: review
      label: the head is pinned
    - from: review
      to: closed
      label: no finding disposed fix or his
    - from: review
      to: repair
      label: a finding disposed fix or his
    - from: repair
      to: intake
      label: a new head
---
