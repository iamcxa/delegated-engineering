---
commissioned-by: spacedock@0.28.0
entity-type: council
id-style: slug
entity-label: council
entity-label-plural: councils
trunk: main
state: .spacedock-state
generated-from: delegated-engineering@0.8.0
input-carries: ["title", "asked_by"]
input-from: ["any"]
output-results: ["ruled", "his", "unavailable"]
output-hands-back: "the ruling, or the question put to him, with where the decision went"
description: "One question the first officer would put to the Captain, decided in his place or handed to him."
load:
  - file: "${{ plugin }}/PROTOCOL.md"
  - skill: "delegated-engineering:council"
on:
  workflow_call:
    from:
      - any
inputs:
  title:
    description: "The question in one line."
  asked_by:
    description: "The task, review, plan or learn/<slug> change it came from."
outputs:
  results: ["ruled", "his", "unavailable"]
  description: "the ruling, or the question put to him, with where the decision went"
stages:
  defaults:
    concurrency: 2
    worktree: false
  states:
    - name: frame
      description: "The first officer writes the question, its premises and the classifier fields."
      initial: true
    - name: check
      description: "A script runs the premises again; a contradicted one sends the card back to frame."
    - name: deliberate
      description: "Three fresh members, one per model family, each answer without seeing the others."
      skills: ["delegated-engineering:council-member"]
      fresh: true
    - name: rule
      description: "The tally decides; the first officer acts on it or asks him."
    - name: done
      description: "Terminal."
      terminal: true
---
