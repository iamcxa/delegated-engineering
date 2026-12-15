---
commissioned-by: spacedock@0.28.0
entity-type: batch
id-style: slug
entity-label: batch
entity-label-plural: batches
input-carries: ["recordings", "photos", "posts"]
input-from: ["person"]
output-hands-back: "核准的稿件，交給另一個發佈流程"
description: "把一場活動的素材寫成各頻道的稿件；發佈是另一個流程。"
load: []
on:
  workflow_dispatch: {}
inputs:
  recordings:
    description: "活動錄音，例如 2 段"
  photos:
    description: "活動照片，例如 40 張"
  posts:
    description: "與會者的貼文，例如 3 則"
outputs:
  description: "核准的稿件，交給另一個發佈流程"
end:
  good: "每一篇稿都有人看過並核准，交給發佈流程（發佈流程還沒做）"
  bad:
    - when: "素材缺"
      at: intake
      exit: line
      resume: intake
    - when: "有人放棄這批"
      at: split
      exit: gate
      resume: target
    - when: "退稿次數用完"
      at: review
      exit: limit
      resume: draft
stages:
  defaults:
    concurrency: 1
    worktree: false
  states:
    - name: intake
      title: "收素材"
      description: "收錄音、照片、與會者貼文，列出有什麼、缺什麼。"
      skills: ["content:intake"]
      initial: true
    - name: target
      title: "定目標"
      description: "定幾篇、哪幾週發、哪些頻道。例：10 篇 X、5 篇 LinkedIn、5 篇部落格。"
      skills: ["content:target"]
    - name: split
      title: "分配題目"
      description: "提出哪個題目放哪個頻道的分法，等人核准。(inferred)"
      skills: ["content:split"]
      gate: true
    - name: draft
      title: "寫初稿"
      description: "照核准的分法，用素材把每一篇寫出一份初稿。"
      skills: ["content:draft"]
    - name: review
      title: "審稿"
      description: "人讀稿；不行就退回寫初稿，次數用完就問人。(inferred)"
      gate: true
      feedback-to: draft
      rounds: 3
      on-limit: ask
    - name: done
      title: "結束"
      description: "這批到此為止；核准的稿件交給另一個發佈流程，那個流程還沒做。(inferred)"
      terminal: true
  transitions:
    - from: intake
      to: target
      label: "素材齊"
    - from: intake
      to: done
      label: "素材缺"
---

# 內容撰寫流程

一批稿件走一次。發佈不在這個流程裡。

## Stages

### `intake`

收這次活動的素材：錄音、照片、與會者貼文。列出收到什麼、缺什麼。缺到寫不了定好的篇數就停在這裡，結束為「素材缺」(inferred)；補齊素材後從這一步重來 (inferred)。

### `target`

定這批要幾篇、哪幾週發、哪些頻道。例子：2 段錄音、40 張照片、3 則與會者貼文，寫成 10 篇 X、5 篇 LinkedIn、5 篇部落格。

### `split`

提出分法：哪個題目適合哪個頻道。人核准才往下 (inferred)；人放棄就結束，之後要做從「定目標」重來 (inferred)。

### `draft`

用素材寫稿，一篇一份初稿。

### `review`

人讀初稿 (inferred)。不行就退回 `draft`。退稿次數用完就停下來問人；次數在本頁前面的 `rounds`，可改 (inferred)。

- **feedback-to:** `draft`: work rejected at `review` goes back here.
- **rounds:** `3`: at most 3 returns; after that `on-limit` applies.
- **on-limit:** `ask`: when the returns are used up, stop and ask before any further return.

### `done`

整批停在這裡 (inferred)。核准的稿件交給發佈流程。發佈流程有自己的頻道串接和金鑰放哪裡的問題，這裡沒做。
