---
commissioned-by: spacedock@0.28.0
entity-type: plan
id-style: slug
entity-label: plan
entity-label-plural: plans
trunk: main
extensions: [progress, product-map, anchor]
state: .spacedock-state
generated-from: delegated-engineering@0.8.0
input-carries: ["title"]
input-from: ["person", "learn/proposed"]
output-results: ["PASSED"]
output-hands-back: "the tasks filed in the dev workflow, listed on the plan card by slug"
description: "Take one goal from the Captain's words to a few small tasks that can each be built and accepted alone."
load:
  - file: "${{ plugin }}/PROTOCOL.md"
  - skill: "delegated-engineering:plan"
on:
  workflow_call:
    from:
      - flow: learn
        step: proposed
  workflow_dispatch: {}
inputs:
  title:
    description: "The goal, in one line."
outputs:
  results: ["PASSED"]
  description: "the tasks filed in the dev workflow, listed on the plan card by slug"
stages:
  defaults:
    concurrency: 1
    worktree: false
  states:
    - name: intent
      description: "The first officer restates the request under PROTOCOL 4 and asks until aligned."
      skills: ["delegated-engineering:shape", "delegated-engineering:read-adr"]
      initial: true
    - name: cut
      description: "Cut the goal into the fewest tasks that each ship something he can accept."
      skills:
        - "delegated-engineering:shape"
        - "delegated-engineering:decision-records"
        - skill: "delegated-engineering:design-align"
          if: "a screen, or anything that must be seen to be judged, is involved"
    - name: try
      description: "A fresh worker of another model family runs the guesses; then he is asked one question."
      skills: ["delegated-engineering:try"]
      worktree: true
      fresh: true
      gate: true
      feedback-to: cut
      rounds: 2
      on-limit: ask
    - name: filed
      description: "The approved tasks exist in the dev workflow and the plan is archived."
      terminal: true
      calls: "dev"
      wait: false
      with:
        title: "each filed task, in one line"
      steps:
        - uses: product-map
          if: "extensions.product-map"
          at: before-archive
---
