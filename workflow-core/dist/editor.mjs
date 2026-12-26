// workflow-core/editor/icons.mjs
var icons = {
  "log-in": '<path d="m10 17 5-5-5-5" /><path d="M15 12H3" /><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />',
  "play": '<path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z" />',
  "flag": '<path d="M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528" />',
  "ellipsis": '<circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /><circle cx="5" cy="12" r="1" />',
  "x": '<path d="M18 6 6 18" /><path d="m6 6 12 12" />',
  "puzzle": '<path d="M15.39 4.39a1 1 0 0 0 1.68-.474 2.5 2.5 0 1 1 3.014 3.015 1 1 0 0 0-.474 1.68l1.683 1.682a2.414 2.414 0 0 1 0 3.414L19.61 15.39a1 1 0 0 1-1.68-.474 2.5 2.5 0 1 0-3.014 3.015 1 1 0 0 1 .474 1.68l-1.683 1.682a2.414 2.414 0 0 1-3.414 0L8.61 19.61a1 1 0 0 0-1.68.474 2.5 2.5 0 1 1-3.014-3.015 1 1 0 0 0 .474-1.68l-1.683-1.682a2.414 2.414 0 0 1 0-3.414L4.39 8.61a1 1 0 0 1 1.68.474 2.5 2.5 0 1 0 3.014-3.015 1 1 0 0 1-.474-1.68l1.683-1.682a2.414 2.414 0 0 1 3.414 0z" />',
  "file-text": '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" /><path d="M14 2v5a1 1 0 0 0 1 1h5" /><path d="M10 9H8" /><path d="M16 13H8" /><path d="M16 17H8" />',
  "user-round": '<circle cx="12" cy="8" r="5" /><path d="M20 21a8 8 0 0 0-16 0" />',
  "workflow": '<rect width="8" height="8" x="3" y="3" rx="2" /><path d="M7 11v4a2 2 0 0 0 2 2h4" /><rect width="8" height="8" x="13" y="13" rx="2" />',
  "circle-check": '<circle cx="12" cy="12" r="10" /><path d="m16 9-5.5 5.5L8 12" />',
  "circle-help": '<circle cx="12" cy="12" r="10" /><path d="M9 9.5a3 2.5 0 0 1 6 0c0 2-2 2-3 3.5" /><path d="M12 17h.01" />',
  "undo-2": '<path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11" />',
  "arrow-right": '<path d="M5 12h14" /><path d="m12 5 7 7-7 7" />',
  "funnel": '<path d="M10 20a1 1 0 0 0 .553.895l2 1A1 1 0 0 0 14 21v-7a2 2 0 0 1 .517-1.341L21.74 4.67A1 1 0 0 0 21 3H3a1 1 0 0 0-.742 1.67l7.225 7.989A2 2 0 0 1 10 14z" />',
  "plus": '<path d="M5 12h14" /><path d="M12 5v14" />',
  "chevron-down": '<path d="m6 9 6 6 6-6" />',
  "search": '<path d="m21 21-4.34-4.34" /><circle cx="11" cy="11" r="8" />',
  "hand": '<path d="M18 11V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2" /><path d="M14 10V4a2 2 0 0 0-2-2 2 2 0 0 0-2 2v2" /><path d="M10 10.5V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2v8" /><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />',
  "chevron-left": '<path d="m15 18-6-6 6-6" />',
  "chevron-right": '<path d="m9 18 6-6-6-6" />',
  "package-open": '<path d="M12 22v-9" /><path d="M15.17 2.21a1.67 1.67 0 0 1 1.63 0L21 4.57a1.93 1.93 0 0 1 0 3.36L8.82 14.79a1.66 1.66 0 0 1-1.64 0L3 12.43a1.93 1.93 0 0 1 0-3.36z" /><path d="M20 13v3.87a2.06 2.06 0 0 1-1.11 1.83l-6 3.08a1.93 1.93 0 0 1-1.78 0l-6-3.08A2.06 2.06 0 0 1 4 16.87V13" /><path d="M21 12.43a1.93 1.93 0 0 0 0-3.36L8.83 2.2a1.64 1.64 0 0 0-1.63 0L3 4.57a1.93 1.93 0 0 0 0 3.36l12.18 6.86a1.64 1.64 0 0 0 1.63 0z" />',
  "package-check": '<path d="M12 22V12" /><path d="m16 17 2 2 4-4" /><path d="M21 11.127V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.729l7 4a2 2 0 0 0 2 .001l1.32-.753" /><path d="M3.29 7 12 12l8.71-5" /><path d="m7.5 4.27 8.997 5.148" />',
  "pencil": '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" /><path d="m15 5 4 4" />',
  "circle-x": '<circle cx="12" cy="12" r="10" /><path d="m15 9-6 6" /><path d="m9 9 6 6" />'
};
function icon(name2) {
  return `<svg aria-hidden="true" class="step-icon icon-${name2}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icons[name2]}</svg>`;
}

// workflow-core/editor/standard.mjs
var standard = ["Inputs", "Outputs", "Good", "Bad"];
function splitStandard(text) {
  const blocks2 = [];
  let fence, current;
  for (const line of text.match(/[^\n]*\n|[^\n]+$/g) ?? []) {
    const marker = line.match(/^\s*(`{3,}|~{3,})/)?.[1];
    const item = !fence && line.match(/^- \*\*([^*:]+):?\*\*:?[\t ]*/);
    if (item || !current || current.label && !fence && /^\S/.test(line)) {
      current = { label: item?.[1] ?? "", prefix: item?.[0] ?? "", raw: "" };
      blocks2.push(current);
    }
    current.raw += line;
    if (marker && !fence) fence = marker;
    else if (marker?.startsWith(fence) && marker === line.trim()) fence = void 0;
  }
  const seen = /* @__PURE__ */ new Set();
  for (const [index, block] of blocks2.entries()) {
    const { label, prefix, raw } = block;
    block.key = standard.includes(label) && !seen.has(label) ? label : "body" + index;
    seen.add(label);
    const body = raw.slice(prefix.length);
    block.value = body.trim();
    block.before = prefix + body.slice(0, body.length - body.trimStart().length);
    block.after = body.slice(body.trimEnd().length);
  }
  const rows = standard.map((key) => blocks2.find((b) => b.key === key) ?? { key, label: key, value: "" });
  const rest2 = blocks2.filter((b) => !standard.includes(b.key) && (b.value || b.label));
  if (!rest2.some((b) => !b.label)) rest2.unshift({ key: "intro", label: "", value: "" });
  return { text, blocks: blocks2, rows: [...rows, ...rest2] };
}
function joinStandard({ text, blocks: blocks2, rows }, changes = {}) {
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  function formatItem(prefix, value2) {
    const before = /^ {0,3}(`{3,}|~{3,})/.test(value2) ? prefix.trimEnd() + "\n" : prefix + (/\s$/.test(prefix) ? "" : " ");
    return (before + value2).replace(/\r?\n(?=\S)/g, "\n  ").replace(/\r?\n/g, newline);
  }
  const parts2 = blocks2.map((b) => {
    const value2 = changes[b.key];
    if (value2 === null) return b.after.includes(newline + newline) ? newline : "";
    if (value2 === void 0 || value2 === b.value) return b.raw;
    const prefix = b.value ? b.before : b.prefix;
    return (b.label ? formatItem(prefix, value2) : prefix + value2.replace(/\r?\n/g, newline)) + b.after;
  });
  const inserted = /* @__PURE__ */ new Map();
  for (const [i, row] of rows.slice(0, 4).entries()) {
    const value2 = changes[row.key];
    if (row.raw || value2 == null || value2 && !value2.trim()) continue;
    const next = blocks2.findIndex((b) => standard.indexOf(b.key) > i);
    const last = blocks2.findLastIndex((b) => standard.includes(b.key));
    const firstLabel = blocks2.findIndex((b) => b.label);
    const at = next >= 0 ? next : last >= 0 ? last + 1 : firstLabel >= 0 ? firstLabel : blocks2.length;
    const item = formatItem("- **" + row.key + ":**", value2);
    if (at === blocks2.length) parts2.push((parts2.join("") && !parts2.at(-1).endsWith("\n") ? newline : "") + item);
    else inserted.set(at, (inserted.get(at) ?? "") + item + newline);
  }
  for (const [index, value2] of inserted) {
    parts2[index] = value2 + (blocks2[index].label ? "" : newline) + parts2[index];
  }
  if (changes.intro) parts2.unshift(changes.intro + (parts2.length ? newline + newline : ""));
  return parts2.join("");
}
var sections = ["Inputs", "Good", "Bad", "how", "Outputs"];
var sectionFor = (key) => standard.includes(key) ? key : "how";
function wholeStep(mine, theirs) {
  return { text: mine, parts: [{ whole: true, mine, theirs }] };
}
var value = (doc, key) => doc.blocks.find((row) => row.key === key)?.value ?? null;
function rest(doc, keys, shared) {
  return JSON.stringify(doc.blocks.flatMap((row) => {
    if (!keys.includes(row.key)) return [row.raw.replace(/(\r?\n)+$/, "")];
    return shared.includes(row.key) ? [[row.key]] : [];
  }));
}
function checked(doc, changes, keys) {
  const text = joinStandard(doc, changes).trim(), read2 = splitStandard(text);
  const shared = keys.filter((key) => value(doc, key) !== null && changes[key] !== null);
  if (rest(doc, keys, shared) !== rest(read2, keys, shared)) return null;
  for (const key of keys) {
    const expected = Object.hasOwn(changes, key) ? changes[key] : value(doc, key);
    if (value(read2, key) !== expected) return null;
  }
  return text;
}
function mergeStandard(original, mine, theirs) {
  const docs = [original, mine, theirs].map(splitStandard), [base, local, current] = docs;
  const keys = standard.filter((key) => !docs.some((doc) => doc.blocks.some((row) => row.label === key && row.key !== key)));
  const shared = keys.filter((key) => docs.every((doc) => value(doc, key) !== null));
  const [before, a, b] = docs.map((doc) => rest(doc, keys, shared));
  if (a !== before && b !== before && a !== b) return wholeStep(mine, theirs);
  const start = a !== before ? local : current, changes = {}, parts2 = [];
  for (const key of keys) {
    const old = value(base, key), m = value(local, key), t = value(current, key);
    if (old !== null && m !== t && !m && !t) {
      changes[key] = null;
      continue;
    }
    if (m !== old && t !== old && m !== t) parts2.push({ key, label: key, mine: m ?? "", theirs: t ?? "" });
    changes[key] = m === old ? t : m;
  }
  const text = checked(start, changes, keys);
  if (text === null || parts2.some((part) => useTheirs(text, part, theirs) === null)) return wholeStep(mine, theirs);
  return { text, parts: parts2 };
}
function mineFor(text, part) {
  return part.whole ? text : value(splitStandard(text), part.key) ?? "";
}
function useTheirs(text, part, theirs) {
  if (part.whole) return theirs;
  return checked(splitStandard(text), { [part.key]: value(splitStandard(theirs), part.key) }, standard);
}

// workflow-core/editor/layers.mjs
function layers(doc) {
  const win = doc.defaultView;
  const $ = (q2) => doc.querySelector(q2);
  const mid = $(".mid"), side = $(".side"), map2 = $(".cv"), reader2 = $(".reader"), wire = $(".connector");
  const reduced = win.matchMedia("(prefers-reduced-motion: reduce)");
  const rect = (node) => node?.getBoundingClientRect();
  const active = () => $(".piece[data-act=read][aria-expanded=true]");
  const gap = parseFloat(win.getComputedStyle(mid).getPropertyValue("--gap"));
  const mapMinimum = 380;
  const maxPanelWidth = () => mid.clientWidth - gap - mapMinimum;
  const textWidth = parseFloat(win.getComputedStyle(mid).getPropertyValue("--text-width"));
  const trigger = (key, badge = false) => badge ? $(".step-title .tag") : [...side.querySelectorAll("[data-act=part]")].find((el) => el.dataset.arg === (["title", "describe"].includes(key) ? "menu" : key));
  function position(reveal = false) {
    const card = $(".part-card"), row = active(), bounds = rect(side), head = rect($(".phead"));
    wire.hidden = true;
    if (!head || !bounds.width) return;
    if (row && !reader2.hidden && !mid.classList.contains("stacked")) {
      const box = rect(row), y = box.top + 21;
      if (y >= head.bottom && y < bounds.bottom) {
        wire.hidden = false;
        wire.style.left = rect(reader2).right + "px";
        wire.style.width = box.left - rect(reader2).right + "px";
        wire.style.top = y + "px";
      }
    }
    side.style.setProperty("--head-height", head.height + "px");
    if (!card) return;
    card.style.maxHeight = bounds.height - 2 * gap + "px";
    const anchor = trigger(card.dataset.open, card.dataset.badge === "true") ?? head;
    if (reveal && anchor !== head) anchor.scrollIntoView({ block: "nearest" });
    const a = anchor === head ? head : rect(anchor);
    const h = card.offsetHeight, w = card.offsetWidth;
    const below = a.bottom + 8, above = a.top - h - 8;
    const top = below + h <= bounds.bottom - gap ? below : above;
    const left = Math.min(bounds.right - gap - w, a.left + (a.width - w) / 2);
    card.style.left = Math.max(bounds.left + gap, left) + "px";
    card.style.top = Math.max(bounds.top + gap, top) + "px";
  }
  side.onscroll = () => position();
  let drawMap, natural;
  function setMap(draw) {
    drawMap = draw;
    natural = null;
  }
  function fit() {
    const stacked = mid.classList.contains("stacked");
    const room = mid.clientWidth - side.offsetWidth - gap;
    const replace = !reader2.hidden && (stacked || room - textWidth - gap < mapMinimum);
    map2.classList.toggle("covered", replace);
    map2.inert = replace || stacked && !side.hidden;
    side.inert = stacked && !reader2.hidden;
    let draw = $(".draw");
    if (draw && !replace && drawMap && map2.clientWidth) {
      natural ??= { html: draw.outerHTML, width: draw.offsetWidth };
      const compact = stacked || natural.width > map2.clientWidth;
      if (compact && draw.dataset.compact !== String(map2.clientWidth)) {
        draw.outerHTML = drawMap(true, map2.clientWidth);
        draw = $(".draw");
        draw.dataset.compact = map2.clientWidth;
      } else if (!stacked && draw.dataset.compact && map2.clientWidth >= natural.width) {
        draw.outerHTML = natural.html;
        draw = $(".draw");
      }
      const center = mid.clientWidth / 2;
      const x = Math.min(center, map2.clientWidth - Number(draw.dataset.right));
      draw.style.marginLeft = Math.max(0, x - Number(draw.dataset.center)) + "px";
    }
    const range = doc.createRange();
    for (const tag of mid.querySelectorAll(".lbl,.branch .tag,.step-title .tag,.reader-title .tag")) {
      range.selectNodeContents(tag);
      tag.classList.toggle("wrapped", range.getBoundingClientRect().height > parseFloat(win.getComputedStyle(tag).lineHeight) * 1.5);
    }
    position();
  }
  const duration = 320, easing = "cubic-bezier(.3,.7,.2,1)";
  function change(layer, origin, apply) {
    if (reduced.matches) {
      apply();
      return;
    }
    const from = rect(origin), oldMap = rect($(".node")), oldWidth = map2.clientWidth;
    apply();
    const target = layer(), to = rect(target), node = rect($(".node"));
    if (oldMap && node && oldWidth && map2.clientWidth && node.x !== oldMap.x) {
      $(".draw").animate([{ transform: `translateX(${oldMap.x - node.x}px)` }, { transform: "none" }], { duration, easing });
    }
    if (!from?.width || !to?.width) return;
    const outline = doc.createElement("div");
    outline.className = "outline";
    mid.append(outline);
    const frame = (box) => ({ left: box.left + "px", top: box.top + "px", width: box.width + "px", height: box.height + "px" });
    outline.animate([frame(from), frame(to)], { duration, easing }).onfinish = () => outline.remove();
    if (target === side || target === reader2) target.animate([{ opacity: 0 }, { opacity: 0, offset: 0.6 }, { opacity: 1 }], 420);
    else target.animate([{ backgroundColor: "var(--highlight)" }, {}], 500);
  }
  function swap(node, direction = 0) {
    if (!reduced.matches) node?.animate(
      [{ opacity: 0.2, transform: `translateY(${direction * 40}px)` }, { opacity: 1, transform: "none" }],
      { duration: direction ? 240 : 200, easing: "ease-out" }
    );
  }
  return { maxPanelWidth, setMap, position, fit, change, swap, trigger, active };
}

// workflow-core/editor/words.mjs
function resultWord(name2, T, names) {
  const label = name2 === "PASSED" ? T("Passed") : name2 === "REJECTED" ? T("Rejected") : name2;
  return names.some((r) => (r.name ?? r) === label) ? name2 : label;
}
function cardOpeners(flow) {
  const on = flow.on;
  if (flow["input-from"] || !on) return flow.from;
  const callers = on.workflow_call?.from;
  const keys = Array.isArray(callers) ? callers.flatMap((item) => typeof item === "string" ? [item] : item?.flow ? [item.flow + "/" + item.step] : []) : [];
  if (Array.isArray(on.schedule)) for (const item of on.schedule) keys.push("outside: " + (item.name ?? item.cron ?? ""));
  if (Object.hasOwn(on, "workflow_dispatch")) keys.push("person");
  return keys;
}
function outsideName(flow, key, T) {
  const name2 = key.slice(8).trim();
  const schedule = flow.on?.schedule;
  if (flow["input-from"] || !Array.isArray(schedule)) return name2;
  const item = schedule.find((entry) => (entry.name ?? entry.cron) === name2);
  if (!item) return name2;
  return T("Schedule: {0}", item.name && item.cron ? T("{0} ({1})", name2, item.cron) : name2);
}
function cardSources(flow, titleOf, T) {
  const from = cardOpeners(flow);
  if (from.includes("any")) return T("Cards can come from any workflow");
  if (!from.length) return T("Nothing opens a card here yet");
  const person = from.includes("person");
  const ids = new Set(from.filter((k) => k !== "person").map((k) => k.startsWith("outside:") ? k : k.split("/")[0]));
  const names = [...ids].map((id) => id.startsWith("outside:") ? outsideName(flow, id, T) : titleOf(id));
  if (!names.length) return T("Cards come from {0}", T("a person"));
  const last = names.pop();
  const common = last.endsWith(" workflow") && names.every((name2) => name2.endsWith(" workflow"));
  const list = names.length ? T("{0} or {1}", names.map((name2) => common ? name2.slice(0, -9) : name2).join(T(", ")), last) : last;
  const source = common ? T("the {0} workflow", list.slice(0, -9)) : list;
  return T("Cards come from {0}", person ? T("{0}, or a person opens one", source) : source);
}
var reviewWords = {
  "Your text is kept when you close this. Save to file to write it.": "What you type is kept even if you close this. It reaches everyone when you save the version.",
  "Continue on the new file": "Continue on the new version",
  "This file cannot be written. Check its permissions.": "This version cannot be saved. Check your edit access.",
  "This file is not valid UTF-8.": "This workflow page is not valid UTF-8.",
  "This file could not be opened.": "This workflow page could not be opened."
};
function reviewWord(key, version) {
  if (key === "Revert to file") return Number.isFinite(version) ? "Revert to version " + version : "Revert to this version";
  return reviewWords[key] ?? key;
}
function english(key, flow) {
  const card = flow?.entity ?? "card", cards = flow?.plural ?? "cards";
  return key.replace(/\b([Ss])tep(s?)\b/g, (_, c, s) => c + "tage" + s).replace(/\b[Cc]ards?\b/g, (word) => {
    const noun = word.endsWith("s") ? cards : card;
    return word.startsWith("C") ? noun[0].toUpperCase() + noun.slice(1) : noun;
  }).replace(/\ba ([aeiou][a-z-]*)\b/gi, (pair, noun) => noun === card ? pair[0] + "n " + noun : pair);
}
var ZH = {
  "Check the hand-off text in this step. It may name another workflow.": "請確認這一步的交接文字，裡面可能寫著另一個流程。",
  "Theirs: “{0}”": "對方寫的是「{0}」",
  "Mine: “{0}”": "我寫的是「{0}」",
  "Use theirs": "用對方的",
  "Remove the line break. This field takes one line.": "請移除換行，這一欄只能寫一行。",
  "Gate: wait for your decision": "等你同意後才繼續",
  " workflow": " 流程",
  "Gate": "要你同意",
  "Workflow editor": "流程編輯器",
  "Stage panel width": "步驟欄寬度",
  "File: {0}": "檔案：{0}",
  "Not saved yet": "還沒存",
  "Not saved yet: {0}": "還沒存：{0} 項",
  "All saved": "都存好了",
  "Standard": "標準",
  "Inputs": "拿到什麼",
  "Outputs": "要交出什麼",
  "Good": "怎樣算好",
  "Bad": "怎樣算不好",
  "How": "怎麼做",
  "Who": "誰來做",
  "Instructions": "說明",
  "Also: {0}": "還有：{0}",
  "View only here": "這裡只能看",
  "Not written separately": "沒有單獨寫",
  "See {0} in {1}": "這裡沒顯示：{0}。請到 {1} 查看和修改。",
  "Return instructions": "退回時的交代",
  "Collapse": "收起",
  "Edit": "改",
  "Return to {0}": "回到 {0}",
  "Write this section": "寫這一段",
  "Bring back my text": "找回剛才打的",
  "Revert to file": "改回檔案裡的版本",
  "Not written separately. It may be in How.": "沒有單獨寫，可能寫在「怎麼做」裡。",
  "Nothing written here yet.": "這裡還沒寫。",
  "Write": "寫",
  "Full text": "全文",
  "Previous:": "上一段：",
  "Next:": "接下來：",
  "More instructions": "其他說明",
  "One sentence is enough.": "一句就夠。",
  "Your text is kept when you close this. Save to file to write it.": "打的字會先留著，關掉也不會不見。按「存到檔案」才寫進去。",
  "Everything written for this step is here": "這一步寫的內容都在這裡",
  "the {0} workflow": "{0} 流程",
  "; ": "；",
  "Has not seen the earlier conversation": "沒看過前面的對話",
  "The previous worker continues": "前一步的 agent 接著做",
  "Knows the earlier work. A new worker takes over if unavailable": "看過前面的內容，叫不到時會換新的",
  "works in a separate copy, leaving the main one alone": "在另一份程式碼裡做，不動主要那份",
  "Handed to": "交給",
  "It receives this stage's {0} and its pull request": "它會收到這一步的卡片，和它的 pull request",
  "title": "標題",
  "pull request": "pull request",
  "the card that asked": "提問的卡片",
  "supporting evidence": "依據",
  "expected change": "預期的改變",
  "It receives {0}": "它會收到{0}",
  "There are no separate fields to fill in.": "沒有可以分開填的欄位。",
  "{0} uses its own stages": "由 {0} 自己的步驟來做",
  "Gate: you approve": "你同意後",
  "Add a gate": "先要你同意",
  "This condition is not guaranteed to be followed.": "沒有保證會照做。",
  "Blocked": "卡住",
  "Schedule: {0}": "排程：{0}",
  "{0} ({1})": "{0}（{1}）",
  "Gate: the card waits for your decision on every result.": "不管是哪個結果，卡片都會等你同意才繼續。",
  "Up to {0} times, then ask me": "最多 {0} 次，再不行就要你同意",
  "Up to {0} times, then the first officer decides": "最多 {0} 次，再不行就由帶隊的 agent 決定",
  "Up to {0} times, then stop this card": "最多 {0} 次，再不行就停下這張卡",
  "Condition": "條件",
  "Cards can come from any workflow": "任何流程都可以開卡過來",
  "Nothing opens a card here yet": "目前沒有人或流程會開卡到這裡",
  "What happens": "什麼情況",
  "Cards come from {0}": "卡片來自 {0}",
  "{0} or {1}": "{0} 或 {1}",
  "{0}, or a person opens one": "{0}，或由人開卡",
  "Step options": "步驟選項",
  "Rename": "重新命名",
  "One-line description": "一句話說明",
  "When it starts": "什麼時候開始",
  "Only under a condition": "有條件才做",
  "Only if {0}": "{0}才做",
  "Remove condition": "拿掉條件",
  "Do this step": "做這一步",
  "Handed to {0}": "交給 {0}",
  "Hand to another workflow": "交給別的流程",
  "Remove hand-off": "拿掉交接",
  "Add a skill": "加 skill",
  "Use a skill": "用 skill",
  "Remove skill": "拿掉 skill",
  "Where it goes": "做完去哪",
  "Where to": "去哪",
  "Then": "再不行就",
  "times": "次",
  "Done": "做完",
  "Rejected: send back to an earlier step": "沒通過，退回前面的步驟",
  "Another situation": "其他情況",
  "Whoever does this step reports the result when it happens and the card goes that way.": "遇到這個情況，執行的人就回報這個結果，卡片就照它走。",
  "Back to {0}": "退回 {0}",
  "Up to {0} times": "最多 {0} 次",
  "Ask me": "要你同意",
  "The first officer decides": "由帶隊的 agent 決定",
  "Stop this card": "停下這張卡",
  "Remove this result": "拿掉這種結果",
  "Removed": "已拿掉",
  "Passed": "通過",
  "Rejected": "沒通過",
  "No results listed: when it is done the card goes to “{0}”": "沒有另外列結果：做完就去「{0}」",
  "When “{0}” ends, it reports one of these results and the card follows it. The names come from its end.": "「{0}」做完時會回報其中一個結果，卡片就照它走。這些名稱來自它的結尾。",
  "“{0}” does not say how it can end.": "「{0}」沒有寫它會有哪些結果。",
  "For example: not enough data": "例如：資料不夠",
  "from": "來自",
  ", ": "、",
  "→ {0} ({1})": "→ {0}（{1}）",
  "{0} (not included here)": "{0}（未包含在這裡）",
  "None": "無",
  "Choose a return destination first.": "請先選擇退回目的地。",
  "That name is already in use or unavailable.": "這個名稱已被使用或不能使用。",
  "The workflow or step is missing. Read the pages again.": "找不到流程或步驟，請重新讀取頁面。",
  "Check the section headings, code fences and working clauses.": "請檢查段落標題、程式碼區塊及流程規則。",
  "This file cannot be written. Check its permissions.": "無法寫入這個檔案，請檢查權限。",
  "Writing requires Node.js 20.19.6 or later.": "寫入流程需要 Node.js 20.19.6 或更新版本。",
  "The workflow writer is unavailable.": "目前無法使用流程寫入工具。",
  "Enter a description on one line.": "請輸入單行說明。",
  "Enter a name on one line.": "請輸入單行名稱。",
  "Enter a condition on one line.": "請輸入單行條件。",
  "Enter instructions with complete code fences and no stage heading or working clause.": "請輸入操作說明，程式碼區塊須完整，且不能包含步驟標題或流程規則。",
  "Choose a valid result and destination.": "請選擇有效的結果及目的地。",
  "Use valid, distinct names for these inputs or results.": "請為輸入或結果使用有效且不重複的名稱。",
  "Choose a valid skill name and use it only once.": "請使用有效且不重複的 skill 名稱。",
  "This opener has extra settings in the file. Edit the file to remove it.": "這個來源在檔案裡有額外設定，請直接改檔案來移除。",
  "This entry has a comment in the file. Edit the file to remove it.": "這一項在檔案裡有註解，請直接改檔案來移除。",
  "The writer could not apply this change. Check the value and try again.": "無法套用這項修改，請檢查內容後再試。",
  "Changed since you opened it: {0}. Your edits are kept.": "開啟後已變更：{0}。你的修改已保留。",
  "workflow pages": "流程頁面",
  "Save receipt missing. It is unknown whether these pages were saved: {0}.": "未收到儲存結果，無法確定這些頁面是否已儲存：{0}。",
  "Read again": "重新讀取",
  "The workflow writer is unavailable. This workflow is read-only.": "目前無法使用流程寫入工具，這個流程只能閱讀。",
  "This file is not valid UTF-8.": "檔案不是有效的 UTF-8 文字。",
  "This file could not be opened.": "無法開啟這個檔案。",
  "The workflow page could not be parsed.": "無法解析這個流程頁面。",
  "This change no longer fits the current page.": "這項修改無法套用到目前的頁面。",
  "Discard all {0} unsaved changes?": "要放棄全部 {0} 項尚未儲存的修改嗎？",
  "Discard all": "全部放棄",
  "Discard all changes": "放棄全部修改",
  "The pages could not be read. Your edits are kept.": "無法讀取頁面，你的修改已保留。",
  "Runs only if": "只在這個條件下執行",
  "Goes back to": "退回到",
  "Nowhere": "不退回",
  "Not chosen yet": "尚未選擇",
  "A new worker": "新的 agent",
  "This return has no limit.": "這一步的退回次數沒有上限。",
  "{0} (missing)": "{0}（找不到）",
  "Setting unknown": "無設定可查",
  "On": "已開啟",
  "Off": "未開啟",
  "Before reporting": "回報之前",
  "Before archiving": "歸檔之前",
  "Before the step": "在這一步之前",
  "After the step": "在這一步之後",
  "During the step": "在這一步中",
  "This step needs one matching section in the page.": "頁面中需要一個對應這一步的段落。",
  "Choose an earlier step for this return.": "請選擇前面的步驟作為退回目的地。",
  "Enter a whole number greater than zero.": "請輸入大於零的整數。",
  "Choose a workflow to wait for before routing its answers.": "請先選擇要等待的流程，再指定結果的去向。",
  "The workflow “{0}” is missing.": "找不到流程「{0}」。",
  "The workflow “{0}” cannot be read.": "無法讀取流程「{0}」。",
  "The receiving workflow does not list this step as an opener.": "接手的流程未列出這個來源步驟。",
  "The hand-off and the receiving workflow specify different inputs.": "交接所列的輸入與接手流程不同。",
  "The receiving workflow does not declare “{0}”.": "接手的流程未宣告「{0}」這個結果。",
  "Choose where “{0}” goes after the hand-off.": "請選擇交接後「{0}」要去哪一步。",
  "Review this step before saving.": "請先檢查這一步再儲存。",
  "Find or add a skill": "搜尋或新增 skill",
  "Available skills": "可用的 skill",
  "Loading skills…": "正在載入 skill…",
  "Checked this project, your own skills and installed plugins.": "已查找這個專案、你的個人 skill 及已安裝的外掛。",
  "Add {0}": "新增 {0}",
  "Project": "專案",
  "User": "你的",
  "This project": "這個專案",
  "Installed plugins": "已安裝的外掛",
  "Yours": "你的",
  "Plugin": "外掛",
  "Used in a workflow": "流程已使用",
  "Imported": "已匯入",
  "Not found on this computer": "這台電腦找不到",
  "Only on your computer": "只在你的電腦上",
  "Type a skill name to search or add it.": "輸入 skill 名稱來搜尋或新增。",
  "This step already uses that skill.": "這一步已經用了這個 skill。",
  "Use letters, digits, underscores, periods, colons or hyphens. Start with a letter, digit or underscore.": "名稱只能使用英文字母、數字、底線、句點、冒號或連字號，開頭須為英文字母、數字或底線。",
  "This step cannot be edited now.": "目前無法編輯這一步。",
  "Import SKILL.md": "匯入 SKILL.md",
  "Paste SKILL.md": "貼上 SKILL.md",
  "Choose SKILL.md": "選擇 SKILL.md",
  "Use skill": "使用這個 skill",
  "The file stays in this browser and is never saved.": "檔案只會在這個瀏覽器中讀取，不會儲存。",
  "Choose text no larger than 256 KB.": "請選擇不超過 256 KB 的文字。",
  "Use a SKILL.md with a valid name in its front matter.": "請使用在檔頭填有有效名稱的 SKILL.md。",
  "Choose a UTF-8 text file.": "請使用 UTF-8 文字檔。",
  "All workflows": "所有流程",
  "New workflow": "新流程",
  "Edit workflow": "編輯流程",
  "Workflow details": "流程內容",
  "Close": "關閉",
  "Back": "返回",
  "Cancel": "取消",
  "Save": "存檔",
  "Save to file": "存到檔案",
  "Undo": "復原",
  "Drop": "放棄",
  "Editing": "編輯中",
  "Not saved": "還沒存",
  "saves to {0}": "存到 {0}",
  "Continue on the new file": "接到新的檔案",
  "Start": "開始",
  "End": "結束",
  "from {0}": "來自：{0}",
  "a person": "人",
  "{0} card": "{0} 張卡",
  "{0} cards": "{0} 張卡",
  "no result leads here yet": "還沒有結果走到這裡",
  "Add a step after {0}": "在「{0}」後面加一步",
  "Step {0}": "第 {0} 步",
  "Name": "名稱",
  "What it does": "做什麼",
  "How it is done": "怎麼做",
  "Skills": "要用的 skill",
  "Add": "加入",
  "When to use it": "什麼時候用",
  "always": "每次都用",
  "Hands to another workflow": "交給別的流程",
  "Not handed over": "不交給別的流程",
  "Wait, and use its result": "等它的結果",
  "Do not wait": "不等",
  "What the new card gets": "新的卡會拿到",
  "Where results go": "結果去哪",
  "Add a result": "加一種結果",
  "Result name": "結果名稱",
  "Choose a step": "選一個步驟",
  "When it goes wrong": "出問題時",
  "Try again up to": "最多重做",
  "times, then": "次，然後",
  "ask me": "問我",
  "Delete step": "刪除步驟",
  "Show the card": "看那張卡",
  "Add a step": "加一步",
  "Between {0} and {1}": "在「{0}」和「{1}」之間",
  "Which results lead to the new step?": "哪些結果會走到新步驟？",
  "Pick at least one result. Otherwise no card reaches this step.": "至少勾一個，不然沒有卡會走到這一步。",
  "Give the step a name.": "請先取名字。",
  "Delete “{0}”?": "要刪除「{0}」嗎？",
  "Choose where each result goes instead.": "選好這些結果改去哪裡。",
  "{0} gets its cards from this step. Who hands to it instead?": "「{0}」的卡是這一步交過去的，改由誰交？",
  "None: it gets no cards from here": "都不交：它不會再從這裡收到卡",
  "Choose every line first.": "每一項都選好才能刪。",
  "Nothing leads here by name. The card goes on to {0}.": "沒有結果指名走到這裡。卡會直接到「{0}」。",
  "Who opens a card here": "誰會開卡到這裡",
  "A person": "人",
  "Connect a step of another workflow": "接上別的流程的某一步",
  "Choose": "請選擇",
  "What a card must bring": "卡要帶什麼來",
  "Where cards come from": "卡片從哪裡來",
  "How a card finishes": "卡片怎麼結束",
  "The last step hands to": "最後一步交給",
  "Last step": "最後一步",
  "Results it can end with": "可以用哪些結果結束",
  "What it leaves": "留下什麼",
  "Go on to another workflow": "接著到別的流程",
  "Choose a workflow": "選一個流程",
  "Adds one last step before End that opens the new card.": "會在結束之前加一步，由它開新的卡。",
  "Hand to {0}": "交給「{0}」",
  "New workflow…": "新流程…",
  "What it is for": "用來做什麼",
  "Workflow name": "流程名稱",
  "First step": "第一步",
  "Will be saved as {0}": "會存成 {0}",
  "Create": "建立",
  "No workflows in this project": "這個專案還沒有流程",
  "A workflow is the steps a card goes through.": "流程就是一張卡要走過的步驟。",
  "Describe how to do this step.": "寫下這一步要怎麼做。",
  "Saving…": "存檔中…",
  "Try again": "再試一次",
  "This page cannot be read": "這一頁讀不出來",
  "What the new card gets ({0})": "新的卡會拿到（{0}）",
  "You and the other save both changed this. Theirs: “{0}”": "你和別人都改了這裡。對方寫的是「{0}」",
  "Keep mine": "留我的",
  "These go too:": "這些會一起不見：",
  "Remove them": "都拿掉",
  "Keep them": "留著",
  "Every workflow already uses this name.": "每個流程都已經用了這個名字。",
  "Unnamed step": "還沒取名的步驟",
  "Another workflow has this name.": "已經有流程叫這個名字。",
  "Give the workflow a name.": "請先取流程名稱。",
  "Nothing says how it is done.": "沒寫怎麼做。",
  "waits for the result": "會等結果",
  "does not wait": "不等結果",
  "Problem": "有問題",
  "result": "結果",
  "Problems: {0}": "問題：{0}",
  "No problems": "沒有問題",
  "Open": "打開",
  "No line says where “{0}” goes.": "沒寫「{0}」要去哪裡。",
  "Added step “{0}”": "加了步驟「{0}」",
  "Deleted step “{0}”": "刪了步驟「{0}」",
  "New workflow “{0}”": "新流程「{0}」",
  "Saved: {0}": "已存：{0}",
  "Extensions": "擴充",
  "name": "名稱",
  "More": "更多"
};

// workflow-core/editor/step-fields.mjs
function resultTargets(flow, step, result) {
  const waiting = step.wait && (result.key?.startsWith("answer:") || result.answer);
  const returning = result.key?.startsWith("return:");
  if (!waiting && !returning) return flow.allSteps.filter((s) => s.id !== step.id);
  const index = flow.allSteps.indexOf(step);
  return flow.allSteps.filter((_, i) => i < index || waiting && i === index + 1);
}
function issueWords(code) {
  return {
    section: "This step needs one matching section in the page.",
    "return-target": "Choose an earlier step for this return.",
    rounds: "Enter a whole number greater than zero.",
    "unexpected-results": "Choose a workflow to wait for before routing its answers.",
    "hand-text": "Check the hand-off text in this step. It may name another workflow.",
    "missing-workflow": "The workflow “{0}” is missing.",
    "unreadable-workflow": "The workflow “{0}” cannot be read.",
    "missing-opener": "The receiving workflow does not list this step as an opener.",
    input: "The hand-off and the receiving workflow specify different inputs.",
    "unknown-result": "The receiving workflow does not declare “{0}”.",
    "unanswered-result": "Choose where “{0}” goes after the hand-off.",
    "unreadable-page": "This page cannot be read."
  }[code] ?? "Review this step before saving.";
}
function extensionState(join, enabled, T) {
  return [
    join.uses,
    enabled === void 0 ? T("Setting unknown") : enabled.includes(join.uses) ? T("On") : T("Off"),
    join.at === "before-report" ? T("Before reporting") : join.at === "before-archive" ? T("Before archiving") : join.at === "before" ? T("Before the step") : join.at === "after" ? T("After the step") : join.at || T("During the step"),
    join.if ? T("Runs only if") + " " + join.if : ""
  ].filter(Boolean).join(" · ");
}

// workflow-core/editor/step-panel.mjs
var shown = new Set("name title description skills if gate fresh worktree initial terminal feedback-to rounds on-limit calls wait on-result results with steps".split(" "));
function omitted(stage, extensions) {
  return Object.keys(stage).filter((key) => !shown.has(key) || key === "steps" && !extensions || ["with", "wait", "on-result"].includes(key) && !stage.calls || ["rounds", "on-limit"].includes(key) && !stage["feedback-to"]);
}
var sectionIcons = { Inputs: "package-open", Outputs: "package-check", Good: "circle-check", Bad: "circle-x" };
function rich(value2, esc2) {
  return esc2(value2).replace(/`([^`\n]+)`/g, "<code>$1</code>").replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>");
}
function stepPanel({
  s,
  flow,
  models,
  panel,
  host,
  document = splitStandard(s.how),
  changes = {},
  extensions,
  locked,
  feedbackButton,
  cardsButton,
  canUndo,
  T,
  esc: esc2,
  button: button2,
  options: options2,
  field,
  formValue,
  draft,
  destinations,
  targets,
  stepName,
  skillMark
}) {
  const edit2 = host.canEdit, part = panel.part;
  const i = flow.allSteps.indexOf(s), next = flow.allSteps[i + 1];
  const titleOf = (id) => models[id]?.title ?? id;
  const small = (text) => text ? `<small>${esc2(text)}</small>` : "";
  const stage = (title, body) => `<section class="phase" aria-label="${T(title)}">${body}</section>`;
  const control = (key, body, style = "", disabled = false, act = "part") => `<button class="part ${style}" ${disabled ? "disabled" : ""} data-act="${act}" data-arg="${esc2(key)}" aria-expanded="${part === key && act === "badge" === !!panel.badge}">${body}</button>`;
  const add = (key, label) => edit2 ? control(key, icon({ skill: "puzzle", link: "workflow" }[key] ?? "plus") + T(label), "add-part", locked) : "";
  const adds = (...items) => items.some(Boolean) ? `<div class="step-adds">${items.filter(Boolean).join("")}</div>` : "";
  const remove = (act, label, arg = "") => button2(act, T(label), arg, false, "text-action remove");
  let popup = "";
  function card(key, symbol, title, body) {
    if (key === part) popup = `<div class="part-card" data-badge="${!!panel.badge}" role="dialog" aria-label="${esc2(title)}" data-open="${esc2(key)}">
      <div class="row">${icon(symbol)}<b class="grow">${esc2(title)}</b>
      <button class="part icon-button" data-act="dismiss" aria-label="${T("Close")}">${icon("x")}</button></div>
      ${edit2 ? `<fieldset ${locked ? "disabled" : ""}>${body}</fieldset>` : body}</div>`;
  }
  function line(key, symbol, summary, title, body) {
    if (key) card(key, symbol, title, body);
    const content = icon(symbol) + '<span class="grow">' + summary + "</span>";
    return key ? control(key, content + icon("chevron-down"), "step-line") : '<div class="step-line">' + content + "</div>";
  }
  const menu = edit2 ? `<button class="part icon-button" data-act="part" data-arg="menu" aria-label="${T("Step options")}" aria-expanded="${part === "menu"}">${icon("ellipsis")}</button>` : "";
  const badge = s.gate ? control(s.displayResults.length ? "gate" : "done", icon("hand") + T("Gate"), "tag ask", false, "badge") : "";
  const actions = feedbackButton + cardsButton;
  const header = `<div class="phead"><div class="row step-title"><small>${T("Step {0}", i + 1)}</small>
    <h2 title="${esc2(s.title)}">${esc2(s.title)}</h2>${badge}<span class="sp"></span>${menu}
    <button class="part icon-button" data-act="close" aria-label="${T("Close")}">${icon("x")}</button></div>
    ${small(s.what)}${actions ? `<div class="row stage-actions">${actions}</div>` : ""}
    ${edit2 && part === "menu" ? `<div class="step-menu">${control("title", T("Rename"), "", locked)}${control("describe", T("One-line description"), "", locked)}
      ${button2("del", T("Delete step"), s.id, locked || !i || s.terminal || !!s.cards, "text-action remove")}</div>` : ""}
    </div>`;
  if (edit2 && (part === "title" || part === "describe"))
    card(part, "file-text", T(part === "title" ? "Rename" : "One-line description"), part === "title" ? field("title", "Name", s.title) : field("describe", "What it does", s.what, true));
  const jump = (id, text) => `<button class="part stop" data-act="visit" data-arg="${esc2(id)}">${text}</button>`;
  const incoming = [];
  if (!i) incoming.push(`<div class="branch"><button class="part stop predecessor" data-act="sources">${T("Start")}${small(cardSources(flow, titleOf, T))}</button></div>`);
  for (const [index, source] of flow.steps.entries()) {
    const matches = source.results.filter((r) => r.to === (s.terminal ? flow.endId : s.id));
    const returned = source["feedback-to"] === s.id;
    if (!matches.length && !returned && (source.results.length || index !== i - 1)) continue;
    if (returned && !matches.some((r) => r.key?.startsWith("return:"))) matches.push({ name: "REJECTED" });
    const label = matches.map((r) => resultWord(r.name, T, source.results)).join(T(", "));
    const back2 = index >= i;
    incoming.push(`<div class="branch ${back2 ? "returning" : ""}">${jump(source.id, esc2(source.title))}
      ${label ? `<span class="tag">${esc2(label)}</span>` : ""}</div>`);
  }
  const warning = small(T("This condition is not guaranteed to be followed."));
  const condition = s.if || part === "if" ? line(
    edit2 ? "if" : "",
    "funnel",
    esc2(T("Only if {0}", s.if ?? "")) + warning,
    T("Only under a condition"),
    field("if", "Condition", s.if ?? "") + warning + remove("clear-if", "Remove condition")
  ) : "";
  const sources = '<div class="branches">' + incoming.join("") + "</div>" + condition;
  const fresh = !i || s.fresh;
  const copy = s.worktree ? T("works in a separate copy, leaving the main one alone") : "";
  const note = T(fresh ? "Has not seen the earlier conversation" : "Knows the earlier work. A new worker takes over if unavailable");
  const heading = (symbol, label, hint = "", dirty = false) => `<span class="topic">${icon(symbol)}${esc2(label)}
    ${dirty ? '<span class="tag ask">' + T("Not saved yet") + "</span>" : ""}<span class="hint">${hint}</span></span>`;
  const worker = `<div class="piece">${heading("user-round", T("Who"), T("View only here"))}
    <div class="excerpt">${T(fresh ? "A new worker" : "The previous worker continues")}</div>${small([note, copy].filter(Boolean).join(T("; ")))}</div>`;
  function handoff() {
    const name2 = T("Handed to {0}", titleOf(s.calls));
    const target = models[s.calls];
    const inputs = [.../* @__PURE__ */ new Set([...Object.keys(target?.inputs ?? {}), ...Object.keys(s.with ?? {})])];
    const carries = target?.["input-carries"] ?? [];
    const names = { title: "title", pr: "pull request", asked_by: "the card that asked", rests_on: "supporting evidence", expects: "expected change" };
    const fieldName = (k) => Object.hasOwn(names, k) ? T(names[k]) : k.replace(/[-_]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2");
    const values = inputs.map((k) => {
      const label = esc2(T("What the new card gets ({0})", fieldName(k))), value2 = esc2(s.with?.[k]);
      return edit2 ? `<label class="field">${label}<input data-give="${esc2(k)}" value="${value2}"></label>` : `<p>${label} · ${value2}</p>`;
    }).join("");
    const choose = `<label class="row">${T("Handed to")}<select id="step-link">${options2([
      ["", T("Not handed over")],
      ...s.calls && !models[s.calls] ? [[s.calls, T("{0} (missing)", s.calls)]] : [],
      ...destinations()
    ], s.calls ?? "")}</select></label>`;
    const wait = `<label class="check"><input id="wait" type="checkbox" ${s.wait ? "checked" : ""}>${T("Wait, and use its result")}</label>`;
    const reviewFields = carries.length === 2 && carries.includes("title") && carries.includes("pr");
    const received = inputs.length ? values : small(reviewFields ? T("It receives this stage's {0} and its pull request", "card") : carries.length ? T("It receives {0}", carries.map(fieldName).join(T(", "))) : T("There are no separate fields to fill in."));
    const body = edit2 ? choose + (s.calls ? wait + received + remove("unlink", "Remove hand-off") : "") : small(T(s.wait ? "Wait, and use its result" : "Do not wait")) + received;
    const detail = [T(s.wait ? "waits for the result" : "does not wait"), copy].filter(Boolean).join(" · ");
    card("link", "workflow", T(s.calls ? "Who" : "Hand to another workflow"), body + (s.calls ? small(T("{0} uses its own stages", titleOf(s.calls))) : ""));
    return s.calls ? control("link", heading("workflow", T("Who"), icon("chevron-down")) + '<span class="handoff">' + esc2(name2) + "</span>" + small(detail), "piece") : "";
  }
  const current = panel.wide && sectionFor(panel.wide.key);
  function piece(key, label, value2, dirty, more = "") {
    const open = current === key;
    const hint = open ? T("Collapse") : !value2 && key !== "how" ? T("Not written separately") + (edit2 ? " · " + T("Write") : "") : T("Full text");
    return `<button class="piece part" data-act="read" data-arg="${key}" aria-expanded="${open}" aria-label="${esc2(label + " · " + hint)}">
      ${heading(sectionIcons[key] ?? "file-text", label, hint + icon(open ? "chevron-right" : "chevron-left"), dirty)}
      ${value2 ? '<span class="excerpt">' + rich(value2.replace(/^#+ /, "").replace(/\s+/g, " "), esc2) + "</span>" : ""}${more}</button>`;
  }
  const standard2 = (key) => {
    const row = document.rows.find((r) => r.key === key);
    return piece(key, T(key), changes[key] ?? row.value, key in changes);
  };
  const start = stage("When it starts", sources + '<div class="surface">' + standard2("Inputs") + "</div>");
  const other = document.rows.slice(4);
  const prose = other.filter((r) => !r.label).map((r) => changes[r.key] ?? r.value).join(" ").trim();
  const extras = other.filter((r) => r.label).map((r) => r.label);
  const how = piece(
    "how",
    T("How"),
    prose || T("Nothing says how it is done."),
    other.some((r) => r.key in changes),
    extras.length ? '<small class="also">' + esc2(T("Also: {0}", extras.join(T(", ")))) + "</small>" : ""
  );
  const skills = (s.skills ?? []).map((skill, index) => {
    const name2 = typeof skill === "string" ? skill : skill.skill;
    const when = draft("skills")?.skills[index]?.if ?? skill.if;
    const form = `<label class="field">${T("When to use it")}<input data-when="${index}" placeholder="${T("always")}" value="${esc2(when)}"></label>`;
    return line(edit2 ? "skill:" + index : "", "puzzle", "<b>" + esc2(name2) + "</b>" + small(when || T("always")) + skillMark(name2), name2, skillMark(name2) + form + remove("unskill", "Remove skill", index));
  }).join("");
  const ext = host.kind === "paseo" && s.steps?.length ? line("", "puzzle", T("Extensions") + s.steps.map((join) => small(extensionState(join, extensions, T))).join("")) : "";
  if (edit2 && part === "skill") card("skill", "puzzle", T("Add a skill"), '<div class="skill-picker"></div>');
  const who = (handoff() || worker) + s.handText.map((text) => "<p>" + esc2(text) + "</p>").join("");
  const work = stage("Do this step", '<div class="surface">' + standard2("Good") + standard2("Bad") + how + who + skills + ext + (!s.calls ? adds(add("link", "Hand to another workflow"), add("skill", "Use a skill")) : "") + "</div>");
  const called = s.wait && models[s.calls];
  const results = [...s.displayResults];
  const previous = flow.allSteps.slice(0, i);
  const back = s["feedback-to"];
  const destination = next && !next.terminal ? next.title : T("End");
  const help = T("Whoever does this step reports the result when it happens and the card goes that way.");
  const waiting = s.wait && s.calls;
  const noAnswers = called && !results.length;
  const callHelp = (text) => '<p class="call-help">' + esc2(text) + "</p>";
  const limitNames = [["", T("Not chosen yet")], ["ask", T("Ask me")], ["rethink", T("The first officer decides")], ["close-rejected", T("Stop this card")]];
  const returnSelect = `<label class="row">${T("Where to")}<select data-back aria-label="${T("Goes back to")}">${options2([["", T(back ? "Nowhere" : "Choose a step")], ...previous.map((x) => [x.id, T("Back to {0}", x.title)])], back ?? "")}</select></label>`;
  const problem = s.roundsProblem;
  const rounds = draft("rounds")?.rounds ?? s.rounds ?? problem?.value ?? "";
  const roundsWarning = problem && problem.value + " · " + problem.text;
  function returnSummary() {
    if (problem) return roundsWarning;
    if (!rounds) return T("This return has no limit.");
    const limit = {
      ask: "Up to {0} times, then ask me",
      rethink: "Up to {0} times, then the first officer decides",
      "close-rejected": "Up to {0} times, then stop this card"
    }[s["on-limit"]];
    return T(limit ?? "Up to {0} times", rounds);
  }
  function returnForm() {
    if (!edit2 && problem) return small(roundsWarning);
    if (!edit2) return small(rounds ? T("Up to {0} times", rounds) : T("This return has no limit.")) + small(limitNames.find(([key]) => key === (s["on-limit"] ?? ""))?.[1]);
    return returnSelect + `<label class="row">${T("Try again up to")}<input type="number" min="1" data-rounds value="${esc2(rounds)}">${T("times")}</label>${small(roundsWarning)}
      <label class="row">${T("Then")}<select data-limit>${options2(limitNames, s["on-limit"] ?? "")}</select></label>` + remove("no-loop", "Remove this result");
  }
  const rank = (r) => r.name === "PASSED" ? 0 : r.name === "REJECTED" ? 1 : r.to === flow.endId ? 3 : 2;
  results.sort((a, b) => rank(a) - rank(b));
  function route(r) {
    const returning = r.key?.startsWith("return:"), ask2 = s.gate && !r.name;
    const key = r.extra ? "return" : r.name ? "route:" + r.name : "done";
    const name2 = r.name ? resultWord(r.name, T, results) : T("Done");
    const label = ask2 ? T("Gate: you approve") : name2;
    const to = returning ? T("Back to {0}", stepName(back)) : !r.name ? destination : r.to ? stepName(r.to) : T("Not chosen yet");
    const symbol = returning || r.name === "REJECTED" ? "undo-2" : ask2 ? "hand" : !r.name || r.name === "PASSED" ? "circle-check" : "circle-help";
    const id = returning ? back : r.name ? r.to : next?.terminal ? flow.endId : next?.id ?? flow.endId;
    const reverse = id !== flow.endId && previous.some((step) => step.id === id);
    const stop = flow.steps.some((step) => step.id === id) ? jump(id, (reverse ? icon("undo-2") : "") + esc2(stepName(id))) : '<span class="stop dim">' + esc2(to) + "</span>";
    const limit = returning && rounds ? " · " + esc2(problem ? problem.value : T("Up to {0} times", rounds)) : "";
    const summary = (ask2 ? icon("hand") : "") + esc2(label) + limit + icon("chevron-down");
    let body = ask2 ? gateControl : "";
    if (returning) body += returnForm();
    else if (r.name && edit2) {
      const choices = resultTargets(flow, s, r).map((x) => [x.terminal ? flow.endId : x.id, x.terminal ? T("End") : stepName(x.id)]);
      body += `<label class="row">${T("Where to")}<select data-result="${esc2(r.name)}">${options2([["", T("Choose a step")], ...choices], r.to)}</select></label>` + remove("unroute", "Remove this result", r.name);
    } else if (r.name || waiting) body += `<p>${esc2(to)}</p>`;
    if (r.name && !waiting && !returning) body += small(help);
    if (!r.name && !waiting) body += small(T("No results listed: when it is done the card goes to “{0}”", destination));
    card(key, symbol, label, body);
    return `<div class="branch ${reverse ? "returning" : ""}" title="${esc2(returning ? returnSummary() : to)}">
      ${control(key, summary, "tag" + (ask2 ? " ask" : ""))}${stop}</div>`;
  }
  function newResult() {
    const canReturn = !back && previous.length;
    const choose = canReturn ? `<label class="check"><input type="radio" name="kind" value="back" ${panel.back ? "checked" : ""}>${T("Rejected: send back to an earlier step")}</label>
      <label class="check"><input type="radio" name="kind" value="other" ${!panel.back ? "checked" : ""}>${T("Another situation")}</label>` : "";
    const other2 = `<label class="field">${T("What happens")}<input id="result" value="${formValue("result")}" aria-label="${T("Result name")}" placeholder="${T("For example: not enough data")}"></label>
      <small>${help}</small><label class="row">${T("Where to")}<select id="dest" aria-label="${T("Choose a step")}">${options2(targets(s.id), panel.dest ?? (next && !next.terminal ? next.id : flow.endId))}</select></label>` + button2("route", T("Add"));
    card("result", "circle-help", T("Add a result"), choose + (canReturn && panel.back ? returnSelect : other2));
  }
  let routes = waiting && !noAnswers ? callHelp(T("When “{0}” ends, it reports one of these results and the card follows it. The names come from its end.", titleOf(s.calls))) : "";
  if (waiting && !called && !results.length) routes += "<p>" + esc2(T("No results listed: when it is done the card goes to “{0}”", destination)) + "</p>";
  const gateText = T(results.length ? "Gate: the card waits for your decision on every result." : "Gate: wait for your decision");
  const gateControl = edit2 ? `<label class="check"><input type="checkbox" data-gate checked>${gateText}</label>` : small(gateText);
  let gate = "";
  if (s.gate && results.length) {
    card("gate", "hand", T("Gate"), gateControl);
    gate = control("gate", icon("hand") + gateText, "step-line");
  }
  let branches = results.length ? results.map(route).join("") : route({});
  if (back && !results.some((r) => r.key?.startsWith("return:"))) branches += route({ name: "REJECTED", key: "return:" + s.id, extra: true });
  if (noAnswers) routes += callHelp(T("“{0}” does not say how it can end.", called.title));
  if (edit2 && part === "result") newResult();
  const ask = edit2 && !s.gate ? `<button class="part add-part" data-act="ask" ${locked ? "disabled" : ""}>${icon("hand")}${T("Add a gate")}</button>` : "";
  const end = stage("Where it goes", '<div class="surface">' + standard2("Outputs") + "</div>" + gate + '<div class="branches exits">' + branches + "</div>" + adds(add("result", "Add a result"), ask) + routes);
  const undo = edit2 && canUndo ? `<div class="step-undo" role="status">${T("Removed")} ${button2("restore-part", T("Undo"), "", locked, "text-action")}</div>` : "";
  const missing = omitted(flow.stages[i], host.kind === "paseo").map((k) => k === "tell" ? T("Return instructions") : k);
  const message = missing.length ? T("See {0} in {1}", missing.join(T(", ")), flow.path) : T("Everything written for this step is here");
  return header + '<div class="panel-body">' + start + work + end + '<small class="coverage">' + icon(missing.length ? "circle-help" : "circle-check") + esc2(message) + "</small></div>" + undo + popup;
}

// workflow-core/editor/reader.mjs
function reader({ root, stage, wide, document, changes, restore, editable, locked, T, esc: esc2, typing }) {
  const section2 = sectionFor(wide.key), how = section2 === "how";
  const rows = document.rows.filter((r) => sectionFor(r.key) === section2);
  const name2 = (key) => T(key === "how" ? "How" : key);
  const emblem = (key) => icon(sectionIcons[key] ?? "file-text");
  const label = (r) => !how ? name2(section2) : r.label || T(r === rows[0] ? "Instructions" : "More instructions");
  const button2 = (act, key, text, symbol) => `<button class="btn" data-act="${act}" data-arg="${key}" aria-label="${esc2(T(text))}" ${locked ? "disabled" : ""}>${icon(symbol)}<span>${esc2(T(text))}</span></button>`;
  const mark = (key) => `<span class="tag ask" data-mark="${key}" ${key in changes ? "" : "hidden"}>${T("Not saved yet")}</span>`;
  const tools = (key) => {
    if (!editable) return "";
    const value2 = changes[key] ?? rows.find((r) => r.key === key).value;
    const edit2 = wide.edit === key ? "" : button2("edit-text", key, value2 ? "Edit" : "Write this section", value2 ? "pencil" : "plus");
    return edit2 + (key in changes ? button2("revert-text", key, "Revert to file", "undo-2") : restore?.key === key ? button2("recover-text", key, "Bring back my text", "undo-2") : "");
  };
  const resize = () => {
    const field = root.querySelector("textarea");
    if (!field) return;
    const list2 = field.closest(".reading"), top = list2.scrollTop;
    field.style.height = "0px";
    field.style.height = field.scrollHeight + 2 + "px";
    list2.scrollTop = top;
  };
  if (typing && root.querySelector(".reading")) {
    for (const tag of root.querySelectorAll("[data-mark]")) tag.hidden = !(tag.dataset.mark in changes);
    for (const el of root.querySelectorAll("[data-tools]")) el.innerHTML = tools(el.dataset.tools);
    resize();
    return;
  }
  const nav = (key, body) => key ? `<button class="part" data-act="jump-text" data-arg="${key}" aria-current="${key === section2}">${body}</button>` : "<span></span>";
  const index = sections.indexOf(section2);
  const neighbour = (key, text) => key ? nav(key, T(text) + " <b>" + name2(key) + "</b>") : "<span></span>";
  const actions = (key) => mark(key) + `<div class="row" data-tools="${key}">${tools(key)}</div>`;
  const names = how && rows.length > 1 ? `<div class="subsections">${rows.map((r) => nav(r.key, esc2(label(r)))).join("")}</div>` : "";
  root.innerHTML = `<div class="mini-flow">${sections.map((key) => nav(key, emblem(key) + name2(key))).join("")}</div>
    <div class="row reader-title"><button class="btn" data-act="back-text" aria-label="${esc2(T("Return to {0}", stage.title))}">${icon("chevron-left")}<span>${esc2(stage.title)}</span></button>
    <h3>${emblem(section2)}${name2(section2)}</h3>${how ? "" : actions(section2)}</div>${names}
    <div class="reading">${rows.map((r) => {
    const value2 = changes[r.key] ?? r.value;
    const edit2 = wide.edit === r.key && editable;
    return `<article tabindex="-1" data-section="${r.key}">
        ${how ? `<div class="row wrap"><h3>${esc2(label(r))}</h3>${actions(r.key)}</div>` : ""}
        ${edit2 ? `<textarea aria-label="${esc2(label(r))}" data-text="${r.key}" ${locked ? "disabled" : ""}>${esc2(value2)}</textarea>
        <small>${T("One sentence is enough.")} ${T("Your text is kept when you close this. Save to file to write it.")}</small>` : value2 ? `<div class="prose" ${editable && !locked ? 'data-act="edit-prose" data-arg="' + r.key + '"' : ""}>${rich(value2, esc2)}</div>` : '<p class="dim">' + T(how ? "Nothing written here yet." : "Not written separately. It may be in How.") + "</p>"}</article>`;
  }).join("")}</div>
    <div class="neighbours">${neighbour(sections[index - 1], "Previous:")}${neighbour(sections[index + 1], "Next:")}</div>`;
  const list = root.querySelector(".reading"), articles = [...list.children];
  const current = articles.find((el) => el.dataset.section === wide.key) ?? articles[0];
  const activate = (article) => {
    wide.key = article.dataset.section;
    for (const link of root.querySelectorAll(".subsections button")) link.setAttribute("aria-current", String(link.dataset.arg === wide.key));
  };
  resize();
  list.scrollTop = wide.top ?? current.offsetTop - 20;
  activate(current);
  if (wide.focus) {
    (current.querySelector("textarea") ?? current).focus({ preventScroll: true });
    delete wide.focus;
  }
  list.onscroll = () => {
    if (!list.isConnected || !list.clientHeight || wide.top === list.scrollTop) return;
    wide.top = list.scrollTop;
    const bottom = list.scrollTop + list.clientHeight >= list.scrollHeight - 1;
    activate(bottom ? articles.at(-1) : articles.findLast((el) => el.offsetTop <= list.scrollTop + 28) ?? articles[0]);
  };
  return resize;
}

// workflow-core/writer/skill-name.mjs
var validSkillName = (name2) => typeof name2 === "string" && /^[A-Za-z0-9_][A-Za-z0-9_.:-]*$/.test(name2);

// workflow-core/writer/frontmatter.mjs
var keyValue = /^([\p{L}\p{N}_-]+):(?: +(.*))?$/u;
var named = /^[a-z0-9][a-z0-9-]*[a-z0-9]$/;
var reserved = /^(?:true|false|yes|no|on|off|null|nan|inf|y|n)$/i;
var io = ["input-carries", "input-from", "output-results", "output-hands-back"];
var blocks = ["description", "load", "on", "inputs", "outputs", "end"];
var maps = ["on", "inputs", "outputs", "end", "with"];
var strings = (value2) => Array.isArray(value2) && value2.every((item) => typeof item === "string");
function requireValue(ok, source) {
  if (!ok) throw Error("invalid workflow field: " + source);
}
function scalar(source, list = true) {
  const text = source.trim();
  if (list && text.startsWith("[") && text.endsWith("]")) {
    const inside = text.slice(1, -1);
    if (!inside.trim()) return [];
    const tokens = inside.match(/(?:[^,"']|"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')+/g) ?? [];
    requireValue(tokens.join(",") === inside, source);
    return tokens.map((token) => scalar(token, false));
  }
  if (text === "true" || text === "false") return text === "true";
  if (/^-?(?:0|[1-9][0-9]*)$/.test(text)) {
    const value2 = Number(text);
    return Number.isSafeInteger(value2) ? value2 : BigInt(text);
  }
  if (/^-?(?:0|[1-9][0-9]*)\.[0-9]+$/.test(text)) {
    const value2 = Number(text);
    requireValue(Number.isFinite(value2), text);
    const normalized = value2.toLocaleString("en-US", { useGrouping: false, maximumSignificantDigits: 21 });
    const trim = (v) => v.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "").replace(/^-0$/, "0");
    requireValue(trim(text) === trim(normalized), text);
    return value2;
  }
  if (/^"(?:[^"\\]|\\["\\nt])*"$/.test(text))
    return text.slice(1, -1).replace(/\\(["\\nt])/g, (_, c) => ({ n: "\n", t: "	" })[c] ?? c);
  if (/^'(?:[^']|'')*'$/.test(text)) return text.slice(1, -1).replaceAll("''", "'");
  requireValue(/^[A-Za-z][A-Za-z0-9 _./-]*$/.test(text) && !reserved.test(text), source);
  return text;
}
function inline(text) {
  return text.trim() === "{}" ? /* @__PURE__ */ Object.create(null) : scalar(text);
}
function parseBlock(rows, cursor) {
  const { indent, body } = rows[cursor.at];
  const listed = body.startsWith("- ");
  const result = listed ? [] : /* @__PURE__ */ Object.create(null);
  while (cursor.at < rows.length && rows[cursor.at].indent >= indent) {
    const row = rows[cursor.at];
    requireValue(row.indent === indent && row.body.startsWith("- ") === listed, row.body);
    if (listed) {
      const element = row.body.slice(2);
      if (keyValue.test(element)) {
        rows[cursor.at] = { indent: indent + 2, body: element };
        result.push(parseBlock(rows, cursor));
      } else {
        result.push(inline(element));
        cursor.at++;
      }
    } else {
      const pair = keyValue.exec(row.body);
      requireValue(pair && !Object.hasOwn(result, pair[1]), row.body);
      cursor.at++;
      if (pair[2] !== void 0) result[pair[1]] = inline(pair[2]);
      else {
        requireValue(rows[cursor.at]?.indent > indent, row.body);
        result[pair[1]] = parseBlock(rows, cursor);
      }
    }
  }
  return result;
}
function frontmatter(page) {
  const header = /^---\n([\s\S]*?)^---[ \t]*(?:\n|$)/m.exec(page);
  requireValue(header?.index === 0, "front matter");
  const rows = header[1].split("\n").filter((row) => row.trim() && !row.trimStart().startsWith("#"));
  const data = /* @__PURE__ */ Object.create(null);
  let section2, item, inStages = false, empty;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i], body = row.trim(), indent = row.length - row.trimStart().length;
    let pair = keyValue.exec(body);
    if (indent === 0) {
      if (!pair) {
        requireValue(!inStages && ![...io, ...blocks].includes(body.split(":")[0]), row);
        continue;
      }
      inStages = pair[1] === "stages";
      if (inStages) {
        requireValue(!data.stages && pair[2] === void 0, row);
        data.stages = /* @__PURE__ */ Object.create(null);
        continue;
      }
      if (![...io, ...blocks].includes(pair[1])) continue;
      requireValue(!Object.hasOwn(data, pair[1]), row);
    } else if (inStages) {
      requireValue(!row.slice(0, indent).includes("	"), row);
      if (indent === 2) {
        requireValue(
          pair && ["states", "defaults", "transitions"].includes(pair[1]) && !Object.hasOwn(data.stages, pair[1]),
          row
        );
        section2 = pair[1];
        empty = pair[2] === "[]";
        requireValue(pair[2] === void 0 || empty && section2 !== "defaults", row);
        data.stages[section2] = section2 === "defaults" ? /* @__PURE__ */ Object.create(null) : [];
        item = void 0;
        continue;
      }
      requireValue(section2 && !empty, row);
      if (section2 === "defaults") {
        requireValue(indent === 4 && pair && !Object.hasOwn(data.stages.defaults, pair[1]), row);
        data.stages.defaults[pair[1]] = scalar(pair[2] ?? "");
        continue;
      }
      if (indent === 4 && body.startsWith("- ")) {
        item = /* @__PURE__ */ Object.create(null);
        data.stages[section2].push(item);
        pair = keyValue.exec(body.slice(2));
      } else requireValue(indent === 6 && item, row);
      requireValue(pair && !Object.hasOwn(item, pair[1]), row);
    } else continue;
    const [, key, text] = pair;
    const target = inStages ? item : data;
    const isBlock2 = !inStages ? blocks.includes(key) : section2 === "states" && (key === "with" || ["steps", "skills"].includes(key) && text === void 0);
    if (isBlock2) {
      const nested = [];
      const threshold = inStages ? 6 : 0;
      while (i + 1 < rows.length && rows[i + 1].length - rows[i + 1].trimStart().length > threshold) {
        const child = rows[++i], depth = child.length - child.trimStart().length;
        requireValue(!child.slice(0, depth).includes("	"), child);
        nested.push({ indent: depth, body: child.trim() });
      }
      requireValue(text === void 0 === !!nested.length, row);
      const cursor = { at: 0 };
      target[key] = nested.length ? parseBlock(nested, cursor) : inline(text);
      requireValue(cursor.at === nested.length, row);
      if (maps.includes(key) && !(key === "end" && typeof target[key] === "string"))
        requireValue(target[key] && typeof target[key] === "object" && !Array.isArray(target[key]), row);
      if (["skills", "steps"].includes(key)) requireValue(Array.isArray(target[key]), row);
    } else {
      target[key] = scalar(text ?? "");
      if (inStages && section2 === "states" && key === "rounds" && !/^[1-9][0-9]*$/.test(text))
        target[key] = text.trim();
      if (!inStages)
        requireValue(
          key === "output-hands-back" ? typeof target[key] === "string" : strings(target[key]),
          row
        );
    }
  }
  requireValue(Array.isArray(data.stages?.states), "states");
  for (const state of data.stages.states) {
    requireValue(typeof state.name === "string" && named.test(state.name), "stage name");
    if ("calls" in state) requireValue(typeof state.calls === "string" && named.test(state.calls), "calls");
    if ("wait" in state) requireValue(typeof state.wait === "boolean", "wait");
    if ("on-result" in state)
      requireValue(
        strings(state["on-result"]) && state["on-result"].every((x) => /^[A-Za-z][A-Za-z0-9_-]*=[a-z0-9][a-z0-9-]*$/.test(x)),
        "on-result"
      );
    if ("results" in state) requireValue(strings(state.results), "results");
  }
  for (const move of data.stages.transitions ?? [])
    requireValue("from" in move && "to" in move, "transition");
  return data;
}

// workflow-core/writer/document.mjs
var q = (value2) => JSON.stringify(value2, (_, v) => typeof v === "bigint" ? { integer: String(v) } : v);
function no(message, kind = "other") {
  throw Object.assign(Error(message), { kind });
}
var io2 = ["input-carries", "input-from", "output-results", "output-hands-back"];
var validName = (s) => typeof s === "string" && /^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(s);
var reservedName = /^(?:true|false|yes|no|on|off|null|nan|inf|[0-9].*)$/i;
function read({ path, text }) {
  const name2 = path.split("/")[1], page = text.replaceAll("\r\n", "\n");
  const h = frontmatter(page), stages = h.stages.states;
  for (const s of stages) {
    if ("rounds" in s) {
      const n = s.rounds;
      if ((typeof n === "number" && Number.isSafeInteger(n) || typeof n === "bigint") && n > 0)
        s.rounds = String(n);
      else delete s.rounds;
    }
    if (!s["feedback-to"] || s.tell) continue;
    const body = section(page, s.name);
    const line = clauses(body).find((c) => c.key === "feedback-to")?.value;
    if (line) {
      const tell = line.replace(/^\x60[^\x60]*\x60:?\s*/, "");
      if (tell !== "work rejected at `" + s.name + "` goes back here.") s.tell = tell;
    }
  }
  const lines = stages.slice(1).map((s, i) => ({
    from: stages[i].name,
    to: s.name,
    kind: "order"
  }));
  for (const s of stages)
    if (s["feedback-to"])
      lines.push({
        from: s.name,
        to: s["feedback-to"],
        kind: "feedback-to"
      });
  for (const m of h.stages.transitions || [])
    lines.push({
      ...m,
      kind: "transition"
    });
  return {
    name: name2,
    path: "docs/" + name2 + "/README.md",
    ...Object.fromEntries(
      [...io2, "description", "load", "on", "inputs", "outputs", "end"].filter((k) => k in h).map((k) => [k, h[k]])
    ),
    ...h.stages.defaults ? {
      defaults: h.stages.defaults
    } : {},
    stages,
    lines
  };
}
function visitBody(rows, first, visit3) {
  let fence;
  for (let i = first; i < rows.length; i++) {
    const marker = rows[i].match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim())
        fence = void 0;
    } else if (marker) fence = marker[1];
    else visit3(rows[i], i);
  }
  return fence;
}
function hasSeparator(text) {
  let found = false;
  visitBody(text.split("\n"), 0, (row) => {
    if (row === "---") found = true;
  });
  return found;
}
var waitSentence = (wait) => wait ? "Wait for its result." : "Do not wait for it.";
var handOffLead = (to) => `Open a card in ${to} (\`${to}\`).`;
function handOffSentence(to, wait) {
  return handOffLead(to) + " " + waitSentence(wait);
}
function updateHandOff(value2, target, action) {
  const match = /^Open a card in .+? \(`([^`]+)`\)\./.exec(value2);
  const lead = match && match[1] === target ? match[0] : "";
  const rest2 = value2.slice(lead.length);
  const [plain2] = rest2.split(/[\p{Quotation_Mark}\p{Ps}\p{Pe}\p{Pi}\p{Pf}ʼʻ՚*_~<>＜＞`]/u, 1);
  let found = false;
  const sentence = /(?:^|(?<=[.!?。！？]))([ \t]*)(?:Wait for its result\.|Do not wait for it\.)(?=$|[ \t]|(?!\p{Script=Latin})\p{L})/gu;
  const note = plain2.replace(sentence, (text, gap, start) => {
    if (start + text.length === plain2.length && plain2 !== rest2) return text;
    if (action.none || found) return gap.slice(1);
    found = true;
    return gap + waitSentence(action.wait);
  }) + rest2.slice(plain2.length);
  if (action.none) return lead ? { note: note.replace(/^ /, ""), detach: true } : { note };
  const opening = !lead || action.to === target ? lead : found ? handOffLead(action.to) : handOffSentence(action.to, action.wait);
  return { note: opening + note };
}
function sections2(page) {
  const rows = page.split("\n");
  const header = rows.findIndex((row, index) => index > 0 && /^---[ \t]*$/.test(row));
  const result = [];
  const fence = visitBody(rows, header + 1, (row, i) => {
    if (/^ {0,3}#{1,3}[ \t]/.test(row)) {
      if (result.length) result.at(-1).end = i;
      result.push({ name: row.match(/^### `([^`]+)`[ \t]*$/)?.[1], start: i, end: rows.length });
    }
  });
  if (fence && result.length) result.at(-1).openFence = true;
  return result;
}
function clauses(body) {
  const result = [];
  visitBody(body.split("\n"), 0, (row, index) => {
    const match = /^- \*\*(hands to|feedback-to|rounds|on-limit):\*\* (.*)$/.exec(row);
    if (match) result.push({ index, key: match[1], value: match[2], row });
  });
  return result;
}
function section(page, stage, strict = false) {
  const matches = sections2(page).filter((s) => s.name === stage);
  if (strict && matches.length !== 1)
    no("missing or duplicated stage section", matches.length === 0 ? "other" : "clauses");
  if (!matches.length) return "";
  return page.split("\n").slice(matches[0].start, matches[0].end).join("\n");
}
var instructions = "Write here what a worker does in this stage and what it hands on.";
function write({ path, text, action }) {
  if (!validName(action.workflow) || path !== "docs/" + action.workflow + "/README.md")
    no("workflow path mismatch");
  if (text !== null && (typeof text !== "string" || text.includes("\r") && /\r(?!\n)|(?<!\r)\n/.test(text)))
    no("invalid page or mixed line endings");
  const out = edit(text === null ? null : text.replaceAll("\r\n", "\n"), action);
  return text?.includes("\r\n") ? out.replaceAll("\n", "\r\n") : out;
}
function itemRange(rows, table, index) {
  const begin = rows.findIndex((row) => row.trimEnd() === "  " + table + ":");
  let seen = -1;
  for (let i = begin + 1; begin >= 0 && i < rows.length; i++) {
    if (!rows[i].trim() || rows[i].trimStart().startsWith("#")) continue;
    if (!rows[i].startsWith("    ")) break;
    if (!rows[i].startsWith("    - ") || ++seen !== index) continue;
    let end = i + 1;
    for (let j = end; j < rows.length; j++) {
      if (!rows[j].trim() || rows[j].trimStart().startsWith("#")) continue;
      if (!rows[j].startsWith("      ")) break;
      end = j + 1;
    }
    return [i, end];
  }
  throw Error("cannot locate " + table + " entry");
}
function edit(page, a) {
  const { kind, workflow } = a, path = "docs/" + workflow + "/README.md";
  if (kind === "add") {
    if (page !== null) no(path + " exists", "taken");
    return "---\ncommissioned-by: de flow add\nentity-type: task\nid-style: slug\nstages:\n  states:\n    - name: start\n      initial: true\n    - name: done\n      terminal: true\n---\n\n# " + workflow + "\n\n## Stages\n\n### `start`\n\n" + instructions + "\n\n### `done`\n\nThe end of the workflow: nothing more is done here.\n";
  }
  if (page === null) no("no workflow " + workflow + " under docs/", "gone");
  const eol = page.includes("\r\n") ? "\r\n" : "\n", rows = page.split(eol), h = frontmatter(page), states = h.stages.states, names = states.map((s2) => s2.name);
  const one = (text) => text.trim() && !/[\n\r]/.test(text) ? text.trim() : no("expected one line");
  const loc = (re) => rows.findIndex((s2) => re.test(s2));
  const src = () => rows.join(eol);
  if (kind === "io") {
    const values = [a.carries, a.from, a.results, a.handsBack];
    if (values.every((v) => v === void 0)) no("no input or output selected");
    for (const [items, pattern] of [
      [a.carries, /^[A-Za-z_][A-Za-z0-9_-]*$/],
      [a.results, /^[A-Za-z][A-Za-z0-9_-]*$/]
    ]) {
      if (items !== void 0 && (!Array.isArray(items) || items.some((item) => typeof item !== "string" || !pattern.test(item)) || new Set(items).size !== items.length))
        no("invalid names");
    }
    if (a.from !== void 0) {
      if (!Array.isArray(a.from) || new Set(a.from).size !== a.from.length) no("invalid openers");
      for (const who of a.from) {
        if (typeof who !== "string") no("invalid opener");
        if (["any", "person"].includes(who) || /^outside: [^\r\n]+$/.test(who) && who.slice(9).trim())
          continue;
        const names2 = who.split("/");
        if (names2.length !== 2 || !names2.every(validName)) no("invalid opener");
      }
    }
    for (let j = 0; j < 4; j++) {
      const v = values[j];
      if (v === void 0 || q(v) === q(h[io2[j]])) continue;
      const ix = io2.map((k) => rows.findIndex((r) => r.startsWith(k + ":")));
      const at = ix[j] >= 0 ? ix[j] : ix.slice(j + 1).find((i) => i >= 0) ?? (ix.slice(0, j).filter((i) => i >= 0).pop() ?? loc(/^stages:/) - 1) + 1;
      rows.splice(
        at,
        Number(ix[j] >= 0),
        io2[j] + ": " + (Array.isArray(v) ? "[" + v.map((x) => q(x)).join(", ") + "]" : q(one(v)))
      );
    }
    return src();
  }
  const stage = a.stage, idx = names.indexOf(stage);
  const range = (i) => itemRange(rows, "states", i);
  if (kind === "stage") {
    if (!validName(stage) || reservedName.test(stage))
      no("stage name is not unquoted text", "taken");
    if (idx >= 0) no("stage " + stage + " exists in " + path, "taken");
    const p = a.after ? names.indexOf(a.after) + 1 : states.findIndex((s2) => s2.terminal);
    if (a.after && (!p || states[p - 1].terminal)) no("invalid after");
    const pos = p < 0 ? names.length : p;
    const spans = sections2(page);
    if (spans.some((item) => item.name === stage)) no("stage " + stage + " exists in " + path, "taken");
    if (a.after) section(page, a.after, true);
    const next = spans.filter((item) => item.name === names[pos] && item.name);
    const prev = spans.filter((item) => item.name === names[pos - 1] && item.name);
    if (next.length > 1 || !next.length && prev.length !== 1) no("expected one neighbouring stage section");
    if (!next.length && prev[0].openFence) no("new stage would be inside a code fence", "clauses");
    const anchor = next[0]?.start ?? prev[0].end;
    const block = ["### `" + stage + "`", "", instructions];
    if (anchor < rows.length && (rows[anchor] || anchor < rows.length - 1)) block.push("");
    if (rows[anchor - 1]?.trim()) block.unshift("");
    if (anchor === rows.length && rows.at(-1) === "") block.push("");
    rows.splice(anchor, 0, ...block);
    rows.splice(pos ? range(pos - 1)[1] : range(0)[0], 0, "    - name: " + stage);
    return src();
  }
  if (kind === "branch") {
    const tx = h.stages.transitions || [], ix = tx.findIndex((t) => t.from === stage && t.to === a.to);
    if (ix < 0) no("no transition", "gone");
    if (tx[ix].label === a.text) return page;
    const [start, end] = itemRange(rows, "transitions", ix);
    const at = rows.findIndex((row, i) => i >= start && i < end && row.slice(6).startsWith("label:"));
    const lead = at === start ? "    - " : "      ";
    rows.splice(at < 0 ? end : at, Number(at >= 0), lead + "label: " + q(one(a.text)));
    return src();
  }
  if (idx < 0) no("no stage " + stage + " in " + path, "gone");
  const s = states[idx], patch = (k, lines) => {
    const [start, end] = range(idx);
    let i = rows.findIndex((r, j2) => j2 >= start && j2 < end && r.slice(6).startsWith(k + ":"));
    if (i < 0) i = end;
    let j = i < end ? i + 1 : i;
    while (j < end && /^        /.test(rows[j])) j++;
    const first = i === start && rows[i].startsWith("    - ");
    rows.splice(i, j - i, ...lines || []);
    if (first) {
      let lead = i;
      while (!rows[lead]?.trim() || rows[lead].trimStart().startsWith("#")) lead++;
      rows[lead] = "    - " + rows[lead].trimStart();
    }
  };
  const field = (k, v, encoding = q(v)) => {
    if (q(s[k]) !== q(v)) patch(k, v === void 0 ? null : ["      " + k + ": " + encoding]);
  };
  if (kind === "describe") field("description", one(a.text));
  if (kind === "if") field("if", a.text === void 0 ? void 0 : one(a.text));
  if (kind === "gate") {
    if (typeof a.on !== "boolean") no("expected a boolean gate");
    if (a.on || s.gate === true) field("gate", a.on || void 0);
  }
  if (kind === "skills") {
    const items = a.skills.map((x) => x.name);
    if (items.some((x) => !validSkillName(x))) no("invalid skill name");
    if (new Set(items).size !== items.length) no("duplicate skill");
    if (a.skills.some((x) => x.if !== void 0))
      patch("skills", [
        "      skills:",
        ...a.skills.flatMap(
          (x) => x.if === void 0 ? ["        - " + q(x.name)] : ["        - skill: " + q(x.name), "          if: " + q(one(x.if))]
        )
      ]);
    else field("skills", items.length ? items : void 0, "[" + items.map((x) => q(x)).join(", ") + "]");
  }
  if (kind === "call") {
    if (!a.none && !validName(a.to) || a.wait !== void 0 && typeof a.wait !== "boolean")
      no("invalid hand-off");
    if (a.on?.length && !a.wait) no("on needs wait");
    const answers = /* @__PURE__ */ new Set();
    for (const answer of a.on ?? []) {
      const parts2 = /^([A-Za-z][A-Za-z0-9_-]*)=(.+)$/.exec(answer);
      if (!parts2 || answers.has(parts2[1]) || parts2[2] !== "next" && !names.slice(0, idx).includes(parts2[2]))
        no("invalid answer");
      answers.add(parts2[1]);
    }
    const span = sections2(page).find((row) => row.name === s.name);
    if (span) {
      const body = rows.slice(span.start + 1, span.end).join("\n");
      for (const { key, value: value2, index } of clauses(body).reverse()) {
        if (key !== "hands to") continue;
        const { note, detach } = updateHandOff(value2, s.calls, a);
        const i = span.start + 1 + index;
        if (!note && a.none) rows.splice(i, rows[i + 1] === "" ? 2 : 1);
        else rows[i] = detach ? note : "- **hands to:** " + note;
      }
    }
    const vals = {
      calls: a.none ? void 0 : a.to,
      wait: a.none ? void 0 : !!a.wait,
      "on-result": a.on ?? (a.wait && s.calls === a.to && s["on-result"]?.length === 0 ? [] : void 0)
    };
    const [start, end] = range(idx);
    const pos = (k) => rows.findIndex((r, i) => i >= start && i < end && r.slice(6).startsWith(k + ":"));
    const kept = Object.keys(vals).filter((k) => vals[k] !== void 0 && pos(k) >= 0);
    const at = kept.length ? Math.max(...kept.map(pos)) + 1 : end, inserts = /* @__PURE__ */ new Map(), replaces = /* @__PURE__ */ new Map();
    const insert = (i, line) => inserts.set(i, [...inserts.get(i) || [], line]);
    for (const [k, v] of Object.entries(vals)) {
      if (q(s[k]) === q(v)) continue;
      const i = pos(k), line = "      " + k + ": " + (Array.isArray(v) ? "[" + v.map((x) => q(x)).join(", ") + "]" : q(v));
      if (i < 0) {
        if (v !== void 0) insert(at, line);
      } else replaces.set(i, v === void 0 ? [] : [rows[i].slice(0, 6) + line.slice(6)]);
    }
    if (a.none || a.noWith || a.with) {
      const inputs = a.with && Object.fromEntries(Object.entries(a.with).map(([key, value2]) => {
        const old = s.with?.[key];
        return [key, old != null && String(old) === value2 ? old : value2];
      }));
      const block = inputs ? ["      with:", ...Object.entries(inputs).map(([k, v]) => "        " + k + ": " + (typeof v === "bigint" ? String(v) : q(v)))] : [];
      const i = pos("with");
      if (i < 0) block.forEach((line) => insert(end, line));
      else if (q(s.with) !== q(inputs)) {
        replaces.set(i, block);
        for (let j = i + 1; j < rows.length; j++) {
          if (!rows[j].trim()) continue;
          if (/^ {8,}#/.test(rows[j])) no("move the comment in the with block before changing the hand-off");
          if (j >= end) break;
          if (rows[j].trimStart().startsWith("#")) continue;
          if (!/^        /.test(rows[j])) break;
          replaces.set(j, []);
        }
      }
    }
    for (const i of [.../* @__PURE__ */ new Set([...inserts.keys(), ...replaces.keys()])].sort((a2, b) => b - a2))
      rows.splice(i, Number(replaces.has(i)), ...inserts.get(i) || [], ...replaces.get(i) || []);
    if (!rows[start].startsWith("    - ")) {
      const first = rows.findIndex(
        (row, index) => index >= start && row.trim() && !row.trimStart().startsWith("#")
      );
      rows[first] = "    - " + rows[first].trimStart();
    }
  }
  const loop = ["back-to", "rounds", "on-limit", "tell", "no-loop"].includes(kind);
  if (loop) {
    const current = sections2(page).find((span2) => span2.name === stage);
    const old = section(page, stage, kind !== "no-loop" || current), target = kind === "back-to" ? a.to : s["feedback-to"];
    if (kind !== "no-loop" && !target) no("stage " + stage + " has no feedback-to: give --back-to", "no-line");
    if (kind === "back-to" && (names.indexOf(target) < 0 || names.indexOf(target) >= idx))
      no("--back-to " + target + " is not earlier than " + stage, "forward");
    let next = old;
    if (kind === "no-loop") {
      for (const k of [
        "feedback-to",
        "rounds",
        "on-limit",
        ...Object.hasOwn(s, "feedback-to") ? ["tell"] : []
      ])
        patch(k, null);
      const lines = old.split("\n");
      const gone = new Set(
        clauses(old).filter((c) => c.key !== "hands to").map((c) => c.index)
      );
      for (const first of [...gone]) {
        if (first <= 1 || gone.has(first - 1) || lines[first - 1].trim()) continue;
        let last = first;
        while (gone.has(last + 1)) last++;
        if (!lines[last + 1]?.trim()) gone.add(first - 1);
      }
      next = lines.filter((_, i) => !gone.has(i)).join("\n");
    } else {
      const k = kind === "rounds" ? "rounds" : kind === "on-limit" ? "on-limit" : "feedback-to", v = kind === "rounds" ? String(a.rounds) : kind === "on-limit" ? a.value : target;
      if (kind === "on-limit" && !["ask", "rethink", "close-rejected"].includes(v)) no("invalid on-limit");
      if (kind === "rounds" && (typeof a.rounds !== "string" || !/^[1-9][0-9]*$/.test(v)))
        no("invalid rounds");
      if (kind === "rounds") {
        const number = BigInt(v);
        field(k, Number.isSafeInteger(Number(number)) ? Number(number) : number, v);
      } else if (kind !== "tell") field(k, v, String(v));
      const message = kind === "tell" ? one(a.text) : k === "feedback-to" ? "work rejected at `" + stage + "` goes back here." : k === "rounds" ? "at most " + v + " returns; after that `on-limit` applies." : v === "ask" ? "when the returns are used up, stop and ask before any further return." : v === "close-rejected" ? "when the returns are used up, close the card as rejected without asking." : "when the returns are used up, answer PROTOCOL 10's three questions on the card, then run one last round on findings that each name their fix, re-align the scope, ask (the council first, PROTOCOL 12) or close the card as rejected.";
      const line = "- **" + k + ":** `" + v + "`: " + message;
      const found = clauses(old).filter((c) => c.key === k);
      if (found.length > 1) no("duplicate " + k + " clauses", "clauses");
      if (found.length) {
        const { index, value: value2 } = found[0];
        const lead = value2.match(/^`([^`]*)`/);
        const holds = lead ? lead[1] === String(v) : value2.split(/[^\w-]+/).includes(String(v));
        if (kind === "tell" || !holds) {
          const lines = old.split("\n");
          lines[index] = line;
          next = lines.join("\n");
        }
      } else {
        if (current.openFence)
          no("new clause would be inside a code fence", "clauses");
        const body = old.replace(/\n+$/, "");
        next = body + (body.split("\n").at(-1).startsWith("- ") ? "\n" : "\n\n") + line + (old.slice(body.length) || "\n");
      }
    }
    if (!old || old === next) return src();
    const span = sections2(src()).find((item) => item.name === stage);
    rows.splice(span.start, span.end - span.start, ...next.split("\n"));
    return src();
  }
  return src();
}

// workflow-core/writer/actions.json
var actions_default = {
  add: { command: "add", fields: { workflow: "string" } },
  make: { command: "make", fields: { workflow: "string", stage: "string", title: "string", firstTitle: "string", "lastStage?": "string" } },
  page: { command: "page", fields: { workflow: "string", "description?": "string", "entityType?": "string", "entityLabel?": "string", "entityLabelPlural?": "string", "trunk?": "string", "state?": "string", "load?": "[{file:string} | {skill:string}]", "concurrency?": "positive integer", "worktree?": "boolean" } },
  "workflow-title": { command: "workflow-title", fields: { workflow: "string", text: "string" } },
  purpose: { command: "purpose", fields: { workflow: "string", text: "string" } },
  stage: { command: "stage add", fields: { workflow: "string", stage: "string", "after?": "string" } },
  insert: { command: "insert", fields: { workflow: "string", stage: "string", after: "string", reach: "[{from:string,label:string}]" } },
  title: { command: "title", fields: { workflow: "string", stage: "string", text: "string" } },
  how: { command: "how", fields: { workflow: "string", stage: "string", text: "string" } },
  describe: { command: "set --description", fields: { workflow: "string", stage: "string", text: "string" } },
  gate: { command: "set --gate / --no-gate", fields: { workflow: "string", stage: "string", on: "boolean" } },
  if: { command: "set --if / --no-if", fields: { workflow: "string", stage: "string", "text?": "string" } },
  skills: { command: "set --skill / --no-skills", fields: { workflow: "string", stage: "string", skills: "[{name:string,if?:string}]" } },
  fresh: { command: "set --fresh / --no-fresh", fields: { workflow: "string", stage: "string", on: "boolean" } },
  worktree: { command: "set --worktree / --no-worktree", fields: { workflow: "string", stage: "string", on: "boolean" } },
  results: { command: "set --results / --no-results", fields: { workflow: "string", stage: "string", "results?": "string[]" } },
  joins: { command: "set --join / --no-joins", fields: { workflow: "string", stage: "string", joins: "[{extension:string,point:string}]" } },
  "back-to": { command: "loop --back-to", fields: { workflow: "string", stage: "string", to: "string" } },
  "return-to": { command: "return-to", fields: { workflow: "string", stage: "string", to: "string" } },
  rounds: { command: "loop --rounds", fields: { workflow: "string", stage: "string", rounds: "positive digits as a string" } },
  "on-limit": { command: "loop --on-limit", fields: { workflow: "string", stage: "string", value: "ask | rethink | close-rejected" } },
  tell: { command: "loop --tell", fields: { workflow: "string", stage: "string", text: "string" } },
  "no-loop": { command: "loop --none", fields: { workflow: "string", stage: "string" } },
  io: { command: "io", fields: { workflow: "string", "carries?": "string[]", "from?": "string[]", "results?": "string[]", "handsBack?": "string", "inputs?": "{key:string}" } },
  openers: { command: "openers", fields: { workflow: "string", from: "string[]" } },
  call: { command: "call", fields: { workflow: "string", stage: "string", "to?": "string", "wait?": "boolean", "on?": "string[]", "none?": "boolean", "with?": "{key:string}", "noWith?": "boolean" } },
  link: { command: "link", fields: { workflow: "string", stage: "string", to: "string", "wait?": "boolean", "on?": "string[]", "with?": "{key:string}" } },
  unlink: { command: "unlink", fields: { workflow: "string", stage: "string" } },
  branch: { command: "branch", fields: { workflow: "string", stage: "string", to: "string", text: "string" } },
  result: { command: "result", fields: { workflow: "string", stage: "string", label: "string", to: "stage name or null to remove" } },
  delete: { command: "delete", fields: { workflow: "string", stage: "string", routes: "{incoming:destination}", hand: "stage name or null" } }
};

// workflow-core/writer/problems.mjs
function wrongHandOff(pages, target, text) {
  if (!target || !text.split(/[^A-Za-z0-9_-]+/).includes(target)) return true;
  for (const [, name2] of text.matchAll(/`([^`]+)`/g)) {
    if (name2 !== target && typeof pages[`docs/${name2}/README.md`] === "string") return true;
  }
  return false;
}
function problems(pages, workflow) {
  const path = `docs/${workflow}/README.md`;
  const issues = [];
  const report = (code, fields = {}) => issues.push({ path, code, ...fields });
  try {
    const text = pages[path].replaceAll("\r\n", "\n");
    const header = frontmatter(text);
    const headings = sections2(text), lines = text.split("\n");
    const stages = header.stages.states;
    for (const [i, state] of stages.entries()) {
      const stage = state.name;
      const spans = headings.filter((h) => h.name === stage);
      if (spans.length !== 1) report("section", { stage });
      if (spans.length) {
        const { start, end } = spans[0];
        const body = lines.slice(start + 1, end).join("\n");
        if (clauses(body).some((c) => c.key === "hands to" && wrongHandOff(pages, state.calls, c.value)))
          report("hand-text", { stage });
      }
      if ("feedback-to" in state && !stages.slice(0, i).some((s) => s.name === state["feedback-to"]))
        report("return-target", { stage, target: state["feedback-to"] });
      if ("rounds" in state && !((typeof state.rounds === "bigint" || Number.isInteger(state.rounds)) && state.rounds > 0))
        report("rounds", { stage, value: state.rounds });
      if (state["on-result"] && !(state.calls && state.wait)) report("unexpected-results", { stage });
      if (!state.calls) continue;
      const target = state.calls;
      const called = pages[`docs/${target}/README.md`];
      if (typeof called !== "string") {
        report("missing-workflow", { stage, target });
        continue;
      }
      let other;
      try {
        other = frontmatter(called.replaceAll("\r\n", "\n"));
      } catch {
        report("unreadable-workflow", { stage, target });
        continue;
      }
      const valid = other["input-from"] ?? [];
      if (!valid.includes("any") && !valid.includes(workflow + "/" + stage))
        report("missing-opener", { stage, target });
      if (state.with && other.inputs) {
        for (const key of /* @__PURE__ */ new Set([...Object.keys(state.with), ...Object.keys(other.inputs)]))
          if (Object.hasOwn(state.with, key) !== Object.hasOwn(other.inputs, key))
            report("input", { stage, target, key });
      }
      const results = other["output-results"] ?? [];
      const answers = (state["on-result"] ?? []).map((pair) => pair.split("=")[0]);
      for (const result of answers)
        if (!results.includes(result)) report("unknown-result", { stage, target, result });
      if (state.wait) {
        for (const result of results)
          if (!answers.includes(result)) report("unanswered-result", { stage, target, result });
      }
    }
  } catch {
    report("unreadable-page");
  }
  return issues;
}

// workflow-core/writer/actions.mjs
var pathOf = (name2) => `docs/${name2}/README.md`;
var namePattern = /^[a-z0-9][a-z0-9-]*[a-z0-9]$/;
var legacy = new Set(
  "add stage io call describe if gate skills branch back-to rounds on-limit tell no-loop".split(" ")
);
function requireEdit(condition, message, kind = "other") {
  if (!condition) throw Object.assign(Error(message), { kind });
}
function name(value2) {
  requireEdit(typeof value2 === "string" && namePattern.test(value2), "invalid workflow or stage name");
  return value2;
}
function singleSection(text) {
  const probe = sections2("---\n---\n### `probe`\n" + text);
  return probe.length === 1 && !probe[0].openFence;
}
function checkLineBreaks(value2) {
  if (typeof value2 === "string")
    requireEdit(!/[\r\n\v\f\x1c-\x1e\x85\u2028\u2029]/.test(value2), "remove the line break from this one-line field", "line-break");
  else if (value2 && typeof value2 === "object") Object.values(value2).forEach(checkLineBreaks);
}
function oneLine(value2) {
  requireEdit(typeof value2 === "string" && value2.trim(), "expected one line");
  return value2.trim();
}
function blockEnd(rows, start, indent) {
  let end = start + 1;
  for (let i = end; i < rows.length; i++) {
    if (!rows[i].trim() || rows[i].trimStart().startsWith("#")) continue;
    if (rows[i].search(/\S/) <= indent) break;
    end = i + 1;
  }
  return end;
}
var indentOf = (row) => row.length - row.trimStart().length;
function commented(rows, first) {
  const indent = indentOf(rows[first]);
  const end = blockEnd(rows, first, indent);
  const isComment = (row) => row.trimStart().startsWith("#");
  if (rows.slice(first, end).some(isComment)) return true;
  for (let i = end; i < rows.length; i++) {
    if (!rows[i].trim()) continue;
    if (!isComment(rows[i])) return false;
    if (indentOf(rows[i]) > indent) return true;
  }
  return false;
}
var plain = (word) => /^[A-Za-z][A-Za-z0-9_./-]*$/.test(word) && !/^(?:true|false|yes|no|on|off|null|nan|inf|y|n)$/i.test(word) ? word : JSON.stringify(word);
var timer = (entry) => "outside: " + (entry.name ?? entry.cron);
var quoted = (items) => "[" + items.map((item) => JSON.stringify(item)).join(", ") + "]";
var sameItems = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
function freeText(value2) {
  requireEdit(!/[\x00-\x08\x0e-\x1f\x7f]/.test(oneLine(value2)), "remove the control character");
  return value2.trim();
}
var commentAfter = (row) => /(?:^|\s)#/.test(row.replace(/^([^:]*:\s*)(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')/, "$1"));
function textOf(source) {
  try {
    const value2 = scalar(source, false);
    return typeof value2 === "string" ? value2 : void 0;
  } catch {
    return void 0;
  }
}
function past(rows, at, indent) {
  for (let i = at; i < rows.length; i++) {
    if (!rows[i].trim()) continue;
    if (!rows[i].trimStart().startsWith("#") || indentOf(rows[i]) <= indent) break;
    at = i + 1;
  }
  return at;
}
var pageKeys = [
  "commissioned-by",
  "title",
  "entity-type",
  "id-style",
  "entity-label",
  "entity-label-plural",
  "trunk",
  "adr-path",
  "migrations-path",
  "extensions",
  "state",
  "generated-from",
  "input-carries",
  "input-from",
  "output-results",
  "output-hands-back",
  "description",
  "load",
  "on",
  "inputs",
  "outputs",
  "stages"
];
var pageFields = {
  description: "description",
  entityType: "entity-type",
  entityLabel: "entity-label",
  entityLabelPlural: "entity-label-plural",
  trunk: "trunk",
  state: "state"
};
var extensionName = /^[a-z][a-z0-9-]*$/;
var same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function children(rows, at) {
  const end = blockEnd(rows, at, indentOf(rows[at]));
  const nested = [];
  for (let i = at + 1; i < end; i++)
    if (rows[i].trim() && !rows[i].trimStart().startsWith("#")) nested.push(i);
  const indent = nested.length ? indentOf(rows[nested[0]]) : indentOf(rows[at]) + 2;
  return { end, pad: " ".repeat(indent), lines: nested.filter((i) => indentOf(rows[i]) === indent) };
}
var keyed = (rows, at, key) => children(rows, at).lines.find((i) => rows[i].trimStart().startsWith(key + ":"));
function openKey(rows, at, key) {
  let i = keyed(rows, at, key);
  if (i === void 0) {
    const { pad, end } = children(rows, at);
    rows.splice(i = end, 0, pad + key + ":");
  } else rows[i] = rows[i].replace(/: *\{\} *$/, ":");
  return i;
}
function closeEmpty(rows, at, empty = " {}") {
  if (rows[at].trimEnd().endsWith(":") && !children(rows, at).lines.length) rows[at] += empty;
}
function relist(rows, at, present, wanted, { lines, key = (entry) => entry, known = [] }) {
  if (/^[^:]*: *\[/.test(rows[at])) {
    rows[at] = rows[at].replace(/\[.*$/, () => quoted(wanted));
    return;
  }
  const starts = children(rows, at).lines;
  requireEdit(starts.length === present.length, "cannot locate list entries");
  const missing = new Set(wanted);
  const dropped = present.flatMap((entry, n) => missing.delete(key(entry)) ? [] : [[entry, starts[n]]]);
  for (const [entry, first] of dropped.reverse()) {
    requireEdit(
      typeof entry !== "object" || Object.keys(entry).every((k) => known.includes(k)),
      "the opener " + key(entry) + " has additional settings"
    );
    requireEdit(!commented(rows, first), "move the comment before removing " + key(entry), "comment");
    rows.splice(first, blockEnd(rows, first, indentOf(rows[first])) - first);
  }
  const { end, pad } = children(rows, at);
  rows.splice(end, 0, ...[...missing].flatMap(lines).map((line) => pad + line));
}
var DocumentSet = class {
  constructor(pages) {
    this.pages = { ...pages };
  }
  page(workflow) {
    const path = pathOf(name(workflow));
    requireEdit(Object.hasOwn(this.pages, path), "missing base page " + path);
    const text = this.pages[path];
    requireEdit(text == null || typeof text === "string" && !(text.includes("\r") && /\r(?!\n)|(?<!\r)\n/.test(text)), "invalid page or mixed line endings");
    return text;
  }
  model(workflow) {
    const text = this.page(workflow);
    requireEdit(typeof text === "string", "workflow " + workflow + " does not exist", "gone");
    return read({ path: pathOf(workflow), text });
  }
  patch(workflow, pattern, replacement) {
    const original = this.page(workflow);
    const text = original.replaceAll("\r\n", "\n");
    requireEdit(pattern.test(text), "cannot locate lines to edit in " + pathOf(workflow));
    const after = text.replace(pattern, replacement);
    this.pages[pathOf(workflow)] = original.includes("\r\n") ? after.replaceAll("\n", "\r\n") : after;
  }
  section(workflow, stage, replace, repair = false) {
    const page = this.page(workflow);
    const newline = page.includes("\r\n") ? "\r\n" : "\n";
    const rows = page.split(newline);
    const spans = sections2(rows.join("\n")).filter((s) => s.name === stage);
    requireEdit(spans.length === 1 && (repair || !spans[0].openFence), "missing, duplicated or unclosed stage section", "clauses");
    if (repair && spans[0].openFence) {
      const next = rows.findIndex((line, i) => i > spans[0].start && /^ {0,3}#{1,3}\s/.test(line));
      if (next >= 0) spans[0].end = next;
    }
    const { start, end } = spans[0];
    const tail = rows.slice(end).join(newline);
    const body = rows.slice(start + 1, end).join("\n") + (end < rows.length ? "\n" : "");
    const text = replace(spans[0], rows[start] + "\n", body);
    this.pages[pathOf(workflow)] = rows.slice(0, start).join(newline) + newline + text.replaceAll("\n", newline) + tail;
  }
  item(workflow, table, index, update) {
    const page = this.page(workflow);
    const newline = page.includes("\r\n") ? "\r\n" : "\n";
    const rows = page.split(newline);
    const [start, end] = itemRange(rows, table, index);
    rows.splice(start, end - start, ...update(rows.slice(start, end)));
    this.pages[pathOf(workflow)] = rows.join(newline);
  }
  field(action) {
    const path = pathOf(action.workflow);
    this.pages[path] = write({ path, text: this.page(action.workflow), action });
  }
  // A page may state these fields a second time in blocks (docs/adr/0012); `check` compares the two.
  restate(workflow, action) {
    const model = this.model(workflow);
    const page = this.page(workflow);
    const newline = page.includes("\r\n") ? "\r\n" : "\n";
    const rows = page.split(newline);
    const said = (field, key) => action[field] === void 0 ? void 0 : model[key];
    const carries = said("carries", "input-carries"), from = said("from", "input-from"), results = said("results", "output-results"), handsBack = said("handsBack", "output-hands-back");
    const block = (key, value2, update) => {
      if (value2 === void 0 || !model[key]) return;
      const at = rows.findIndex((row) => row.startsWith(key + ":"));
      rows[at] = rows[at].replace(/: *\{\} *$/, ":");
      update(at);
      closeEmpty(rows, at);
    };
    block("inputs", carries, (at) => {
      for (const key of Object.keys(model.inputs)) {
        if (carries.includes(key)) continue;
        const first = keyed(rows, at, key);
        requireEdit(!commented(rows, first), "move the comment before removing " + key, "comment");
        rows.splice(first, blockEnd(rows, first, indentOf(rows[first])) - first);
      }
      for (const key of carries) {
        if (Object.hasOwn(model.inputs, key)) continue;
        const { end, pad } = children(rows, at);
        rows.splice(end, 0, pad + key + ": {}");
      }
    });
    block("on", from, (at) => {
      const manual = keyed(rows, at, "workflow_dispatch");
      if (from.includes("person") && manual === void 0)
        rows.splice(at + 1, 0, children(rows, at).pad + "workflow_dispatch: {}");
      else if (!from.includes("person") && manual !== void 0) {
        requireEdit(!Object.keys(model.on.workflow_dispatch ?? {}).length, "this manual opener has additional settings");
        requireEdit(!commented(rows, manual), "move the comment before removing person", "comment");
        rows.splice(manual, 1);
      }
      const calls = from.filter((who) => who !== "person" && !who.startsWith("outside: "));
      const listed = model.on.workflow_call?.from ?? [];
      requireEdit(Array.isArray(listed), "invalid workflow_call.from");
      const caller = (entry) => typeof entry === "string" ? entry : entry.flow + "/" + entry.step;
      if (!sameItems(listed.map(caller), calls)) {
        const call = openKey(rows, at, "workflow_call");
        const list = openKey(rows, call, "from");
        relist(rows, list, listed, calls, {
          key: caller,
          known: ["flow", "step"],
          lines: (who) => {
            const [flow, step] = who.split("/");
            return step ? ["- flow: " + plain(flow), "  step: " + plain(step)] : ["- " + plain(who)];
          }
        });
        if (rows[list].trimEnd().endsWith(":") && !children(rows, list).lines.length) rows.splice(list, 1);
        closeEmpty(rows, call);
      }
      const outside = from.filter((who) => who.startsWith("outside: "));
      const timed = model.on.schedule ?? [];
      requireEdit(Array.isArray(timed) && timed.every((entry) => typeof entry === "object"), "invalid on.schedule");
      if (!sameItems(timed.map(timer), outside)) {
        const list = openKey(rows, at, "schedule");
        rows[list] = rows[list].replace(/: *\[ *\] *$/, ":");
        relist(rows, list, timed, outside, {
          key: timer,
          known: ["name"],
          lines: (who) => ["- name: " + JSON.stringify(who.slice("outside: ".length))]
        });
        if (!children(rows, list).lines.length) rows.splice(list, 1);
      }
    });
    block("outputs", results ?? handsBack, (at) => {
      if (!Object.keys(model.outputs).length) {
        const { end, pad } = children(rows, at);
        rows.splice(
          end,
          0,
          pad + "results: " + quoted(model["output-results"] ?? []),
          pad + "description: " + JSON.stringify(model["output-hands-back"] ?? "")
        );
        return;
      }
      const stated = (key, value2) => value2 !== void 0 && Object.hasOwn(model.outputs, key);
      const put = (key, text) => {
        const i = keyed(rows, at, key);
        requireEdit(blockEnd(rows, i, indentOf(rows[i])) === i + 1, "outputs." + key + " has additional settings");
        rows[i] = rows[i].replace(/:.*$/, () => ": " + text);
      };
      if (stated("results", results)) {
        const present = model.outputs.results;
        if (!Array.isArray(present)) put("results", quoted(results));
        else if (!sameItems(present, results)) {
          const list = keyed(rows, at, "results");
          relist(rows, list, present, results, { lines: (result) => ["- " + JSON.stringify(result)] });
          closeEmpty(rows, list, " []");
        }
      }
      if (stated("description", handsBack) && model.outputs.description !== handsBack)
        put("description", JSON.stringify(handsBack));
    });
    this.pages[pathOf(workflow)] = rows.join(newline);
  }
  // see docs/adr/0027-a-command-may-write-any-field-of-a-workflow-page.md
  pageFields(workflow, action) {
    const model = this.model(workflow);
    const page = this.page(workflow);
    const newline = page.includes("\r\n") ? "\r\n" : "\n";
    const rows = page.split(newline);
    const header = () => rows.findIndex((row, i) => i > 0 && /^---[ \t]*$/.test(row));
    const rowOf = (key) => rows.findIndex((row, i) => i < header() && row.startsWith(key + ":"));
    const above = (at) => {
      const indent = indentOf(rows[at]);
      while (rows[at - 1]?.trimStart().startsWith("#") && indentOf(rows[at - 1]) <= indent) at--;
      return at;
    };
    const add = (key, lines) => {
      const next = pageKeys.slice(pageKeys.indexOf(key) + 1).map(rowOf).find((at) => at >= 0) ?? header();
      rows.splice(above(next), 0, ...lines);
    };
    const named2 = [...Object.keys(pageFields), "load", "concurrency", "worktree"];
    requireEdit(named2.some((field) => action[field] !== void 0), "name a field");
    for (const [field, key] of Object.entries(pageFields)) {
      if (action[field] === void 0) continue;
      const value2 = freeText(action[field]);
      const hidden = /^\.[A-Za-z][A-Za-z0-9_./-]*$/.test(value2) && !/^\.(?:nan|inf)$/i.test(value2);
      const line = key + ": " + (key === "description" ? JSON.stringify(value2) : hidden ? value2 : plain(value2));
      const at = rowOf(key);
      if (at < 0) {
        add(key, [line]);
        continue;
      }
      const old = rows[at].slice(key.length + 1).trim();
      if (old === line.slice(key.length + 2) || textOf(old) === value2) continue;
      requireEdit(!commentAfter(rows[at]), "move the comment before changing " + key, "comment");
      requireEdit(blockEnd(rows, at, 0) === at + 1, key + " has additional settings");
      rows[at] = line;
    }
    if (action.load !== void 0) {
      requireEdit(Array.isArray(action.load) && action.load.length, "name what the page loads");
      const entries = action.load.map((entry) => {
        const [kind, ...more] = Object.keys(entry ?? {});
        requireEdit(!more.length && (kind === "file" || kind === "skill"), "a load entry is a file or a skill");
        return [kind, freeText(entry[kind])];
      });
      const lines = ["load:", ...entries.map(([kind, value2]) => "  - " + kind + ": " + plain(value2))];
      const present = model.load === void 0 ? void 0 : [model.load].flat().map((entry) => Object.entries(entry));
      const at = rowOf("load");
      if (at < 0) add("load", lines);
      else if (!same(present, entries.map((entry) => [entry]))) {
        requireEdit(!commented(rows, at) && !commentAfter(rows[at]), "move the comment before changing load", "comment");
        requireEdit(
          present.every((keys) => keys.length === 1 && ["file", "skill"].includes(keys[0][0])),
          "load has additional settings"
        );
        rows.splice(at, blockEnd(rows, at, 0) - at, ...lines);
      }
    }
    const defaults = ["concurrency", "worktree"].filter((key) => action[key] !== void 0);
    if (defaults.length) {
      requireEdit(
        action.concurrency === void 0 || Number.isSafeInteger(action.concurrency) && action.concurrency > 0 && action.concurrency <= 999999999,
        "concurrency is a whole number from 1 to 999999999"
      );
      requireEdit(action.worktree === void 0 || typeof action.worktree === "boolean", "expected a boolean worktree");
      const stages = rowOf("stages");
      let at = rows.findIndex((row, i) => i > stages && row.startsWith("  defaults:"));
      if (at < 0 || at > header()) {
        const states = rows.findIndex((row, i) => i > stages && row.startsWith("  states:"));
        rows.splice(at = above(states), 0, "  defaults:");
      }
      rows[at] = rows[at].replace(/: *\{\} *$/, ":");
      for (const key of defaults) {
        if (model.defaults?.[key] === action[key]) continue;
        const i = keyed(rows, at, key);
        const line = key + ": " + action[key];
        if (i === void 0) {
          const { end, pad } = children(rows, at);
          rows.splice(past(rows, end, pad.length), 0, pad + line);
        } else rows[i] = " ".repeat(indentOf(rows[i])) + line;
      }
    }
    this.pages[pathOf(workflow)] = rows.join(newline);
  }
  // Replace one key of a stage entry with `lines`, or remove it. The whole page is searched, so that a
  // comment indented under the stage's last line is seen.
  stageKey(workflow, index, key, lines = []) {
    const page = this.page(workflow);
    const newline = page.includes("\r\n") ? "\r\n" : "\n";
    const rows = page.split(newline);
    const [start, end] = itemRange(rows, "states", index);
    const at = rows.findIndex((row, i) => i >= start && i < end && row.slice(6).startsWith(key + ":"));
    if (at < 0) rows.splice(past(rows, end, 6), 0, ...lines);
    else {
      requireEdit(indentOf(rows[at]) === 6, "move " + key + " below the stage name");
      requireEdit(!commented(rows, at), "move the comment before changing " + key, "comment");
      rows.splice(at, blockEnd(rows, at, 6) - at, ...lines);
    }
    this.pages[pathOf(workflow)] = rows.join(newline);
  }
  stageField(action, model, state) {
    const { kind, workflow } = action;
    const write2 = (key, lines) => this.stageKey(workflow, model.stages.indexOf(state), key, lines);
    const flag = (key, value2) => {
      if (state[key] !== value2) write2(key, value2 === void 0 ? [] : ["      " + key + ": " + value2]);
    };
    if (kind === "fresh" || kind === "worktree") {
      requireEdit(typeof action.on === "boolean", "expected a boolean " + kind);
      if (action.on) flag(kind, true);
      else if (kind === "fresh") flag(kind, void 0);
      else if (model.defaults?.worktree === true) flag(kind, false);
      else if (state[kind] === true) flag(kind, void 0);
      return;
    }
    if (kind === "results") {
      const results = action.results;
      requireEdit(results === void 0 || Array.isArray(results) && new Set(results).size === results.length && results.every((word) => typeof word === "string" && /^[A-Za-z][A-Za-z0-9_-]*$/.test(word)), "invalid names");
      if (!same(state.results, results)) write2("results", results && ["      results: " + quoted(results)]);
      return;
    }
    const { joins } = action;
    requireEdit(Array.isArray(joins) && joins.every((join) => extensionName.test(join?.extension ?? "") && extensionName.test(join.point ?? "")), "name each extension and point");
    requireEdit(new Set(joins.map((join) => join.extension + "@" + join.point)).size === joins.length, "duplicate join");
    const present = [state.steps ?? []].flat();
    const wanted = joins.map((join) => [join.extension, "extensions." + join.extension, join.point]);
    if (same(present.map((step) => [step.uses, step.if, step.at]), wanted) && present.every((step) => Object.keys(step).length === 3))
      return;
    requireEdit(present.every((step) => Object.keys(step).every((key) => ["uses", "if", "at"].includes(key)) && step.if === "extensions." + step.uses), "steps has settings this command cannot write");
    write2("steps", wanted.length ? ["      steps:", ...wanted.flatMap(([uses, when, point]) => ["        - uses: " + plain(uses), "          if: " + JSON.stringify(when), "          at: " + plain(point)])] : []);
  }
  describeInputs(workflow, texts) {
    const model = this.model(workflow);
    const page = this.page(workflow);
    const newline = page.includes("\r\n") ? "\r\n" : "\n";
    const rows = page.split(newline);
    requireEdit(model.inputs, "the page has no inputs block");
    const top = rows.findIndex((row) => row.startsWith("inputs:"));
    for (const [name2, given] of Object.entries(texts)) {
      requireEdit(Object.hasOwn(model.inputs, name2), name2 + " is not an input of " + workflow);
      const text = freeText(given);
      const entry = model.inputs[name2];
      requireEdit(typeof entry === "object", "input " + name2 + " is not a map");
      if (entry.description === text) continue;
      const at = openKey(rows, top, name2);
      const line = "description: " + JSON.stringify(text);
      const i = keyed(rows, at, "description");
      if (i === void 0) {
        const { end, pad } = children(rows, at);
        rows.splice(past(rows, end, pad.length), 0, pad + line);
      } else {
        requireEdit(blockEnd(rows, i, indentOf(rows[i])) === i + 1, "description has additional settings");
        rows[i] = " ".repeat(indentOf(rows[i])) + line;
      }
    }
    this.pages[pathOf(workflow)] = rows.join(newline);
  }
  opener(target, workflow, stage, admit) {
    const key = workflow + "/" + stage;
    const model = this.model(target);
    const listed = model.on?.workflow_call?.from ?? [];
    requireEdit(Array.isArray(listed), "invalid workflow_call.from");
    const keys = listed.map((entry) => typeof entry === "string" ? entry : entry.flow + "/" + entry.step);
    const from = model["input-from"] ?? [
      ...keys,
      ...(model.on?.schedule ?? []).map(timer),
      ...model.on && Object.hasOwn(model.on, "workflow_dispatch") ? ["person"] : []
    ];
    const marker = "# de flow: inferred input-from";
    const original = this.page(target);
    if (from.includes(key) !== admit || !model["input-from"] && admit) {
      const keep = from.filter((entry) => entry !== key);
      this.field({ kind: "io", workflow: target, from: admit ? [...keep, key] : keep });
      if (!model["input-from"]) this.patch(target, /^input-from:/m, () => marker + " " + JSON.stringify(from) + "\ninput-from:");
      if (!admit && original.split(/\r?\n/).includes(marker + " " + JSON.stringify(keep))) {
        const inferred = [...keys.filter((who) => who !== key), ...(model.on?.schedule ?? []).map(timer), ...model.on && "workflow_dispatch" in model.on ? ["person"] : []];
        if (keep.every((who) => inferred.includes(who)) && inferred.every((who) => keep.includes(who))) {
          this.patch(target, /^# de flow: inferred input-from [^\n]*\ninput-from:[^\n]*\n/m, () => "");
        }
      }
    }
    if (!model.on || keys.includes(key) === admit) return;
    const page = this.page(target);
    const newline = page.includes("\r\n") ? "\r\n" : "\n";
    const rows = page.split(newline);
    const on = rows.findIndex((line) => /^on:/.test(line));
    const find = (start, indent, pattern) => {
      const end = blockEnd(rows, start, indent);
      return rows.findIndex((line, i) => i > start && i < end && pattern.test(line));
    };
    const call = find(on, 0, /^  workflow_call:/);
    const openers = call < 0 ? -1 : find(call, 2, /^    from:/);
    const pair = ["      - flow: " + plain(workflow), "        step: " + plain(stage)];
    if (call < 0) {
      rows[on] = "on:";
      rows.splice(on + 1, 0, "  # de flow: inferred workflow_call", "  workflow_call:", "    from:", ...pair);
    } else if (openers < 0) {
      rows[call] = "  workflow_call:";
      rows.splice(call + 1, 0, "    from:", ...pair);
    } else if (/^    from: +\[/.test(rows[openers])) {
      const remaining = keys.filter((who) => who !== key);
      if (admit) remaining.push(key);
      rows[openers] = "    from: [" + remaining.map((who) => JSON.stringify(who)).join(", ") + "]";
    } else if (admit) {
      rows.splice(blockEnd(rows, openers, 4), 0, ...pair);
    } else if (keys.length === 1) {
      const onlyCallKey = Object.keys(model.on.workflow_call).length === 1;
      const first = openers;
      rows.splice(first, blockEnd(rows, openers, 4) - first);
      if (onlyCallKey && rows[call - 1] === "  # de flow: inferred workflow_call") {
        rows.splice(call - 1, 2);
        if (Object.keys(model.on).length === 1) rows[on] = "on: {}";
      } else if (onlyCallKey) rows[call] = "  workflow_call: {}";
    } else {
      const end = blockEnd(rows, openers, 4);
      const entries = [];
      for (let i = openers + 1; i < end; i++) if (/^      - /.test(rows[i])) entries.push(i);
      requireEdit(entries.length === keys.length, "cannot locate workflow_call.from entries");
      const first = entries[keys.indexOf(key)];
      rows.splice(first, blockEnd(rows, first, 6) - first);
    }
    this.pages[pathOf(target)] = rows.join(newline);
  }
  link(action, state) {
    const { workflow, stage, to } = action;
    const linking = action.kind === "link";
    if (linking) {
      name(to);
      requireEdit(
        to !== workflow && (!state.calls || state.calls === to),
        "unlink the existing target first"
      );
      if (state.calls !== to || this.pages[pathOf(to)] != null) this.opener(to, workflow, stage, true);
    } else if (state.calls && this.pages[pathOf(state.calls)] != null) {
      this.opener(state.calls, workflow, stage, false);
    }
    this.field(linking ? { ...action, kind: "call" } : { kind: "call", workflow, stage, none: true });
    this.section(workflow, stage, (_, heading, body) => {
      if (!linking || clauses(body).some((c) => c.key === "hands to")) return heading + body;
      const clause = "- **hands to:** " + handOffSentence(to, action.wait) + "\n\n";
      return heading + body + (body && !body.endsWith("\n") ? "\n" : "") + clause;
    });
  }
  route(workflow, edge, destination) {
    const transitions = this.model(workflow).lines.filter((line) => line.kind === "transition");
    const at = transitions.findIndex(
      (line) => line.from === edge.from && line.to === edge.to && line.label === edge.label
    );
    requireEdit(at >= 0, "incoming result disappeared");
    this.item(
      workflow,
      "transitions",
      at,
      (rows) => rows.map((row) => row.slice(6).startsWith("to:") ? row.slice(0, 6) + "to: " + destination : row)
    );
  }
  result(action, model, state) {
    requireEdit(!state.terminal, "a terminal stage cannot send a result");
    const { workflow, stage, to } = action, label = oneLine(action.label);
    requireEdit(to == null || model.stages.some((s) => s.name === to), "choose a surviving step");
    const transitions = model.lines.filter((l) => l.kind === "transition");
    const matches = transitions.filter((l) => l.from === stage && l.label === label);
    let keptNext;
    requireEdit(matches.length <= 1, "result has more than one line");
    const answer = state["on-result"]?.some((p) => p.split("=")[0] === label);
    if (answer || state.wait && this.pages[pathOf(state.calls)] != null && this.model(state.calls)["output-results"]?.includes(label)) {
      const on = (state["on-result"] ?? []).filter((p) => p.split("=")[0] !== label);
      if (to != null) on.push(label + "=" + (model.stages[model.stages.indexOf(state) + 1]?.name === to ? "next" : to));
      this.field({ kind: "call", workflow, stage, to: state.calls, wait: true, on });
    } else if (label === "REJECTED" && state["feedback-to"] && !matches.length) {
      requireEdit(to != null, "choose where a rejected card returns");
      this.rerouteReturn(workflow, state, to);
    } else if (matches.length && to != null) this.route(workflow, matches[0], to);
    else if (matches.length) {
      this.item(workflow, "transitions", transitions.indexOf(matches[0]), (rows) => {
        requireEdit(!rows.some((r) => r.trimStart().startsWith("#")), "move the comment before removing the result");
        return [];
      });
      if (transitions.length === 1) this.patch(workflow, /^  transitions:[ \t]*$/m, () => "  transitions: []");
    } else if (to != null) {
      const next = model.stages[model.stages.indexOf(state) + 1]?.name;
      const named2 = state.results ? state.results.length > 0 : !!state["feedback-to"];
      if (next && (named2 || to !== next) && label !== "PASSED" && !state.terminal && !state.wait && !transitions.some((l) => l.from === stage)) {
        keptNext = next;
      }
      const route = (word, target) => ["    - from: " + stage, "      to: " + target, "      label: " + JSON.stringify(word)];
      const rows = route(label, to);
      if (keptNext) rows.push(...route("PASSED", keptNext));
      if (transitions.length) this.item(workflow, "transitions", transitions.length - 1, (last) => [...last, ...rows]);
      else if (/^  transitions: *\[\] *$/m.test(this.page(workflow))) this.patch(workflow, /^  transitions: *\[\] *$/m, () => "  transitions:\n" + rows.join("\n"));
      else this.patch(workflow, /^stages:[ \t]*$/m, () => "stages:\n  transitions:\n" + rows.join("\n"));
    }
    if (state.results) {
      const results = to == null ? state.results.filter((r) => r !== label) : [...state.results];
      if (to != null && !results.includes(label)) results.push(label);
      if (keptNext && !results.includes("PASSED")) results.push("PASSED");
      if (results.length === state.results.length) return keptNext;
      this.item(workflow, "states", model.stages.indexOf(state), (rows) => {
        const i = rows.findIndex((line) => line.slice(6).startsWith("results:"));
        requireEdit(i >= 0 && rows[i].includes("["), "cannot locate inline results");
        rows[i] = rows[i].slice(0, 6) + "results: " + JSON.stringify(results);
        return rows;
      });
    }
    return keptNext;
  }
  rerouteReturn(workflow, state, to) {
    const stage = state["feedback-to"];
    const body = this.page(workflow).replaceAll("\r\n", "\n").split("\n");
    const span = sections2(body.join("\n")).find((part) => part.name === state.name);
    const clause = span && clauses(body.slice(span.start, span.end).join("\n")).find((c) => c.key === "feedback-to");
    if (clause) {
      const prefix = "`" + stage + "`";
      requireEdit(clause.value.startsWith(prefix), "review the return clause before rerouting it");
      this.section(workflow, state.name, (_, heading, text) => {
        const lines = text.split("\n");
        const line = clauses(text).find((c) => c.key === "feedback-to");
        lines[line.index] = "- **feedback-to:** `" + to + "`" + clause.value.slice(prefix.length);
        return heading + lines.join("\n");
      });
    }
    this.field({ kind: "back-to", workflow, stage: state.name, to });
  }
  remove(action, model, state) {
    const { workflow, stage, routes, hand } = action;
    requireEdit(
      hand === null || hand !== stage && model.stages.some((s) => s.name === hand && !s.calls),
      "choose a surviving stage without a hand-off"
    );
    requireEdit(!state.initial && !state.terminal, "cannot delete an initial or terminal stage");
    const names = model.stages.map((s) => s.name);
    const at = names.indexOf(stage);
    const destination = (key) => {
      const to = routes?.[key];
      requireEdit(names.includes(to) && to !== stage, "missing destination for " + key);
      return to;
    };
    requireEdit(
      destination("order:" + names[at - 1]) === names[at + 1],
      "order must lead to surviving successor"
    );
    if (state.calls) {
      const rows = this.page(workflow).split(/\r?\n/);
      const [first, last] = itemRange(rows, "states", at);
      const withAt = rows.findIndex((line, i) => i >= first && i < last && line.slice(6).startsWith("with:"));
      const passed = [];
      if (withAt >= 0) {
        passed.push("      " + rows[withAt].slice(6));
        for (let i = withAt + 1; i < rows.length; i++) {
          if (i >= last && !rows[i].startsWith("        ") && rows[i].trim()) break;
          if (rows[i].trim() && !rows[i].trimStart().startsWith("#") && !rows[i].startsWith("        "))
            break;
          requireEdit(!rows[i].trimStart().startsWith("#"), "move the comment in the with block before deleting the step");
          if (i < last) passed.push(rows[i]);
        }
      }
      this.link({ kind: "unlink", workflow, stage }, state);
      if (hand) {
        this.apply({
          kind: "link",
          workflow,
          stage: hand,
          to: state.calls,
          wait: state.wait,
          on: state["on-result"]
        });
        if (passed.length) this.item(workflow, "states", names.indexOf(hand), (rows2) => [...rows2, ...passed]);
      }
    }
    for (const edge of model.lines.filter((line) => line.kind === "transition" && line.to === stage))
      this.route(workflow, edge, destination("result:" + edge.from + ":" + edge.label));
    for (const s of model.stages) {
      if (s["feedback-to"] === stage) {
        const to = destination("return:" + s.name);
        this.rerouteReturn(workflow, s, to);
      }
      if (s["on-result"]?.some((item) => item.endsWith("=" + stage))) {
        const on = s["on-result"].map((item) => {
          const [result, to] = item.split("=");
          return to === stage ? result + "=" + destination("answer:" + s.name + ":" + result) : item;
        });
        this.field({ kind: "call", workflow, stage: s.name, to: s.calls, wait: s.wait, on });
      }
    }
    this.item(workflow, "states", at, () => []);
    this.section(workflow, stage, () => "");
    const transitions = model.lines.filter((e) => e.kind === "transition");
    for (let i = transitions.length - 1; i >= 0; i--)
      if (transitions[i].from === stage) this.item(workflow, "transitions", i, () => []);
    if (transitions.length && transitions.every((edge) => edge.from === stage))
      this.patch(workflow, /^  transitions:[ \t]*$/m, () => "  transitions: []");
  }
  apply(action) {
    const { workflow, stage, kind } = action;
    requireEdit(Object.hasOwn(actions_default, kind), "unknown action");
    for (const [key, value2] of Object.entries(action)) {
      if (key === "text" && (kind === "purpose" || kind === "how")) continue;
      checkLineBreaks(value2);
    }
    this.page(workflow);
    if (legacy.has(kind)) {
      const sent = kind === "io" && action.from?.length === 0 ? { ...action, from: void 0 } : action;
      const described = kind === "io" && action.inputs !== void 0;
      if (!described || [sent.carries, sent.from, sent.results, sent.handsBack].some((value2) => value2 !== void 0)) {
        this.field(sent);
        if (kind === "io") this.restate(workflow, sent);
      }
      if (described) this.describeInputs(workflow, action.inputs);
      return;
    }
    if (kind === "page") return this.pageFields(workflow, action);
    if (kind === "openers") {
      this.field({ ...action, kind: "io" });
      this.restate(workflow, action);
      return;
    }
    if (kind === "workflow-title" || kind === "purpose") {
      const text = this.page(workflow);
      requireEdit(text != null, "workflow " + workflow + " does not exist", "gone");
      const newline = text.includes("\r\n") ? "\r\n" : "\n", rows = text.split(newline);
      const header = rows.findIndex((row, i) => i > 0 && /^---[ \t]*$/.test(row));
      const heading = sections2(rows.join("\n")).find((span) => /^# /.test(rows[span.start]));
      requireEdit(header > 0 && heading, "cannot locate workflow heading");
      if (kind === "workflow-title") {
        const title = oneLine(action.text);
        rows[heading.start] = "# " + title;
        const at = rows.findIndex((r, i) => i < header && /^title:/.test(r));
        if (at >= 0) rows[at] = "title: " + JSON.stringify(title);
      } else {
        requireEdit(typeof action.text === "string", "expected purpose text");
        const purpose = action.text.replace(/\r\n?/g, "\n");
        requireEdit(singleSection(purpose) && !hasSeparator(purpose), "purpose contains a section heading, open fence or separator", "clauses");
        const first = heading.start + 1, end = heading.end;
        rows.splice(first, end - first, "", ...purpose.split("\n"), "");
      }
      this.pages[pathOf(workflow)] = rows.join(newline);
      return;
    }
    name(stage);
    if (kind === "make") {
      const title = oneLine(action.title), first = oneLine(action.firstTitle);
      const last = action.lastStage === void 0 ? "done" : name(action.lastStage);
      requireEdit(stage !== last, "first stage cannot also be the last");
      requireEdit(!reservedName.test(last), "stage name is not unquoted text", "taken");
      this.field({ kind: "add", workflow });
      this.patch(workflow, /name: done/, () => "name: " + last);
      this.patch(workflow, /### `done`/, () => "### `" + last + "`");
      this.patch(workflow, /^stages:/m, () => "on: {}\ninputs: {}\noutputs: {}\nstages:");
      this.patch(workflow, /name: start/, () => "name: " + stage + "\n      title: " + JSON.stringify(first));
      this.patch(workflow, /### `start`/, () => "### `" + stage + "`");
      this.patch(workflow, /^# .*$/m, () => "# " + title);
      this.patch(workflow, /^entity-type:/m, () => "title: " + JSON.stringify(title) + "\nentity-type:");
      return;
    }
    const model = this.model(workflow);
    if (kind === "insert") {
      requireEdit(action.reach?.length, "name incoming results");
      this.field({ ...action, kind: "stage" });
      for (const result of action.reach) {
        const edges = model.lines.filter(
          (e) => e.kind === "transition" && e.from === result.from && e.label === result.label
        );
        requireEdit(edges.length === 1, "incoming result missing or ambiguous");
        this.route(workflow, edges[0], stage);
      }
      return;
    }
    const state = model.stages.find((s) => s.name === stage);
    requireEdit(state, "step gone");
    if (["fresh", "worktree", "results", "joins"].includes(kind)) return this.stageField(action, model, state);
    if (kind === "return-to" && state["feedback-to"]) this.rerouteReturn(workflow, state, action.to);
    else if (kind === "return-to") this.field({ ...action, kind: "back-to" });
    else if (kind === "result") return this.result(action, model, state);
    else if (kind === "title") {
      const line = "      title: " + JSON.stringify(oneLine(action.text));
      this.item(workflow, "states", model.stages.indexOf(state), (rows) => {
        const at = rows.findIndex((row) => row.slice(6).startsWith("title:"));
        if (at < 0) rows.splice(1, 0, line);
        else rows[at] = rows[at].slice(0, 6) + line.slice(6);
        return rows;
      });
    } else if (kind === "how") {
      requireEdit(typeof action.text === "string" && action.text.trim(), "expected stage instructions");
      const instructions2 = action.text.replace(/\r\n?/g, "\n");
      requireEdit(singleSection(instructions2) && !clauses(instructions2).length, "instructions contain a section heading, open fence or working clause", "clauses");
      const fields = frontmatter(this.page(workflow).replaceAll("\r\n", "\n")).stages.states[model.stages.indexOf(state)];
      this.section(workflow, stage, (span, head, body) => {
        const candidates = span.openFence ? body.split("\n").flatMap((row) => clauses(row)) : clauses(body);
        const kept = [];
        for (const clause of candidates) {
          const key = clause.key, value2 = key === "hands to" ? fields.calls : fields[key];
          if (key === "hands to" && (!value2 || clause.value !== handOffSentence(value2, fields.wait))) {
            kept.push(clause.row + "\n");
            continue;
          }
          if (value2 === void 0) continue;
          const peers = candidates.filter((c) => c.key === key);
          if (peers.length > 1 || span.openFence) {
            if (!clause.value.includes("`" + value2 + "`")) continue;
            requireEdit(!kept.some((row) => row.startsWith("- **" + key + ":**")), "ambiguous working clauses", "clauses");
          }
          kept.push(clause.row + "\n");
        }
        return head + "\n" + instructions2 + "\n\n" + kept.join("") + (kept.length ? "\n" : "");
      }, true);
    } else if (kind === "link" || kind === "unlink") this.link(action, state);
    else if (kind === "delete") this.remove(action, model, state);
    else throw Error("unknown action");
  }
};
function changedPages(before, after) {
  return Object.fromEntries(Object.entries(after).filter(([path, text]) => text !== before[path]));
}
function batch({ pages, actions }, onKeptRoute) {
  requireEdit(
    pages && typeof pages === "object" && !Array.isArray(pages) && Array.isArray(actions),
    "invalid edit request"
  );
  const docs = new DocumentSet(pages);
  for (const [index, action] of actions.entries()) {
    try {
      const keptNext = docs.apply(action);
      if (keptNext) onKeptRoute?.(action, keptNext);
      for (const [path, text] of Object.entries(docs.pages)) {
        if (text !== pages[path]) read({ path, text });
      }
    } catch (error) {
      throw Object.assign(Error(index + ": " + error.message), { index, kind: error.kind ?? "other" });
    }
  }
  return { pages: changedPages(pages, docs.pages) };
}

// workflow-core/editor/pages.mjs
var pathOf2 = (workflow) => "docs/" + workflow + "/README.md";
function workflowOf(pages, workflow, marks = {}) {
  const path = pathOf2(workflow), text = pages[path];
  const model = read({ path, text });
  const lines = text.replaceAll("\r\n", "\n").split("\n"), spans = sections2(lines.join("\n"));
  const terminal = model.stages.find((s) => s.terminal)?.name;
  const endId = model.stages.some((s) => !s.terminal && s.name === "end") ? "@end" : "end";
  const allSteps = model.stages.map((s) => {
    const span = spans.find((section2) => section2.name === s.name);
    const body = span ? lines.slice(span.start + 1, span.end) : [];
    const rules = clauses(body.join("\n"));
    const working = new Set(rules.map((c) => c.index));
    const handText = rules.filter((c) => c.key === "hands to" && (!s.calls || c.value !== handOffSentence(s.calls, s.wait))).map((c) => c.value);
    const index = model.stages.indexOf(s), next = model.stages[index + 1]?.name;
    const transitions = model.lines.filter((l) => l.kind === "transition" && l.from === s.name);
    const destinations = /* @__PURE__ */ new Map();
    if (!transitions.length) destinations.set("PASSED", { to: next, implied: true });
    if (s["feedback-to"]) destinations.set("REJECTED", { to: s["feedback-to"], key: "return:" + s.name });
    const words = s["feedback-to"] ? [...destinations.keys()] : [];
    for (const l of transitions) if (typeof l.label === "string") {
      words.push(l.label);
      destinations.set(l.label, { to: l.to, key: "result:" + s.name + ":" + l.label });
    }
    if (s.calls && s.wait) for (const pair of s["on-result"] ?? []) {
      const [name2, to] = pair.split("=");
      words.push(name2);
      destinations.set(name2, { to: to === "next" ? next : to, key: "answer:" + s.name + ":" + name2 });
    }
    const routes = [...new Set(s.results ?? words)].map((name2) => ({ name: name2, ...destinations.get(name2) }));
    const prose = body.filter((_, i) => !working.has(i)).join("\n").trim();
    const filler = prose === instructions;
    const how = filler ? "" : prose;
    const firstSentence2 = how.replace(/^#+\s+/, "").split(/(?<=[.!?])\s|(?<=[。！？])|\n/)[0]?.trim();
    return {
      ...s,
      id: s.name,
      title: s.title || s.name,
      what: s.description || "",
      how,
      handText,
      filler,
      excerpt: s.description || firstSentence2,
      ask: s.gate,
      results: routes.map((r) => ({ ...r, to: terminal && r.to === terminal ? endId : r.to })),
      call: s.calls ? { to: s.calls } : null,
      cards: marks[s.name]?.total,
      blocked: marks[s.name]?.blocked
    };
  });
  const header = lines.slice(1, lines.findIndex((l, i) => i > 0 && /^---[ \t]*$/.test(l)));
  const titleLine = header.find((l) => l.startsWith("title:"))?.slice(6).trim();
  let title = titleLine;
  if (titleLine?.startsWith('"')) {
    try {
      title = JSON.parse(titleLine);
    } catch {
      title = void 0;
    }
  } else if (titleLine?.startsWith("'")) title = titleLine.slice(1, -1).replaceAll("''", "'");
  const heading = spans.find((s) => /^# /.test(lines[s.start]));
  const noun = (key) => header.find((line) => line.startsWith(key + ":"))?.match(/:\s*["']?([a-zA-Z][a-zA-Z -]*?)["']?\s*$/)?.[1];
  const entity = noun("entity-label") ?? "card", plural = noun("entity-label-plural") ?? entity + "s";
  return { ...model, entity, plural, purpose: heading ? lines.slice(heading.start + 1, heading.end).join("\n").trim() : "", title: title || heading && lines[heading.start].slice(2).trim() || workflow, allSteps, steps: allSteps.filter((s) => !s.terminal), terminal, endId, from: model["input-from"] ?? [], results: model["output-results"] ?? [] };
}
var printable = (v) => JSON.stringify(v, (_, n) => typeof n === "bigint" ? String(n) : n);
var same2 = (a, b) => printable(a) === printable(b);
function context(pages, a) {
  if (a.kind === "make") return pages[pathOf2(a.workflow)] ?? null;
  const flow = workflowOf(pages, a.workflow), s = flow.allSteps.find((x) => x.id === a.stage);
  if (a.kind === "stage" || a.kind === "insert") return s ?? { after: a.after, next: flow.stages[flow.stages.findIndex((s2) => s2.name === a.after) + 1]?.name };
  if (a.kind === "workflow-title") return flow.title;
  if (a.kind === "purpose") return flow.purpose;
  if (a.kind === "openers") return [flow.from, flow.on?.workflow_dispatch];
  if (a.kind === "io") return Object.fromEntries(Object.entries({ from: "input-from", carries: "input-carries", results: "output-results", handsBack: "output-hands-back" }).filter(([k]) => k in a).map(([k, key]) => [k, flow[key]]));
  if (a.kind === "link" || a.kind === "unlink") {
    const target = a.to ?? s?.calls;
    const other = target && workflowOf(pages, target);
    return { calls: s?.calls, wait: s?.wait, with: s?.with, answers: s?.["on-result"], inputs: other?.inputs, results: other?.results, admitted: other?.from.includes(a.workflow + "/" + a.stage) };
  }
  if (!s) return null;
  if (a.kind === "if") return s.if ?? "";
  if (a.kind === "return-to" || a.kind === "no-loop") return [s["feedback-to"], s.rounds, s["on-limit"], s.tell];
  if (a.kind === "how") return s.how;
  if (a.kind === "describe") return s.what;
  if (a.kind === "gate") return !!s.gate;
  if (a.kind === "title") return s.title;
  if (a.kind === "result") return s.results.find((r) => r.name === a.label) ?? null;
  if (a.kind === "rounds") return s.rounds ?? null;
  if (a.kind === "on-limit") return s["on-limit"] ?? null;
  if (a.kind === "skills") return s.skills ?? [];
  return pages[pathOf2(a.workflow)];
}
function carry(base, current, actions) {
  let old = { ...base }, live = { ...current };
  return actions.map((action) => {
    let theirs;
    try {
      if (action.kind === "make") {
        old[pathOf2(action.workflow)] ??= null;
        live[pathOf2(action.workflow)] ??= null;
      }
      const before = old;
      theirs = context(live, action);
      old = { ...old, ...batch({ pages: old, actions: [action] }).pages };
      const original = context(before, action), mine = context(old, action);
      if (action.kind === "how" && theirs === null) return { action, conflict: { reason: "step removed" } };
      if (action.kind === "how" && original !== theirs) {
        const { parts: parts2, text } = mergeStandard(original, mine, theirs);
        const merged = { ...action, text };
        const written = { ...live, ...batch({ pages: live, actions: [merged] }).pages };
        if (context(written, merged) !== text) throw Error("instructions changed on readback");
        if (!parts2.length) live = written;
        return { action: merged, source: text, conflict: parts2.length ? { parts: parts2, theirs } : void 0 };
      }
      if (!same2(original, theirs) && !same2(mine, theirs)) {
        const choices = action.kind === "result" && original && !theirs ? workflowOf(live, action.workflow).steps.find((s) => s.id === action.stage)?.results.map((r) => r.name) : void 0;
        return { action, conflict: { mine, theirs, choices, label: action.label } };
      }
      live = { ...live, ...batch({ pages: live, actions: [action] }).pages };
      return { action };
    } catch (error) {
      if (action.kind === "how" && typeof theirs === "string") {
        const { parts: parts2 } = wholeStep(action.text, theirs);
        return { action, source: action.text, conflict: { parts: parts2, theirs } };
      }
      return { action, conflict: { reason: error.message } };
    }
  });
}

// workflow-core/editor/draft-fields.mjs
var pathsChanged = (a, b) => [.../* @__PURE__ */ new Set([...Object.keys(a), ...Object.keys(b)])].filter((p) => a[p] !== b[p]);
function sameField(pages, a) {
  let f;
  try {
    f = workflowOf(pages, a.workflow);
  } catch {
    return false;
  }
  const s = f.allSteps.find((s2) => s2.id === a.stage);
  switch (a.kind) {
    case "workflow-title":
      return a.text === f.title;
    case "purpose":
      return a.text === f.purpose;
    case "describe":
      return a.text === s?.what;
    case "how":
      return a.text === s?.how;
    case "title":
      return a.text === s?.title;
    case "if":
      return (a.text ?? "") === (s?.if ?? "");
    case "gate":
      return a.on === !!s?.gate;
    case "rounds":
      return String(a.rounds) === s?.rounds;
    case "on-limit":
      return a.value === s?.["on-limit"];
    case "return-to":
      return a.to === s?.["feedback-to"];
    case "no-loop":
      return !s?.["feedback-to"];
    case "result": {
      const r = s?.results.find((r2) => r2.name === a.label);
      return a.to === (r?.to === f.endId ? f.terminal : r?.to ?? null);
    }
    case "skills":
      return JSON.stringify(a.skills) === JSON.stringify((s?.skills ?? []).map((k) => typeof k === "string" ? { name: k } : { name: k.skill, if: k.if }));
    case "io":
      return Object.entries({ from: "input-from", results: "output-results", handsBack: "output-hands-back", carries: "input-carries" }).every(([k, field]) => !(k in a) || JSON.stringify(a[k]) === JSON.stringify(f[field] ?? (k === "handsBack" ? "" : [])));
    default:
      return false;
  }
}
var kindWords = { comment: "This entry has a comment in the file. Edit the file to remove it.", "line-break": "Remove the line break. This field takes one line.", "no-line": "Choose a return destination first.", forward: "Choose an earlier step for this return.", taken: "That name is already in use or unavailable.", gone: "The workflow or step is missing. Read the pages again.", clauses: "Check the section headings, code fences and working clauses.", locked: "This file cannot be written. Check its permissions.", node: "Writing requires Node.js 20.19.6 or later.", tool: "The workflow writer is unavailable." };
function refusalText(kind, action, T) {
  const word = kindWords[kind] ?? { rounds: "Enter a whole number greater than zero.", describe: "Enter a description on one line.", title: "Enter a name on one line.", if: "Enter a condition on one line.", how: "Enter instructions with complete code fences and no stage heading or working clause.", result: "Choose a valid result and destination.", io: "Use valid, distinct names for these inputs or results.", skills: "Choose a valid skill name and use it only once.", openers: "This opener has extra settings in the file. Edit the file to remove it." }[action?.kind] ?? "The writer could not apply this change. Check the value and try again.";
  return T(word);
}
function fieldSelector(a) {
  return { "return-to": "[data-back]", "no-loop": "[data-back]", rounds: "[data-rounds]", "on-limit": "[data-limit]", skills: ".skill-picker", gate: "[data-gate]", link: "#step-link", unlink: "#step-link", result: "[data-result]", io: "[data-io]", stage: "#name", make: "[data-new=title]" }[a.kind] ?? '[data-field="' + a.kind + '"]';
}
function entryDetails(entry, models, T, keptRoutes) {
  return entry.actions.map((a) => {
    const f = models[a.workflow], step = f?.allSteps.find((s) => s.id === a.stage);
    const next = keptRoutes?.get(a);
    if (next && !entry.error) {
      const title = (id) => f?.allSteps.find((s) => s.id === id)?.title ?? id;
      return [f?.title ?? a.workflow, step?.title ?? a.stage, a.label.trim() + " → " + title(a.to), "PASSED → " + title(next)].join(" · ");
    }
    const value2 = a.text ?? a.to ?? a.value ?? a.rounds ?? a.firstTitle ?? a.after ?? (a.skills ? a.skills.map((s) => s.name + (s.if ? " (" + s.if + ")" : "")).join(", ") : a.on === true ? T("On") : a.on === false ? T("Off") : void 0) ?? a.from?.join(", ") ?? a.results?.join(", ") ?? a.carries?.join(", ") ?? a.handsBack;
    const place = step?.title ?? f?.title;
    const field = place && entry.label.startsWith(place + " · ") ? entry.label.slice(place.length + 3) : entry.label;
    return [f?.title ?? a.workflow, step?.title ?? a.stage, field, a.label, value2 || T("None")].filter(Boolean).join(" · ");
  }).join("\n");
}

// workflow-core/editor/skills.mjs
function skillError(name2, selected) {
  if (!validSkillName(name2)) return "Use letters, digits, underscores, periods, colons or hyphens. Start with a letter, digit or underscore.";
  if (selected.includes(name2)) return "This step already uses that skill.";
}
function skillNote(name2, catalog) {
  if (!catalog.complete || catalog.uncertainNames?.includes(name2)) return "";
  const match = catalog.skills.find((skill) => skill.name === name2);
  if (!match) return "Not found on this computer";
  return match.source === "user" ? "Only on your computer" : "";
}
function skillRows(catalog, used, imports, query) {
  const known = /* @__PURE__ */ new Map();
  for (const s of catalog.skills) known.set(s.name, s);
  for (const s of imports) known.set(s.name, s);
  for (const name3 of used) if (!known.has(name3)) known.set(name3, { name: name3, source: "workflow", description: "" });
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const needle = query.trim().toLowerCase();
  const group = (s) => s.source === "project" || s.source === "import" ? "This project" : used.has(s.name) ? "Used in a workflow" : s.source === "plugin" ? "Installed plugins" : "Yours";
  const groups = ["This project", "Used in a workflow", "Installed plugins", "Yours"];
  const rank = (s) => {
    const name3 = s.name.toLowerCase();
    return name3 === needle ? 0 : name3.startsWith(needle) ? 1 : name3.includes(needle) ? 2 : 3;
  };
  const rows = [...known.values()].filter((s) => terms.every((t) => (s.name + " " + s.description).toLowerCase().includes(t))).map((s) => ({ ...s, group: group(s) }));
  rows.sort((a, b) => (needle ? rank(a) - rank(b) : groups.indexOf(a.group) - groups.indexOf(b.group)) || a.name.localeCompare(b.name));
  const name2 = query.trim();
  if (name2 && !known.has(name2)) rows.push({ name: name2, source: "typed", description: "" });
  return rows;
}
function firstSentence(description) {
  const value2 = description.trim();
  return new Intl.Segmenter(void 0, { granularity: "sentence" }).segment(value2)[Symbol.iterator]().next().value?.segment.trim() ?? "";
}

// workflow-core/node_modules/yaml/browser/dist/nodes/identity.js
var ALIAS = /* @__PURE__ */ Symbol.for("yaml.alias");
var DOC = /* @__PURE__ */ Symbol.for("yaml.document");
var MAP = /* @__PURE__ */ Symbol.for("yaml.map");
var PAIR = /* @__PURE__ */ Symbol.for("yaml.pair");
var SCALAR = /* @__PURE__ */ Symbol.for("yaml.scalar");
var SEQ = /* @__PURE__ */ Symbol.for("yaml.seq");
var NODE_TYPE = /* @__PURE__ */ Symbol.for("yaml.node.type");
var isAlias = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === ALIAS;
var isDocument = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === DOC;
var isMap = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === MAP;
var isPair = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === PAIR;
var isScalar = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SCALAR;
var isSeq = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SEQ;
function isCollection(node) {
  if (node && typeof node === "object")
    switch (node[NODE_TYPE]) {
      case MAP:
      case SEQ:
        return true;
    }
  return false;
}
function isNode(node) {
  if (node && typeof node === "object")
    switch (node[NODE_TYPE]) {
      case ALIAS:
      case MAP:
      case SCALAR:
      case SEQ:
        return true;
    }
  return false;
}
var hasAnchor = (node) => (isScalar(node) || isCollection(node)) && !!node.anchor;

// workflow-core/node_modules/yaml/browser/dist/visit.js
var BREAK = /* @__PURE__ */ Symbol("break visit");
var SKIP = /* @__PURE__ */ Symbol("skip children");
var REMOVE = /* @__PURE__ */ Symbol("remove node");
function visit(node, visitor) {
  const visitor_ = initVisitor(visitor);
  if (isDocument(node)) {
    const cd = visit_(null, node.contents, visitor_, Object.freeze([node]));
    if (cd === REMOVE)
      node.contents = null;
  } else
    visit_(null, node, visitor_, Object.freeze([]));
}
visit.BREAK = BREAK;
visit.SKIP = SKIP;
visit.REMOVE = REMOVE;
function visit_(key, node, visitor, path) {
  const ctrl = callVisitor(key, node, visitor, path);
  if (isNode(ctrl) || isPair(ctrl)) {
    replaceNode(key, path, ctrl);
    return visit_(key, ctrl, visitor, path);
  }
  if (typeof ctrl !== "symbol") {
    if (isCollection(node)) {
      path = Object.freeze(path.concat(node));
      for (let i = 0; i < node.items.length; ++i) {
        const ci = visit_(i, node.items[i], visitor, path);
        if (typeof ci === "number")
          i = ci - 1;
        else if (ci === BREAK)
          return BREAK;
        else if (ci === REMOVE) {
          node.items.splice(i, 1);
          i -= 1;
        }
      }
    } else if (isPair(node)) {
      path = Object.freeze(path.concat(node));
      const ck = visit_("key", node.key, visitor, path);
      if (ck === BREAK)
        return BREAK;
      else if (ck === REMOVE)
        node.key = null;
      const cv = visit_("value", node.value, visitor, path);
      if (cv === BREAK)
        return BREAK;
      else if (cv === REMOVE)
        node.value = null;
    }
  }
  return ctrl;
}
async function visitAsync(node, visitor) {
  const visitor_ = initVisitor(visitor);
  if (isDocument(node)) {
    const cd = await visitAsync_(null, node.contents, visitor_, Object.freeze([node]));
    if (cd === REMOVE)
      node.contents = null;
  } else
    await visitAsync_(null, node, visitor_, Object.freeze([]));
}
visitAsync.BREAK = BREAK;
visitAsync.SKIP = SKIP;
visitAsync.REMOVE = REMOVE;
async function visitAsync_(key, node, visitor, path) {
  const ctrl = await callVisitor(key, node, visitor, path);
  if (isNode(ctrl) || isPair(ctrl)) {
    replaceNode(key, path, ctrl);
    return visitAsync_(key, ctrl, visitor, path);
  }
  if (typeof ctrl !== "symbol") {
    if (isCollection(node)) {
      path = Object.freeze(path.concat(node));
      for (let i = 0; i < node.items.length; ++i) {
        const ci = await visitAsync_(i, node.items[i], visitor, path);
        if (typeof ci === "number")
          i = ci - 1;
        else if (ci === BREAK)
          return BREAK;
        else if (ci === REMOVE) {
          node.items.splice(i, 1);
          i -= 1;
        }
      }
    } else if (isPair(node)) {
      path = Object.freeze(path.concat(node));
      const ck = await visitAsync_("key", node.key, visitor, path);
      if (ck === BREAK)
        return BREAK;
      else if (ck === REMOVE)
        node.key = null;
      const cv = await visitAsync_("value", node.value, visitor, path);
      if (cv === BREAK)
        return BREAK;
      else if (cv === REMOVE)
        node.value = null;
    }
  }
  return ctrl;
}
function initVisitor(visitor) {
  if (typeof visitor === "object" && (visitor.Collection || visitor.Node || visitor.Value)) {
    return Object.assign({
      Alias: visitor.Node,
      Map: visitor.Node,
      Scalar: visitor.Node,
      Seq: visitor.Node
    }, visitor.Value && {
      Map: visitor.Value,
      Scalar: visitor.Value,
      Seq: visitor.Value
    }, visitor.Collection && {
      Map: visitor.Collection,
      Seq: visitor.Collection
    }, visitor);
  }
  return visitor;
}
function callVisitor(key, node, visitor, path) {
  if (typeof visitor === "function")
    return visitor(key, node, path);
  if (isMap(node))
    return visitor.Map?.(key, node, path);
  if (isSeq(node))
    return visitor.Seq?.(key, node, path);
  if (isPair(node))
    return visitor.Pair?.(key, node, path);
  if (isScalar(node))
    return visitor.Scalar?.(key, node, path);
  if (isAlias(node))
    return visitor.Alias?.(key, node, path);
  return void 0;
}
function replaceNode(key, path, node) {
  const parent = path[path.length - 1];
  if (isCollection(parent)) {
    parent.items[key] = node;
  } else if (isPair(parent)) {
    if (key === "key")
      parent.key = node;
    else
      parent.value = node;
  } else if (isDocument(parent)) {
    parent.contents = node;
  } else {
    const pt = isAlias(parent) ? "alias" : "scalar";
    throw new Error(`Cannot replace node with ${pt} parent`);
  }
}

// workflow-core/node_modules/yaml/browser/dist/doc/directives.js
var escapeChars = {
  "!": "%21",
  ",": "%2C",
  "[": "%5B",
  "]": "%5D",
  "{": "%7B",
  "}": "%7D"
};
var escapeTagName = (tn) => tn.replace(/[!,[\]{}]/g, (ch) => escapeChars[ch]);
var Directives = class _Directives {
  constructor(yaml, tags) {
    this.docStart = null;
    this.docEnd = false;
    this.yaml = Object.assign({}, _Directives.defaultYaml, yaml);
    this.tags = Object.assign({}, _Directives.defaultTags, tags);
  }
  clone() {
    const copy = new _Directives(this.yaml, this.tags);
    copy.docStart = this.docStart;
    return copy;
  }
  /**
   * During parsing, get a Directives instance for the current document and
   * update the stream state according to the current version's spec.
   */
  atDocument() {
    const res = new _Directives(this.yaml, this.tags);
    switch (this.yaml.version) {
      case "1.1":
        this.atNextDocument = true;
        break;
      case "1.2":
        this.atNextDocument = false;
        this.yaml = {
          explicit: _Directives.defaultYaml.explicit,
          version: "1.2"
        };
        this.tags = Object.assign({}, _Directives.defaultTags);
        break;
    }
    return res;
  }
  /**
   * @param onError - May be called even if the action was successful
   * @returns `true` on success
   */
  add(line, onError) {
    if (this.atNextDocument) {
      this.yaml = { explicit: _Directives.defaultYaml.explicit, version: "1.1" };
      this.tags = Object.assign({}, _Directives.defaultTags);
      this.atNextDocument = false;
    }
    const parts2 = line.trim().split(/[ \t]+/);
    const name2 = parts2.shift();
    switch (name2) {
      case "%TAG": {
        if (parts2.length !== 2) {
          onError(0, "%TAG directive should contain exactly two parts");
          if (parts2.length < 2)
            return false;
        }
        const [handle, prefix] = parts2;
        this.tags[handle] = prefix;
        return true;
      }
      case "%YAML": {
        this.yaml.explicit = true;
        if (parts2.length !== 1) {
          onError(0, "%YAML directive should contain exactly one part");
          return false;
        }
        const [version] = parts2;
        if (version === "1.1" || version === "1.2") {
          this.yaml.version = version;
          return true;
        } else {
          const isValid = /^\d+\.\d+$/.test(version);
          onError(6, `Unsupported YAML version ${version}`, isValid);
          return false;
        }
      }
      default:
        onError(0, `Unknown directive ${name2}`, true);
        return false;
    }
  }
  /**
   * Resolves a tag, matching handles to those defined in %TAG directives.
   *
   * @returns Resolved tag, which may also be the non-specific tag `'!'` or a
   *   `'!local'` tag, or `null` if unresolvable.
   */
  tagName(source, onError) {
    if (source === "!")
      return "!";
    if (source[0] !== "!") {
      onError(`Not a valid tag: ${source}`);
      return null;
    }
    if (source[1] === "<") {
      const verbatim = source.slice(2, -1);
      if (verbatim === "!" || verbatim === "!!") {
        onError(`Verbatim tags aren't resolved, so ${source} is invalid.`);
        return null;
      }
      if (source[source.length - 1] !== ">")
        onError("Verbatim tags must end with a >");
      return verbatim;
    }
    const [, handle, suffix] = source.match(/^(.*!)([^!]*)$/s);
    if (!suffix)
      onError(`The ${source} tag has no suffix`);
    const prefix = this.tags[handle];
    if (prefix) {
      try {
        return prefix + decodeURIComponent(suffix);
      } catch (error) {
        onError(String(error));
        return null;
      }
    }
    if (handle === "!")
      return source;
    onError(`Could not resolve tag: ${source}`);
    return null;
  }
  /**
   * Given a fully resolved tag, returns its printable string form,
   * taking into account current tag prefixes and defaults.
   */
  tagString(tag) {
    for (const [handle, prefix] of Object.entries(this.tags)) {
      if (tag.startsWith(prefix))
        return handle + escapeTagName(tag.substring(prefix.length));
    }
    return tag[0] === "!" ? tag : `!<${tag}>`;
  }
  toString(doc) {
    const lines = this.yaml.explicit ? [`%YAML ${this.yaml.version || "1.2"}`] : [];
    const tagEntries = Object.entries(this.tags);
    let tagNames;
    if (doc && tagEntries.length > 0 && isNode(doc.contents)) {
      const tags = {};
      visit(doc.contents, (_key, node) => {
        if (isNode(node) && node.tag)
          tags[node.tag] = true;
      });
      tagNames = Object.keys(tags);
    } else
      tagNames = [];
    for (const [handle, prefix] of tagEntries) {
      if (handle === "!!" && prefix === "tag:yaml.org,2002:")
        continue;
      if (!doc || tagNames.some((tn) => tn.startsWith(prefix)))
        lines.push(`%TAG ${handle} ${prefix}`);
    }
    return lines.join("\n");
  }
};
Directives.defaultYaml = { explicit: false, version: "1.2" };
Directives.defaultTags = { "!!": "tag:yaml.org,2002:" };

// workflow-core/node_modules/yaml/browser/dist/doc/anchors.js
function anchorIsValid(anchor) {
  if (/[\x00-\x19\s,[\]{}]/.test(anchor)) {
    const sa = JSON.stringify(anchor);
    const msg = `Anchor must not contain whitespace or control characters: ${sa}`;
    throw new Error(msg);
  }
  return true;
}
function anchorNames(root) {
  const anchors = /* @__PURE__ */ new Set();
  visit(root, {
    Value(_key, node) {
      if (node.anchor)
        anchors.add(node.anchor);
    }
  });
  return anchors;
}
function findNewAnchor(prefix, exclude) {
  for (let i = 1; true; ++i) {
    const name2 = `${prefix}${i}`;
    if (!exclude.has(name2))
      return name2;
  }
}
function createNodeAnchors(doc, prefix) {
  const aliasObjects = [];
  const sourceObjects = /* @__PURE__ */ new Map();
  let prevAnchors = null;
  return {
    onAnchor: (source) => {
      aliasObjects.push(source);
      prevAnchors ?? (prevAnchors = anchorNames(doc));
      const anchor = findNewAnchor(prefix, prevAnchors);
      prevAnchors.add(anchor);
      return anchor;
    },
    /**
     * With circular references, the source node is only resolved after all
     * of its child nodes are. This is why anchors are set only after all of
     * the nodes have been created.
     */
    setAnchors: () => {
      for (const source of aliasObjects) {
        const ref = sourceObjects.get(source);
        if (typeof ref === "object" && ref.anchor && (isScalar(ref.node) || isCollection(ref.node))) {
          ref.node.anchor = ref.anchor;
        } else {
          const error = new Error("Failed to resolve repeated object (this should not happen)");
          error.source = source;
          throw error;
        }
      }
    },
    sourceObjects
  };
}

// workflow-core/node_modules/yaml/browser/dist/doc/applyReviver.js
function applyReviver(reviver, obj, key, val) {
  if (val && typeof val === "object") {
    if (Array.isArray(val)) {
      for (let i = 0, len = val.length; i < len; ++i) {
        const v0 = val[i];
        const v1 = applyReviver(reviver, val, String(i), v0);
        if (v1 === void 0)
          delete val[i];
        else if (v1 !== v0)
          val[i] = v1;
      }
    } else if (val instanceof Map) {
      for (const k of Array.from(val.keys())) {
        const v0 = val.get(k);
        const v1 = applyReviver(reviver, val, k, v0);
        if (v1 === void 0)
          val.delete(k);
        else if (v1 !== v0)
          val.set(k, v1);
      }
    } else if (val instanceof Set) {
      for (const v0 of Array.from(val)) {
        const v1 = applyReviver(reviver, val, v0, v0);
        if (v1 === void 0)
          val.delete(v0);
        else if (v1 !== v0) {
          val.delete(v0);
          val.add(v1);
        }
      }
    } else {
      for (const [k, v0] of Object.entries(val)) {
        const v1 = applyReviver(reviver, val, k, v0);
        if (v1 === void 0)
          delete val[k];
        else if (v1 !== v0)
          val[k] = v1;
      }
    }
  }
  return reviver.call(obj, key, val);
}

// workflow-core/node_modules/yaml/browser/dist/nodes/toJS.js
function toJS(value2, arg, ctx) {
  if (Array.isArray(value2))
    return value2.map((v, i) => toJS(v, String(i), ctx));
  if (value2 && typeof value2.toJSON === "function") {
    if (!ctx || !hasAnchor(value2))
      return value2.toJSON(arg, ctx);
    const data = { aliasCount: 0, count: 1, res: void 0 };
    ctx.anchors.set(value2, data);
    ctx.onCreate = (res2) => {
      data.res = res2;
      delete ctx.onCreate;
    };
    const res = value2.toJSON(arg, ctx);
    if (ctx.onCreate)
      ctx.onCreate(res);
    return res;
  }
  if (typeof value2 === "bigint" && !ctx?.keep)
    return Number(value2);
  return value2;
}

// workflow-core/node_modules/yaml/browser/dist/nodes/Node.js
var NodeBase = class {
  constructor(type) {
    Object.defineProperty(this, NODE_TYPE, { value: type });
  }
  /** Create a copy of this node.  */
  clone() {
    const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
    if (this.range)
      copy.range = this.range.slice();
    return copy;
  }
  /** A plain JavaScript representation of this node. */
  toJS(doc, { mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
    if (!isDocument(doc))
      throw new TypeError("A document argument is required");
    const ctx = {
      anchors: /* @__PURE__ */ new Map(),
      doc,
      keep: true,
      mapAsMap: mapAsMap === true,
      mapKeyWarned: false,
      maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
    };
    const res = toJS(this, "", ctx);
    if (typeof onAnchor === "function")
      for (const { count, res: res2 } of ctx.anchors.values())
        onAnchor(res2, count);
    return typeof reviver === "function" ? applyReviver(reviver, { "": res }, "", res) : res;
  }
};

// workflow-core/node_modules/yaml/browser/dist/nodes/Alias.js
var Alias = class extends NodeBase {
  constructor(source) {
    super(ALIAS);
    this.source = source;
    Object.defineProperty(this, "tag", {
      set() {
        throw new Error("Alias nodes cannot have tags");
      }
    });
  }
  /**
   * Resolve the value of this alias within `doc`, finding the last
   * instance of the `source` anchor before this node.
   */
  resolve(doc, ctx) {
    if (ctx?.maxAliasCount === 0)
      throw new ReferenceError("Alias resolution is disabled");
    let nodes;
    if (ctx?.aliasResolveCache) {
      nodes = ctx.aliasResolveCache;
    } else {
      nodes = [];
      visit(doc, {
        Node: (_key, node) => {
          if (isAlias(node) || hasAnchor(node))
            nodes.push(node);
        }
      });
      if (ctx)
        ctx.aliasResolveCache = nodes;
    }
    let found = void 0;
    for (const node of nodes) {
      if (node === this)
        break;
      if (node.anchor === this.source)
        found = node;
    }
    if (found && ctx) {
      const { anchors, doc: doc2, maxAliasCount } = ctx;
      let data = anchors.get(found);
      if (!data) {
        toJS(found, null, ctx);
        data = anchors.get(found);
      }
      if (data?.res === void 0) {
        const msg = "This should not happen: Alias anchor was not resolved?";
        throw new ReferenceError(msg);
      }
      if (maxAliasCount >= 0) {
        data.count += 1;
        if (data.aliasCount === 0)
          data.aliasCount = getAliasCount(doc2, found, anchors);
        if (data.count * data.aliasCount > maxAliasCount) {
          const msg = "Excessive alias count indicates a resource exhaustion attack";
          throw new ReferenceError(msg);
        }
      }
    }
    return found;
  }
  toJSON(_arg, ctx) {
    if (!ctx)
      return { source: this.source };
    const source = this.resolve(ctx.doc, ctx);
    if (!source) {
      const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
      throw new ReferenceError(msg);
    }
    return ctx.anchors.get(source).res;
  }
  toString(ctx, _onComment, _onChompKeep) {
    const src = `*${this.source}`;
    if (ctx) {
      anchorIsValid(this.source);
      if (ctx.options.verifyAliasOrder && !ctx.anchors.has(this.source)) {
        const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
        throw new Error(msg);
      }
      if (ctx.implicitKey)
        return `${src} `;
    }
    return src;
  }
};
function getAliasCount(doc, node, anchors) {
  if (isAlias(node)) {
    const source = node.resolve(doc);
    const anchor = anchors && source && anchors.get(source);
    return anchor ? anchor.count * anchor.aliasCount : 0;
  } else if (isCollection(node)) {
    let count = 0;
    for (const item of node.items) {
      const c = getAliasCount(doc, item, anchors);
      if (c > count)
        count = c;
    }
    return count;
  } else if (isPair(node)) {
    const kc = getAliasCount(doc, node.key, anchors);
    const vc = getAliasCount(doc, node.value, anchors);
    return Math.max(kc, vc);
  }
  return 1;
}

// workflow-core/node_modules/yaml/browser/dist/nodes/Scalar.js
var isScalarValue = (value2) => !value2 || typeof value2 !== "function" && typeof value2 !== "object";
var Scalar = class extends NodeBase {
  constructor(value2) {
    super(SCALAR);
    this.value = value2;
  }
  toJSON(arg, ctx) {
    return ctx?.keep ? this.value : toJS(this.value, arg, ctx);
  }
  toString() {
    return String(this.value);
  }
};
Scalar.BLOCK_FOLDED = "BLOCK_FOLDED";
Scalar.BLOCK_LITERAL = "BLOCK_LITERAL";
Scalar.PLAIN = "PLAIN";
Scalar.QUOTE_DOUBLE = "QUOTE_DOUBLE";
Scalar.QUOTE_SINGLE = "QUOTE_SINGLE";

// workflow-core/node_modules/yaml/browser/dist/doc/createNode.js
var defaultTagPrefix = "tag:yaml.org,2002:";
function findTagObject(value2, tagName, tags) {
  if (tagName) {
    const match = tags.filter((t) => t.tag === tagName);
    const tagObj = match.find((t) => !t.format) ?? match[0];
    if (!tagObj)
      throw new Error(`Tag ${tagName} not found`);
    return tagObj;
  }
  return tags.find((t) => t.identify?.(value2) && !t.format);
}
function createNode(value2, tagName, ctx) {
  if (isDocument(value2))
    value2 = value2.contents;
  if (isNode(value2))
    return value2;
  if (isPair(value2)) {
    const map2 = ctx.schema[MAP].createNode?.(ctx.schema, null, ctx);
    map2.items.push(value2);
    return map2;
  }
  if (value2 instanceof String || value2 instanceof Number || value2 instanceof Boolean || typeof BigInt !== "undefined" && value2 instanceof BigInt) {
    value2 = value2.valueOf();
  }
  const { aliasDuplicateObjects, onAnchor, onTagObj, schema: schema4, sourceObjects } = ctx;
  let ref = void 0;
  if (aliasDuplicateObjects && value2 && typeof value2 === "object") {
    ref = sourceObjects.get(value2);
    if (ref) {
      ref.anchor ?? (ref.anchor = onAnchor(value2));
      return new Alias(ref.anchor);
    } else {
      ref = { anchor: null, node: null };
      sourceObjects.set(value2, ref);
    }
  }
  if (tagName?.startsWith("!!"))
    tagName = defaultTagPrefix + tagName.slice(2);
  let tagObj = findTagObject(value2, tagName, schema4.tags);
  if (!tagObj) {
    if (value2 && typeof value2.toJSON === "function") {
      value2 = value2.toJSON();
    }
    if (!value2 || typeof value2 !== "object") {
      const node2 = new Scalar(value2);
      if (ref)
        ref.node = node2;
      return node2;
    }
    tagObj = value2 instanceof Map ? schema4[MAP] : Symbol.iterator in Object(value2) ? schema4[SEQ] : schema4[MAP];
  }
  if (onTagObj) {
    onTagObj(tagObj);
    delete ctx.onTagObj;
  }
  const node = tagObj?.createNode ? tagObj.createNode(ctx.schema, value2, ctx) : typeof tagObj?.nodeClass?.from === "function" ? tagObj.nodeClass.from(ctx.schema, value2, ctx) : new Scalar(value2);
  if (tagName)
    node.tag = tagName;
  else if (!tagObj.default)
    node.tag = tagObj.tag;
  if (ref)
    ref.node = node;
  return node;
}

// workflow-core/node_modules/yaml/browser/dist/nodes/Collection.js
function collectionFromPath(schema4, path, value2) {
  let v = value2;
  for (let i = path.length - 1; i >= 0; --i) {
    const k = path[i];
    if (typeof k === "number" && Number.isInteger(k) && k >= 0) {
      const a = [];
      a[k] = v;
      v = a;
    } else {
      v = /* @__PURE__ */ new Map([[k, v]]);
    }
  }
  return createNode(v, void 0, {
    aliasDuplicateObjects: false,
    keepUndefined: false,
    onAnchor: () => {
      throw new Error("This should not happen, please report a bug.");
    },
    schema: schema4,
    sourceObjects: /* @__PURE__ */ new Map()
  });
}
var isEmptyPath = (path) => path == null || typeof path === "object" && !!path[Symbol.iterator]().next().done;
var Collection = class extends NodeBase {
  constructor(type, schema4) {
    super(type);
    Object.defineProperty(this, "schema", {
      value: schema4,
      configurable: true,
      enumerable: false,
      writable: true
    });
  }
  /**
   * Create a copy of this collection.
   *
   * @param schema - If defined, overwrites the original's schema
   */
  clone(schema4) {
    const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
    if (schema4)
      copy.schema = schema4;
    copy.items = copy.items.map((it) => isNode(it) || isPair(it) ? it.clone(schema4) : it);
    if (this.range)
      copy.range = this.range.slice();
    return copy;
  }
  /**
   * Adds a value to the collection. For `!!map` and `!!omap` the value must
   * be a Pair instance or a `{ key, value }` object, which may not have a key
   * that already exists in the map.
   */
  addIn(path, value2) {
    if (isEmptyPath(path))
      this.add(value2);
    else {
      const [key, ...rest2] = path;
      const node = this.get(key, true);
      if (isCollection(node))
        node.addIn(rest2, value2);
      else if (node === void 0 && this.schema)
        this.set(key, collectionFromPath(this.schema, rest2, value2));
      else
        throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest2}`);
    }
  }
  /**
   * Removes a value from the collection.
   * @returns `true` if the item was found and removed.
   */
  deleteIn(path) {
    const [key, ...rest2] = path;
    if (rest2.length === 0)
      return this.delete(key);
    const node = this.get(key, true);
    if (isCollection(node))
      return node.deleteIn(rest2);
    else
      throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest2}`);
  }
  /**
   * Returns item at `key`, or `undefined` if not found. By default unwraps
   * scalar values from their surrounding node; to disable set `keepScalar` to
   * `true` (collections are always returned intact).
   */
  getIn(path, keepScalar) {
    const [key, ...rest2] = path;
    const node = this.get(key, true);
    if (rest2.length === 0)
      return !keepScalar && isScalar(node) ? node.value : node;
    else
      return isCollection(node) ? node.getIn(rest2, keepScalar) : void 0;
  }
  hasAllNullValues(allowScalar) {
    return this.items.every((node) => {
      if (!isPair(node))
        return false;
      const n = node.value;
      return n == null || allowScalar && isScalar(n) && n.value == null && !n.commentBefore && !n.comment && !n.tag;
    });
  }
  /**
   * Checks if the collection includes a value with the key `key`.
   */
  hasIn(path) {
    const [key, ...rest2] = path;
    if (rest2.length === 0)
      return this.has(key);
    const node = this.get(key, true);
    return isCollection(node) ? node.hasIn(rest2) : false;
  }
  /**
   * Sets a value in this collection. For `!!set`, `value` needs to be a
   * boolean to add/remove the item from the set.
   */
  setIn(path, value2) {
    const [key, ...rest2] = path;
    if (rest2.length === 0) {
      this.set(key, value2);
    } else {
      const node = this.get(key, true);
      if (isCollection(node))
        node.setIn(rest2, value2);
      else if (node === void 0 && this.schema)
        this.set(key, collectionFromPath(this.schema, rest2, value2));
      else
        throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest2}`);
    }
  }
};

// workflow-core/node_modules/yaml/browser/dist/stringify/stringifyComment.js
var stringifyComment = (str) => str.replace(/^(?!$)(?: $)?/gm, "#");
function indentComment(comment, indent) {
  if (/^\n+$/.test(comment))
    return comment.substring(1);
  return indent ? comment.replace(/^(?! *$)/gm, indent) : comment;
}
var lineComment = (str, indent, comment) => str.endsWith("\n") ? indentComment(comment, indent) : comment.includes("\n") ? "\n" + indentComment(comment, indent) : (str.endsWith(" ") ? "" : " ") + comment;

// workflow-core/node_modules/yaml/browser/dist/stringify/foldFlowLines.js
var FOLD_FLOW = "flow";
var FOLD_BLOCK = "block";
var FOLD_QUOTED = "quoted";
function foldFlowLines(text, indent, mode = "flow", { indentAtStart, lineWidth = 80, minContentWidth = 20, onFold, onOverflow } = {}) {
  if (!lineWidth || lineWidth < 0)
    return text;
  if (lineWidth < minContentWidth)
    minContentWidth = 0;
  const endStep = Math.max(1 + minContentWidth, 1 + lineWidth - indent.length);
  if (text.length <= endStep)
    return text;
  const folds = [];
  const escapedFolds = {};
  let end = lineWidth - indent.length;
  if (typeof indentAtStart === "number") {
    if (indentAtStart > lineWidth - Math.max(2, minContentWidth))
      folds.push(0);
    else
      end = lineWidth - indentAtStart;
  }
  let split = void 0;
  let prev = void 0;
  let overflow = false;
  let i = -1;
  let escStart = -1;
  let escEnd = -1;
  if (mode === FOLD_BLOCK) {
    i = consumeMoreIndentedLines(text, i, indent.length);
    if (i !== -1)
      end = i + endStep;
  }
  for (let ch; ch = text[i += 1]; ) {
    if (mode === FOLD_QUOTED && ch === "\\") {
      escStart = i;
      switch (text[i + 1]) {
        case "x":
          i += 3;
          break;
        case "u":
          i += 5;
          break;
        case "U":
          i += 9;
          break;
        default:
          i += 1;
      }
      escEnd = i;
    }
    if (ch === "\n") {
      if (mode === FOLD_BLOCK)
        i = consumeMoreIndentedLines(text, i, indent.length);
      end = i + indent.length + endStep;
      split = void 0;
    } else {
      if (ch === " " && prev && prev !== " " && prev !== "\n" && prev !== "	") {
        const next = text[i + 1];
        if (next && next !== " " && next !== "\n" && next !== "	")
          split = i;
      }
      if (i >= end) {
        if (split) {
          folds.push(split);
          end = split + endStep;
          split = void 0;
        } else if (mode === FOLD_QUOTED) {
          while (prev === " " || prev === "	") {
            prev = ch;
            ch = text[i += 1];
            overflow = true;
          }
          const j = i > escEnd + 1 ? i - 2 : escStart - 1;
          if (escapedFolds[j])
            return text;
          folds.push(j);
          escapedFolds[j] = true;
          end = j + endStep;
          split = void 0;
        } else {
          overflow = true;
        }
      }
    }
    prev = ch;
  }
  if (overflow && onOverflow)
    onOverflow();
  if (folds.length === 0)
    return text;
  if (onFold)
    onFold();
  let res = text.slice(0, folds[0]);
  for (let i2 = 0; i2 < folds.length; ++i2) {
    const fold = folds[i2];
    const end2 = folds[i2 + 1] || text.length;
    if (fold === 0)
      res = `
${indent}${text.slice(0, end2)}`;
    else {
      if (mode === FOLD_QUOTED && escapedFolds[fold])
        res += `${text[fold]}\\`;
      res += `
${indent}${text.slice(fold + 1, end2)}`;
    }
  }
  return res;
}
function consumeMoreIndentedLines(text, i, indent) {
  let end = i;
  let start = i + 1;
  let ch = text[start];
  while (ch === " " || ch === "	") {
    if (i < start + indent) {
      ch = text[++i];
    } else {
      do {
        ch = text[++i];
      } while (ch && ch !== "\n");
      end = i;
      start = i + 1;
      ch = text[start];
    }
  }
  return end;
}

// workflow-core/node_modules/yaml/browser/dist/stringify/stringifyString.js
var getFoldOptions = (ctx, isBlock2) => ({
  indentAtStart: isBlock2 ? ctx.indent.length : ctx.indentAtStart,
  lineWidth: ctx.options.lineWidth,
  minContentWidth: ctx.options.minContentWidth
});
var containsDocumentMarker = (str) => /^(%|---|\.\.\.)/m.test(str);
function lineLengthOverLimit(str, lineWidth, indentLength) {
  if (!lineWidth || lineWidth < 0)
    return false;
  const limit = lineWidth - indentLength;
  const strLen = str.length;
  if (strLen <= limit)
    return false;
  for (let i = 0, start = 0; i < strLen; ++i) {
    if (str[i] === "\n") {
      if (i - start > limit)
        return true;
      start = i + 1;
      if (strLen - start <= limit)
        return false;
    }
  }
  return true;
}
function doubleQuotedString(value2, ctx) {
  const json = JSON.stringify(value2);
  if (ctx.options.doubleQuotedAsJSON)
    return json;
  const { implicitKey } = ctx;
  const minMultiLineLength = ctx.options.doubleQuotedMinMultiLineLength;
  const indent = ctx.indent || (containsDocumentMarker(value2) ? "  " : "");
  let str = "";
  let start = 0;
  for (let i = 0, ch = json[i]; ch; ch = json[++i]) {
    if (ch === " " && json[i + 1] === "\\" && json[i + 2] === "n") {
      str += json.slice(start, i) + "\\ ";
      i += 1;
      start = i;
      ch = "\\";
    }
    if (ch === "\\")
      switch (json[i + 1]) {
        case "u":
          {
            str += json.slice(start, i);
            const code = json.substr(i + 2, 4);
            switch (code) {
              case "0000":
                str += "\\0";
                break;
              case "0007":
                str += "\\a";
                break;
              case "000b":
                str += "\\v";
                break;
              case "001b":
                str += "\\e";
                break;
              case "0085":
                str += "\\N";
                break;
              case "00a0":
                str += "\\_";
                break;
              case "2028":
                str += "\\L";
                break;
              case "2029":
                str += "\\P";
                break;
              default:
                if (code.substr(0, 2) === "00")
                  str += "\\x" + code.substr(2);
                else
                  str += json.substr(i, 6);
            }
            i += 5;
            start = i + 1;
          }
          break;
        case "n":
          if (implicitKey || json[i + 2] === '"' || json.length < minMultiLineLength) {
            i += 1;
          } else {
            str += json.slice(start, i) + "\n\n";
            while (json[i + 2] === "\\" && json[i + 3] === "n" && json[i + 4] !== '"') {
              str += "\n";
              i += 2;
            }
            str += indent;
            if (json[i + 2] === " ")
              str += "\\";
            i += 1;
            start = i + 1;
          }
          break;
        default:
          i += 1;
      }
  }
  str = start ? str + json.slice(start) : json;
  return implicitKey ? str : foldFlowLines(str, indent, FOLD_QUOTED, getFoldOptions(ctx, false));
}
function singleQuotedString(value2, ctx) {
  if (ctx.options.singleQuote === false || ctx.implicitKey && value2.includes("\n") || /[ \t]\n|\n[ \t]/.test(value2))
    return doubleQuotedString(value2, ctx);
  const indent = ctx.indent || (containsDocumentMarker(value2) ? "  " : "");
  const res = "'" + value2.replace(/'/g, "''").replace(/\n+/g, `$&
${indent}`) + "'";
  return ctx.implicitKey ? res : foldFlowLines(res, indent, FOLD_FLOW, getFoldOptions(ctx, false));
}
function quotedString(value2, ctx) {
  const { singleQuote } = ctx.options;
  let qs;
  if (singleQuote === false)
    qs = doubleQuotedString;
  else {
    const hasDouble = value2.includes('"');
    const hasSingle = value2.includes("'");
    if (hasDouble && !hasSingle)
      qs = singleQuotedString;
    else if (hasSingle && !hasDouble)
      qs = doubleQuotedString;
    else
      qs = singleQuote ? singleQuotedString : doubleQuotedString;
  }
  return qs(value2, ctx);
}
var blockEndNewlines;
try {
  blockEndNewlines = new RegExp("(^|(?<!\n))\n+(?!\n|$)", "g");
} catch {
  blockEndNewlines = /\n+(?!\n|$)/g;
}
function blockString({ comment, type, value: value2 }, ctx, onComment, onChompKeep) {
  const { blockQuote, commentString, lineWidth } = ctx.options;
  if (!blockQuote || /\n[\t ]+$/.test(value2)) {
    return quotedString(value2, ctx);
  }
  const indent = ctx.indent || (ctx.forceBlockIndent || containsDocumentMarker(value2) ? "  " : "");
  const literal = blockQuote === "literal" ? true : blockQuote === "folded" || type === Scalar.BLOCK_FOLDED ? false : type === Scalar.BLOCK_LITERAL ? true : !lineLengthOverLimit(value2, lineWidth, indent.length);
  if (!value2)
    return literal ? "|\n" : ">\n";
  let chomp;
  let endStart;
  for (endStart = value2.length; endStart > 0; --endStart) {
    const ch = value2[endStart - 1];
    if (ch !== "\n" && ch !== "	" && ch !== " ")
      break;
  }
  let end = value2.substring(endStart);
  const endNlPos = end.indexOf("\n");
  if (endNlPos === -1) {
    chomp = "-";
  } else if (value2 === end || endNlPos !== end.length - 1) {
    chomp = "+";
    if (onChompKeep)
      onChompKeep();
  } else {
    chomp = "";
  }
  if (end) {
    value2 = value2.slice(0, -end.length);
    if (end[end.length - 1] === "\n")
      end = end.slice(0, -1);
    end = end.replace(blockEndNewlines, `$&${indent}`);
  }
  let startWithSpace = false;
  let startEnd;
  let startNlPos = -1;
  for (startEnd = 0; startEnd < value2.length; ++startEnd) {
    const ch = value2[startEnd];
    if (ch === " ")
      startWithSpace = true;
    else if (ch === "\n")
      startNlPos = startEnd;
    else
      break;
  }
  let start = value2.substring(0, startNlPos < startEnd ? startNlPos + 1 : startEnd);
  if (start) {
    value2 = value2.substring(start.length);
    start = start.replace(/\n+/g, `$&${indent}`);
  }
  const indentSize = indent ? "2" : "1";
  let header = (startWithSpace ? indentSize : "") + chomp;
  if (comment) {
    header += " " + commentString(comment.replace(/ ?[\r\n]+/g, " "));
    if (onComment)
      onComment();
  }
  if (!literal) {
    const foldedValue = value2.replace(/\n+/g, "\n$&").replace(/(?:^|\n)([\t ].*)(?:([\n\t ]*)\n(?![\n\t ]))?/g, "$1$2").replace(/\n+/g, `$&${indent}`);
    let literalFallback = false;
    const foldOptions = getFoldOptions(ctx, true);
    if (blockQuote !== "folded" && type !== Scalar.BLOCK_FOLDED) {
      foldOptions.onOverflow = () => {
        literalFallback = true;
      };
    }
    const body = foldFlowLines(`${start}${foldedValue}${end}`, indent, FOLD_BLOCK, foldOptions);
    if (!literalFallback)
      return `>${header}
${indent}${body}`;
  }
  value2 = value2.replace(/\n+/g, `$&${indent}`);
  return `|${header}
${indent}${start}${value2}${end}`;
}
function plainString(item, ctx, onComment, onChompKeep) {
  const { type, value: value2 } = item;
  const { actualString, implicitKey, indent, indentStep, inFlow } = ctx;
  if (implicitKey && value2.includes("\n") || inFlow && /[[\]{},]/.test(value2)) {
    return quotedString(value2, ctx);
  }
  if (/^[\n\t ,[\]{}#&*!|>'"%@`]|^[?-]$|^[?-][ \t]|[\n:][ \t]|[ \t]\n|[\n\t ]#|[\n\t :]$/.test(value2)) {
    return implicitKey || inFlow || !value2.includes("\n") ? quotedString(value2, ctx) : blockString(item, ctx, onComment, onChompKeep);
  }
  if (!implicitKey && !inFlow && type !== Scalar.PLAIN && value2.includes("\n")) {
    return blockString(item, ctx, onComment, onChompKeep);
  }
  if (containsDocumentMarker(value2)) {
    if (indent === "") {
      ctx.forceBlockIndent = true;
      return blockString(item, ctx, onComment, onChompKeep);
    } else if (implicitKey && indent === indentStep) {
      return quotedString(value2, ctx);
    }
  }
  const str = value2.replace(/\n+/g, `$&
${indent}`);
  if (actualString) {
    const test = (tag) => tag.default && tag.tag !== "tag:yaml.org,2002:str" && tag.test?.test(str);
    const { compat, tags } = ctx.doc.schema;
    if (tags.some(test) || compat?.some(test))
      return quotedString(value2, ctx);
  }
  return implicitKey ? str : foldFlowLines(str, indent, FOLD_FLOW, getFoldOptions(ctx, false));
}
function stringifyString(item, ctx, onComment, onChompKeep) {
  const { implicitKey, inFlow } = ctx;
  const ss = typeof item.value === "string" ? item : Object.assign({}, item, { value: String(item.value) });
  let { type } = item;
  if (type !== Scalar.QUOTE_DOUBLE) {
    if (/[\x00-\x08\x0b-\x1f\x7f-\x9f\u{D800}-\u{DFFF}]/u.test(ss.value))
      type = Scalar.QUOTE_DOUBLE;
  }
  const _stringify = (_type) => {
    switch (_type) {
      case Scalar.BLOCK_FOLDED:
      case Scalar.BLOCK_LITERAL:
        return implicitKey || inFlow ? quotedString(ss.value, ctx) : blockString(ss, ctx, onComment, onChompKeep);
      case Scalar.QUOTE_DOUBLE:
        return doubleQuotedString(ss.value, ctx);
      case Scalar.QUOTE_SINGLE:
        return singleQuotedString(ss.value, ctx);
      case Scalar.PLAIN:
        return plainString(ss, ctx, onComment, onChompKeep);
      default:
        return null;
    }
  };
  let res = _stringify(type);
  if (res === null) {
    const { defaultKeyType, defaultStringType } = ctx.options;
    const t = implicitKey && defaultKeyType || defaultStringType;
    res = _stringify(t);
    if (res === null)
      throw new Error(`Unsupported default string type ${t}`);
  }
  return res;
}

// workflow-core/node_modules/yaml/browser/dist/stringify/stringify.js
function createStringifyContext(doc, options2) {
  const opt = Object.assign({
    blockQuote: true,
    commentString: stringifyComment,
    defaultKeyType: null,
    defaultStringType: "PLAIN",
    directives: null,
    doubleQuotedAsJSON: false,
    doubleQuotedMinMultiLineLength: 40,
    falseStr: "false",
    flowCollectionPadding: true,
    indentSeq: true,
    lineWidth: 80,
    minContentWidth: 20,
    nullStr: "null",
    simpleKeys: false,
    singleQuote: null,
    trailingComma: false,
    trueStr: "true",
    verifyAliasOrder: true
  }, doc.schema.toStringOptions, options2);
  let inFlow;
  switch (opt.collectionStyle) {
    case "block":
      inFlow = false;
      break;
    case "flow":
      inFlow = true;
      break;
    default:
      inFlow = null;
  }
  return {
    anchors: /* @__PURE__ */ new Set(),
    doc,
    flowCollectionPadding: opt.flowCollectionPadding ? " " : "",
    indent: "",
    indentStep: typeof opt.indent === "number" ? " ".repeat(opt.indent) : "  ",
    inFlow,
    options: opt
  };
}
function getTagObject(tags, item) {
  if (item.tag) {
    const match = tags.filter((t) => t.tag === item.tag);
    if (match.length > 0)
      return match.find((t) => t.format === item.format) ?? match[0];
  }
  let tagObj = void 0;
  let obj;
  if (isScalar(item)) {
    obj = item.value;
    let match = tags.filter((t) => t.identify?.(obj));
    if (match.length > 1) {
      const testMatch = match.filter((t) => t.test);
      if (testMatch.length > 0)
        match = testMatch;
    }
    tagObj = match.find((t) => t.format === item.format) ?? match.find((t) => !t.format);
  } else {
    obj = item;
    tagObj = tags.find((t) => t.nodeClass && obj instanceof t.nodeClass);
  }
  if (!tagObj) {
    const name2 = obj?.constructor?.name ?? (obj === null ? "null" : typeof obj);
    throw new Error(`Tag not resolved for ${name2} value`);
  }
  return tagObj;
}
function stringifyProps(node, tagObj, { anchors, doc }) {
  if (!doc.directives)
    return "";
  const props = [];
  const anchor = (isScalar(node) || isCollection(node)) && node.anchor;
  if (anchor && anchorIsValid(anchor)) {
    anchors.add(anchor);
    props.push(`&${anchor}`);
  }
  const tag = node.tag ?? (tagObj.default ? null : tagObj.tag);
  if (tag)
    props.push(doc.directives.tagString(tag));
  return props.join(" ");
}
function stringify(item, ctx, onComment, onChompKeep) {
  if (isPair(item))
    return item.toString(ctx, onComment, onChompKeep);
  if (isAlias(item)) {
    if (ctx.doc.directives)
      return item.toString(ctx);
    if (ctx.resolvedAliases?.has(item)) {
      throw new TypeError(`Cannot stringify circular structure without alias nodes`);
    } else {
      if (ctx.resolvedAliases)
        ctx.resolvedAliases.add(item);
      else
        ctx.resolvedAliases = /* @__PURE__ */ new Set([item]);
      item = item.resolve(ctx.doc);
    }
  }
  let tagObj = void 0;
  const node = isNode(item) ? item : ctx.doc.createNode(item, { onTagObj: (o) => tagObj = o });
  tagObj ?? (tagObj = getTagObject(ctx.doc.schema.tags, node));
  const props = stringifyProps(node, tagObj, ctx);
  if (props.length > 0)
    ctx.indentAtStart = (ctx.indentAtStart ?? 0) + props.length + 1;
  const str = typeof tagObj.stringify === "function" ? tagObj.stringify(node, ctx, onComment, onChompKeep) : isScalar(node) ? stringifyString(node, ctx, onComment, onChompKeep) : node.toString(ctx, onComment, onChompKeep);
  if (!props)
    return str;
  return isScalar(node) || str[0] === "{" || str[0] === "[" ? `${props} ${str}` : `${props}
${ctx.indent}${str}`;
}

// workflow-core/node_modules/yaml/browser/dist/stringify/stringifyPair.js
function stringifyPair({ key, value: value2 }, ctx, onComment, onChompKeep) {
  const { allNullValues, doc, indent, indentStep, options: { commentString, indentSeq, simpleKeys } } = ctx;
  let keyComment = isNode(key) && key.comment || null;
  if (simpleKeys) {
    if (keyComment) {
      throw new Error("With simple keys, key nodes cannot have comments");
    }
    if (isCollection(key) || !isNode(key) && typeof key === "object") {
      const msg = "With simple keys, collection cannot be used as a key value";
      throw new Error(msg);
    }
  }
  let explicitKey = !simpleKeys && (!key || keyComment && value2 == null && !ctx.inFlow || isCollection(key) || (isScalar(key) ? key.type === Scalar.BLOCK_FOLDED || key.type === Scalar.BLOCK_LITERAL : typeof key === "object"));
  ctx = Object.assign({}, ctx, {
    allNullValues: false,
    implicitKey: !explicitKey && (simpleKeys || !allNullValues),
    indent: indent + indentStep
  });
  let keyCommentDone = false;
  let chompKeep = false;
  let str = stringify(key, ctx, () => keyCommentDone = true, () => chompKeep = true);
  if (!explicitKey && !ctx.inFlow && str.length > 1024) {
    if (simpleKeys)
      throw new Error("With simple keys, single line scalar must not span more than 1024 characters");
    explicitKey = true;
  }
  if (ctx.inFlow) {
    if (allNullValues || value2 == null) {
      if (keyCommentDone && onComment)
        onComment();
      return str === "" ? "?" : explicitKey ? `? ${str}` : str;
    }
  } else if (allNullValues && !simpleKeys || value2 == null && explicitKey) {
    str = `? ${str}`;
    if (keyComment && !keyCommentDone) {
      str += lineComment(str, ctx.indent, commentString(keyComment));
    } else if (chompKeep && onChompKeep)
      onChompKeep();
    return str;
  }
  if (keyCommentDone)
    keyComment = null;
  if (explicitKey) {
    if (keyComment)
      str += lineComment(str, ctx.indent, commentString(keyComment));
    str = `? ${str}
${indent}:`;
  } else {
    str = `${str}:`;
    if (keyComment)
      str += lineComment(str, ctx.indent, commentString(keyComment));
  }
  let vsb, vcb, valueComment;
  if (isNode(value2)) {
    vsb = !!value2.spaceBefore;
    vcb = value2.commentBefore;
    valueComment = value2.comment;
  } else {
    vsb = false;
    vcb = null;
    valueComment = null;
    if (value2 && typeof value2 === "object")
      value2 = doc.createNode(value2);
  }
  ctx.implicitKey = false;
  if (!explicitKey && !keyComment && isScalar(value2))
    ctx.indentAtStart = str.length + 1;
  chompKeep = false;
  if (!indentSeq && indentStep.length >= 2 && !ctx.inFlow && !explicitKey && isSeq(value2) && !value2.flow && !value2.tag && !value2.anchor) {
    ctx.indent = ctx.indent.substring(2);
  }
  let valueCommentDone = false;
  const valueStr = stringify(value2, ctx, () => valueCommentDone = true, () => chompKeep = true);
  let ws = " ";
  if (keyComment || vsb || vcb) {
    ws = vsb ? "\n" : "";
    if (vcb) {
      const cs = commentString(vcb);
      ws += `
${indentComment(cs, ctx.indent)}`;
    }
    if (valueStr === "" && !ctx.inFlow) {
      if (ws === "\n" && valueComment)
        ws = "\n\n";
    } else {
      ws += `
${ctx.indent}`;
    }
  } else if (!explicitKey && isCollection(value2)) {
    const vs0 = valueStr[0];
    const nl0 = valueStr.indexOf("\n");
    const hasNewline = nl0 !== -1;
    const flow = ctx.inFlow ?? value2.flow ?? value2.items.length === 0;
    if (hasNewline || !flow) {
      let hasPropsLine = false;
      if (hasNewline && (vs0 === "&" || vs0 === "!")) {
        let sp0 = valueStr.indexOf(" ");
        if (vs0 === "&" && sp0 !== -1 && sp0 < nl0 && valueStr[sp0 + 1] === "!") {
          sp0 = valueStr.indexOf(" ", sp0 + 1);
        }
        if (sp0 === -1 || nl0 < sp0)
          hasPropsLine = true;
      }
      if (!hasPropsLine)
        ws = `
${ctx.indent}`;
    }
  } else if (valueStr === "" || valueStr[0] === "\n") {
    ws = "";
  }
  str += ws + valueStr;
  if (ctx.inFlow) {
    if (valueCommentDone && onComment)
      onComment();
  } else if (valueComment && !valueCommentDone) {
    str += lineComment(str, ctx.indent, commentString(valueComment));
  } else if (chompKeep && onChompKeep) {
    onChompKeep();
  }
  return str;
}

// workflow-core/node_modules/yaml/browser/dist/log.js
function warn(logLevel, warning) {
  if (logLevel === "debug" || logLevel === "warn") {
    console.warn(warning);
  }
}

// workflow-core/node_modules/yaml/browser/dist/schema/yaml-1.1/merge.js
var MERGE_KEY = "<<";
var merge = {
  identify: (value2) => value2 === MERGE_KEY || typeof value2 === "symbol" && value2.description === MERGE_KEY,
  default: "key",
  tag: "tag:yaml.org,2002:merge",
  test: /^<<$/,
  resolve: () => Object.assign(new Scalar(Symbol(MERGE_KEY)), {
    addToJSMap: addMergeToJSMap
  }),
  stringify: () => MERGE_KEY
};
var isMergeKey = (ctx, key) => (merge.identify(key) || isScalar(key) && (!key.type || key.type === Scalar.PLAIN) && merge.identify(key.value)) && ctx?.doc.schema.tags.some((tag) => tag.tag === merge.tag && tag.default);
function addMergeToJSMap(ctx, map2, value2) {
  const source = resolveAliasValue(ctx, value2);
  if (isSeq(source))
    for (const it of source.items)
      mergeValue(ctx, map2, it);
  else if (Array.isArray(source))
    for (const it of source)
      mergeValue(ctx, map2, it);
  else
    mergeValue(ctx, map2, source);
}
function mergeValue(ctx, map2, value2) {
  const source = resolveAliasValue(ctx, value2);
  if (!isMap(source))
    throw new Error("Merge sources must be maps or map aliases");
  const srcMap = source.toJSON(null, ctx, Map);
  for (const [key, value3] of srcMap) {
    if (map2 instanceof Map) {
      if (!map2.has(key))
        map2.set(key, value3);
    } else if (map2 instanceof Set) {
      map2.add(key);
    } else if (!Object.prototype.hasOwnProperty.call(map2, key)) {
      Object.defineProperty(map2, key, {
        value: value3,
        writable: true,
        enumerable: true,
        configurable: true
      });
    }
  }
  return map2;
}
function resolveAliasValue(ctx, value2) {
  return ctx && isAlias(value2) ? value2.resolve(ctx.doc, ctx) : value2;
}

// workflow-core/node_modules/yaml/browser/dist/nodes/addPairToJSMap.js
function addPairToJSMap(ctx, map2, { key, value: value2 }) {
  if (isNode(key) && key.addToJSMap)
    key.addToJSMap(ctx, map2, value2);
  else if (isMergeKey(ctx, key))
    addMergeToJSMap(ctx, map2, value2);
  else {
    const jsKey = toJS(key, "", ctx);
    if (map2 instanceof Map) {
      map2.set(jsKey, toJS(value2, jsKey, ctx));
    } else if (map2 instanceof Set) {
      map2.add(jsKey);
    } else {
      const stringKey = stringifyKey(key, jsKey, ctx);
      const jsValue = toJS(value2, stringKey, ctx);
      if (stringKey in map2)
        Object.defineProperty(map2, stringKey, {
          value: jsValue,
          writable: true,
          enumerable: true,
          configurable: true
        });
      else
        map2[stringKey] = jsValue;
    }
  }
  return map2;
}
function stringifyKey(key, jsKey, ctx) {
  if (jsKey === null)
    return "";
  if (typeof jsKey !== "object")
    return String(jsKey);
  if (isNode(key) && ctx?.doc) {
    const strCtx = createStringifyContext(ctx.doc, {});
    strCtx.anchors = /* @__PURE__ */ new Set();
    for (const node of ctx.anchors.keys())
      strCtx.anchors.add(node.anchor);
    strCtx.inFlow = true;
    strCtx.inStringifyKey = true;
    const strKey = key.toString(strCtx);
    if (!ctx.mapKeyWarned) {
      let jsonStr = JSON.stringify(strKey);
      if (jsonStr.length > 40)
        jsonStr = jsonStr.substring(0, 36) + '..."';
      warn(ctx.doc.options.logLevel, `Keys with collection values will be stringified due to JS Object restrictions: ${jsonStr}. Set mapAsMap: true to use object keys.`);
      ctx.mapKeyWarned = true;
    }
    return strKey;
  }
  return JSON.stringify(jsKey);
}

// workflow-core/node_modules/yaml/browser/dist/nodes/Pair.js
function createPair(key, value2, ctx) {
  const k = createNode(key, void 0, ctx);
  const v = createNode(value2, void 0, ctx);
  return new Pair(k, v);
}
var Pair = class _Pair {
  constructor(key, value2 = null) {
    Object.defineProperty(this, NODE_TYPE, { value: PAIR });
    this.key = key;
    this.value = value2;
  }
  clone(schema4) {
    let { key, value: value2 } = this;
    if (isNode(key))
      key = key.clone(schema4);
    if (isNode(value2))
      value2 = value2.clone(schema4);
    return new _Pair(key, value2);
  }
  toJSON(_, ctx) {
    const pair = ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
    return addPairToJSMap(ctx, pair, this);
  }
  toString(ctx, onComment, onChompKeep) {
    return ctx?.doc ? stringifyPair(this, ctx, onComment, onChompKeep) : JSON.stringify(this);
  }
};

// workflow-core/node_modules/yaml/browser/dist/stringify/stringifyCollection.js
function stringifyCollection(collection, ctx, options2) {
  const flow = ctx.inFlow ?? collection.flow;
  const stringify4 = flow ? stringifyFlowCollection : stringifyBlockCollection;
  return stringify4(collection, ctx, options2);
}
function stringifyBlockCollection({ comment, items }, ctx, { blockItemPrefix, flowChars, itemIndent, onChompKeep, onComment }) {
  const { indent, options: { commentString } } = ctx;
  const itemCtx = Object.assign({}, ctx, { indent: itemIndent, type: null });
  let chompKeep = false;
  const lines = [];
  for (let i = 0; i < items.length; ++i) {
    const item = items[i];
    let comment2 = null;
    if (isNode(item)) {
      if (!chompKeep && item.spaceBefore)
        lines.push("");
      addCommentBefore(ctx, lines, item.commentBefore, chompKeep);
      if (item.comment)
        comment2 = item.comment;
    } else if (isPair(item)) {
      const ik = isNode(item.key) ? item.key : null;
      if (ik) {
        if (!chompKeep && ik.spaceBefore)
          lines.push("");
        addCommentBefore(ctx, lines, ik.commentBefore, chompKeep);
      }
    }
    chompKeep = false;
    let str2 = stringify(item, itemCtx, () => comment2 = null, () => chompKeep = true);
    if (comment2)
      str2 += lineComment(str2, itemIndent, commentString(comment2));
    if (chompKeep && comment2)
      chompKeep = false;
    lines.push(blockItemPrefix + str2);
  }
  let str;
  if (lines.length === 0) {
    str = flowChars.start + flowChars.end;
  } else {
    str = lines[0];
    for (let i = 1; i < lines.length; ++i) {
      const line = lines[i];
      str += line ? `
${indent}${line}` : "\n";
    }
  }
  if (comment) {
    str += "\n" + indentComment(commentString(comment), indent);
    if (onComment)
      onComment();
  } else if (chompKeep && onChompKeep)
    onChompKeep();
  return str;
}
function stringifyFlowCollection({ items }, ctx, { flowChars, itemIndent }) {
  const { indent, indentStep, flowCollectionPadding: fcPadding, options: { commentString } } = ctx;
  itemIndent += indentStep;
  const itemCtx = Object.assign({}, ctx, {
    indent: itemIndent,
    inFlow: true,
    type: null
  });
  let reqNewline = false;
  let linesAtValue = 0;
  const lines = [];
  for (let i = 0; i < items.length; ++i) {
    const item = items[i];
    let comment = null;
    if (isNode(item)) {
      if (item.spaceBefore)
        lines.push("");
      addCommentBefore(ctx, lines, item.commentBefore, false);
      if (item.comment)
        comment = item.comment;
    } else if (isPair(item)) {
      const ik = isNode(item.key) ? item.key : null;
      if (ik) {
        if (ik.spaceBefore)
          lines.push("");
        addCommentBefore(ctx, lines, ik.commentBefore, false);
        if (ik.comment)
          reqNewline = true;
      }
      const iv = isNode(item.value) ? item.value : null;
      if (iv) {
        if (iv.comment)
          comment = iv.comment;
        if (iv.commentBefore)
          reqNewline = true;
      } else if (item.value == null && ik?.comment) {
        comment = ik.comment;
      }
    }
    if (comment)
      reqNewline = true;
    let str = stringify(item, itemCtx, () => comment = null);
    reqNewline || (reqNewline = lines.length > linesAtValue || str.includes("\n"));
    if (i < items.length - 1) {
      str += ",";
    } else if (ctx.options.trailingComma) {
      if (ctx.options.lineWidth > 0) {
        reqNewline || (reqNewline = lines.reduce((sum, line) => sum + line.length + 2, 2) + (str.length + 2) > ctx.options.lineWidth);
      }
      if (reqNewline) {
        str += ",";
      }
    }
    if (comment)
      str += lineComment(str, itemIndent, commentString(comment));
    lines.push(str);
    linesAtValue = lines.length;
  }
  const { start, end } = flowChars;
  if (lines.length === 0) {
    return start + end;
  } else {
    if (!reqNewline) {
      const len = lines.reduce((sum, line) => sum + line.length + 2, 2);
      reqNewline = ctx.options.lineWidth > 0 && len > ctx.options.lineWidth;
    }
    if (reqNewline) {
      let str = start;
      for (const line of lines)
        str += line ? `
${indentStep}${indent}${line}` : "\n";
      return `${str}
${indent}${end}`;
    } else {
      return `${start}${fcPadding}${lines.join(" ")}${fcPadding}${end}`;
    }
  }
}
function addCommentBefore({ indent, options: { commentString } }, lines, comment, chompKeep) {
  if (comment && chompKeep)
    comment = comment.replace(/^\n+/, "");
  if (comment) {
    const ic = indentComment(commentString(comment), indent);
    lines.push(ic.trimStart());
  }
}

// workflow-core/node_modules/yaml/browser/dist/nodes/YAMLMap.js
function findPair(items, key) {
  const k = isScalar(key) ? key.value : key;
  for (const it of items) {
    if (isPair(it)) {
      if (it.key === key || it.key === k)
        return it;
      if (isScalar(it.key) && it.key.value === k)
        return it;
    }
  }
  return void 0;
}
var YAMLMap = class extends Collection {
  static get tagName() {
    return "tag:yaml.org,2002:map";
  }
  constructor(schema4) {
    super(MAP, schema4);
    this.items = [];
  }
  /**
   * A generic collection parsing method that can be extended
   * to other node classes that inherit from YAMLMap
   */
  static from(schema4, obj, ctx) {
    const { keepUndefined, replacer } = ctx;
    const map2 = new this(schema4);
    const add = (key, value2) => {
      if (typeof replacer === "function")
        value2 = replacer.call(obj, key, value2);
      else if (Array.isArray(replacer) && !replacer.includes(key))
        return;
      if (value2 !== void 0 || keepUndefined)
        map2.items.push(createPair(key, value2, ctx));
    };
    if (obj instanceof Map) {
      for (const [key, value2] of obj)
        add(key, value2);
    } else if (obj && typeof obj === "object") {
      for (const key of Object.keys(obj))
        add(key, obj[key]);
    }
    if (typeof schema4.sortMapEntries === "function") {
      map2.items.sort(schema4.sortMapEntries);
    }
    return map2;
  }
  /**
   * Adds a value to the collection.
   *
   * @param overwrite - If not set `true`, using a key that is already in the
   *   collection will throw. Otherwise, overwrites the previous value.
   */
  add(pair, overwrite) {
    let _pair;
    if (isPair(pair))
      _pair = pair;
    else if (!pair || typeof pair !== "object" || !("key" in pair)) {
      _pair = new Pair(pair, pair?.value);
    } else
      _pair = new Pair(pair.key, pair.value);
    const prev = findPair(this.items, _pair.key);
    const sortEntries = this.schema?.sortMapEntries;
    if (prev) {
      if (!overwrite)
        throw new Error(`Key ${_pair.key} already set`);
      if (isScalar(prev.value) && isScalarValue(_pair.value))
        prev.value.value = _pair.value;
      else
        prev.value = _pair.value;
    } else if (sortEntries) {
      const i = this.items.findIndex((item) => sortEntries(_pair, item) < 0);
      if (i === -1)
        this.items.push(_pair);
      else
        this.items.splice(i, 0, _pair);
    } else {
      this.items.push(_pair);
    }
  }
  delete(key) {
    const it = findPair(this.items, key);
    if (!it)
      return false;
    const del = this.items.splice(this.items.indexOf(it), 1);
    return del.length > 0;
  }
  get(key, keepScalar) {
    const it = findPair(this.items, key);
    const node = it?.value;
    return (!keepScalar && isScalar(node) ? node.value : node) ?? void 0;
  }
  has(key) {
    return !!findPair(this.items, key);
  }
  set(key, value2) {
    this.add(new Pair(key, value2), true);
  }
  /**
   * @param ctx - Conversion context, originally set in Document#toJS()
   * @param {Class} Type - If set, forces the returned collection type
   * @returns Instance of Type, Map, or Object
   */
  toJSON(_, ctx, Type) {
    const map2 = Type ? new Type() : ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
    if (ctx?.onCreate)
      ctx.onCreate(map2);
    for (const item of this.items)
      addPairToJSMap(ctx, map2, item);
    return map2;
  }
  toString(ctx, onComment, onChompKeep) {
    if (!ctx)
      return JSON.stringify(this);
    for (const item of this.items) {
      if (!isPair(item))
        throw new Error(`Map items must all be pairs; found ${JSON.stringify(item)} instead`);
    }
    if (!ctx.allNullValues && this.hasAllNullValues(false))
      ctx = Object.assign({}, ctx, { allNullValues: true });
    return stringifyCollection(this, ctx, {
      blockItemPrefix: "",
      flowChars: { start: "{", end: "}" },
      itemIndent: ctx.indent || "",
      onChompKeep,
      onComment
    });
  }
};

// workflow-core/node_modules/yaml/browser/dist/schema/common/map.js
var map = {
  collection: "map",
  default: true,
  nodeClass: YAMLMap,
  tag: "tag:yaml.org,2002:map",
  resolve(map2, onError) {
    if (!isMap(map2))
      onError("Expected a mapping for this tag");
    return map2;
  },
  createNode: (schema4, obj, ctx) => YAMLMap.from(schema4, obj, ctx)
};

// workflow-core/node_modules/yaml/browser/dist/nodes/YAMLSeq.js
var YAMLSeq = class extends Collection {
  static get tagName() {
    return "tag:yaml.org,2002:seq";
  }
  constructor(schema4) {
    super(SEQ, schema4);
    this.items = [];
  }
  add(value2) {
    this.items.push(value2);
  }
  /**
   * Removes a value from the collection.
   *
   * `key` must contain a representation of an integer for this to succeed.
   * It may be wrapped in a `Scalar`.
   *
   * @returns `true` if the item was found and removed.
   */
  delete(key) {
    const idx = asItemIndex(key);
    if (typeof idx !== "number")
      return false;
    const del = this.items.splice(idx, 1);
    return del.length > 0;
  }
  get(key, keepScalar) {
    const idx = asItemIndex(key);
    if (typeof idx !== "number")
      return void 0;
    const it = this.items[idx];
    return !keepScalar && isScalar(it) ? it.value : it;
  }
  /**
   * Checks if the collection includes a value with the key `key`.
   *
   * `key` must contain a representation of an integer for this to succeed.
   * It may be wrapped in a `Scalar`.
   */
  has(key) {
    const idx = asItemIndex(key);
    return typeof idx === "number" && idx < this.items.length;
  }
  /**
   * Sets a value in this collection. For `!!set`, `value` needs to be a
   * boolean to add/remove the item from the set.
   *
   * If `key` does not contain a representation of an integer, this will throw.
   * It may be wrapped in a `Scalar`.
   */
  set(key, value2) {
    const idx = asItemIndex(key);
    if (typeof idx !== "number")
      throw new Error(`Expected a valid index, not ${key}.`);
    const prev = this.items[idx];
    if (isScalar(prev) && isScalarValue(value2))
      prev.value = value2;
    else
      this.items[idx] = value2;
  }
  toJSON(_, ctx) {
    const seq2 = [];
    if (ctx?.onCreate)
      ctx.onCreate(seq2);
    let i = 0;
    for (const item of this.items)
      seq2.push(toJS(item, String(i++), ctx));
    return seq2;
  }
  toString(ctx, onComment, onChompKeep) {
    if (!ctx)
      return JSON.stringify(this);
    return stringifyCollection(this, ctx, {
      blockItemPrefix: "- ",
      flowChars: { start: "[", end: "]" },
      itemIndent: (ctx.indent || "") + "  ",
      onChompKeep,
      onComment
    });
  }
  static from(schema4, obj, ctx) {
    const { replacer } = ctx;
    const seq2 = new this(schema4);
    if (obj && Symbol.iterator in Object(obj)) {
      let i = 0;
      for (let it of obj) {
        if (typeof replacer === "function") {
          const key = obj instanceof Set ? it : String(i++);
          it = replacer.call(obj, key, it);
        }
        seq2.items.push(createNode(it, void 0, ctx));
      }
    }
    return seq2;
  }
};
function asItemIndex(key) {
  let idx = isScalar(key) ? key.value : key;
  if (idx && typeof idx === "string")
    idx = Number(idx);
  return typeof idx === "number" && Number.isInteger(idx) && idx >= 0 ? idx : null;
}

// workflow-core/node_modules/yaml/browser/dist/schema/common/seq.js
var seq = {
  collection: "seq",
  default: true,
  nodeClass: YAMLSeq,
  tag: "tag:yaml.org,2002:seq",
  resolve(seq2, onError) {
    if (!isSeq(seq2))
      onError("Expected a sequence for this tag");
    return seq2;
  },
  createNode: (schema4, obj, ctx) => YAMLSeq.from(schema4, obj, ctx)
};

// workflow-core/node_modules/yaml/browser/dist/schema/common/string.js
var string = {
  identify: (value2) => typeof value2 === "string",
  default: true,
  tag: "tag:yaml.org,2002:str",
  resolve: (str) => str,
  stringify(item, ctx, onComment, onChompKeep) {
    ctx = Object.assign({ actualString: true }, ctx);
    return stringifyString(item, ctx, onComment, onChompKeep);
  }
};

// workflow-core/node_modules/yaml/browser/dist/schema/common/null.js
var nullTag = {
  identify: (value2) => value2 == null,
  createNode: () => new Scalar(null),
  default: true,
  tag: "tag:yaml.org,2002:null",
  test: /^(?:~|[Nn]ull|NULL)?$/,
  resolve: () => new Scalar(null),
  stringify: ({ source }, ctx) => typeof source === "string" && nullTag.test.test(source) ? source : ctx.options.nullStr
};

// workflow-core/node_modules/yaml/browser/dist/schema/core/bool.js
var boolTag = {
  identify: (value2) => typeof value2 === "boolean",
  default: true,
  tag: "tag:yaml.org,2002:bool",
  test: /^(?:[Tt]rue|TRUE|[Ff]alse|FALSE)$/,
  resolve: (str) => new Scalar(str[0] === "t" || str[0] === "T"),
  stringify({ source, value: value2 }, ctx) {
    if (source && boolTag.test.test(source)) {
      const sv = source[0] === "t" || source[0] === "T";
      if (value2 === sv)
        return source;
    }
    return value2 ? ctx.options.trueStr : ctx.options.falseStr;
  }
};

// workflow-core/node_modules/yaml/browser/dist/stringify/stringifyNumber.js
function stringifyNumber({ format, minFractionDigits, tag, value: value2 }) {
  if (typeof value2 === "bigint")
    return String(value2);
  const num = typeof value2 === "number" ? value2 : Number(value2);
  if (!isFinite(num))
    return isNaN(num) ? ".nan" : num < 0 ? "-.inf" : ".inf";
  let n = Object.is(value2, -0) ? "-0" : JSON.stringify(value2);
  if (!format && minFractionDigits && (!tag || tag === "tag:yaml.org,2002:float") && /^-?\d/.test(n) && !n.includes("e")) {
    let i = n.indexOf(".");
    if (i < 0) {
      i = n.length;
      n += ".";
    }
    let d = minFractionDigits - (n.length - i - 1);
    while (d-- > 0)
      n += "0";
  }
  return n;
}

// workflow-core/node_modules/yaml/browser/dist/schema/core/float.js
var floatNaN = {
  identify: (value2) => typeof value2 === "number",
  default: true,
  tag: "tag:yaml.org,2002:float",
  test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
  resolve: (str) => str.slice(-3).toLowerCase() === "nan" ? NaN : str[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
  stringify: stringifyNumber
};
var floatExp = {
  identify: (value2) => typeof value2 === "number",
  default: true,
  tag: "tag:yaml.org,2002:float",
  format: "EXP",
  test: /^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)[eE][-+]?[0-9]+$/,
  resolve: (str) => parseFloat(str),
  stringify(node) {
    const num = Number(node.value);
    return isFinite(num) ? num.toExponential() : stringifyNumber(node);
  }
};
var float = {
  identify: (value2) => typeof value2 === "number",
  default: true,
  tag: "tag:yaml.org,2002:float",
  test: /^[-+]?(?:\.[0-9]+|[0-9]+\.[0-9]*)$/,
  resolve(str) {
    const node = new Scalar(parseFloat(str));
    const dot = str.indexOf(".");
    if (dot !== -1 && str[str.length - 1] === "0")
      node.minFractionDigits = str.length - dot - 1;
    return node;
  },
  stringify: stringifyNumber
};

// workflow-core/node_modules/yaml/browser/dist/schema/core/int.js
var intIdentify = (value2) => typeof value2 === "bigint" || Number.isInteger(value2);
var intResolve = (str, offset, radix, { intAsBigInt }) => intAsBigInt ? BigInt(str) : parseInt(str.substring(offset), radix);
function intStringify(node, radix, prefix) {
  const { value: value2 } = node;
  if (intIdentify(value2) && value2 >= 0)
    return prefix + value2.toString(radix);
  return stringifyNumber(node);
}
var intOct = {
  identify: (value2) => intIdentify(value2) && value2 >= 0,
  default: true,
  tag: "tag:yaml.org,2002:int",
  format: "OCT",
  test: /^0o[0-7]+$/,
  resolve: (str, _onError, opt) => intResolve(str, 2, 8, opt),
  stringify: (node) => intStringify(node, 8, "0o")
};
var int = {
  identify: intIdentify,
  default: true,
  tag: "tag:yaml.org,2002:int",
  test: /^[-+]?[0-9]+$/,
  resolve: (str, _onError, opt) => intResolve(str, 0, 10, opt),
  stringify: stringifyNumber
};
var intHex = {
  identify: (value2) => intIdentify(value2) && value2 >= 0,
  default: true,
  tag: "tag:yaml.org,2002:int",
  format: "HEX",
  test: /^0x[0-9a-fA-F]+$/,
  resolve: (str, _onError, opt) => intResolve(str, 2, 16, opt),
  stringify: (node) => intStringify(node, 16, "0x")
};

// workflow-core/node_modules/yaml/browser/dist/schema/core/schema.js
var schema = [
  map,
  seq,
  string,
  nullTag,
  boolTag,
  intOct,
  int,
  intHex,
  floatNaN,
  floatExp,
  float
];

// workflow-core/node_modules/yaml/browser/dist/schema/json/schema.js
function intIdentify2(value2) {
  return typeof value2 === "bigint" || Number.isInteger(value2);
}
var stringifyJSON = ({ value: value2 }) => JSON.stringify(value2);
var jsonScalars = [
  {
    identify: (value2) => typeof value2 === "string",
    default: true,
    tag: "tag:yaml.org,2002:str",
    resolve: (str) => str,
    stringify: stringifyJSON
  },
  {
    identify: (value2) => value2 == null,
    createNode: () => new Scalar(null),
    default: true,
    tag: "tag:yaml.org,2002:null",
    test: /^null$/,
    resolve: () => null,
    stringify: stringifyJSON
  },
  {
    identify: (value2) => typeof value2 === "boolean",
    default: true,
    tag: "tag:yaml.org,2002:bool",
    test: /^true$|^false$/,
    resolve: (str) => str === "true",
    stringify: stringifyJSON
  },
  {
    identify: intIdentify2,
    default: true,
    tag: "tag:yaml.org,2002:int",
    test: /^-?(?:0|[1-9][0-9]*)$/,
    resolve: (str, _onError, { intAsBigInt }) => intAsBigInt ? BigInt(str) : parseInt(str, 10),
    stringify: ({ value: value2 }) => intIdentify2(value2) ? value2.toString() : JSON.stringify(value2)
  },
  {
    identify: (value2) => typeof value2 === "number",
    default: true,
    tag: "tag:yaml.org,2002:float",
    test: /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]*)?(?:[eE][-+]?[0-9]+)?$/,
    resolve: (str) => parseFloat(str),
    stringify: stringifyJSON
  }
];
var jsonError = {
  default: true,
  tag: "",
  test: /^/,
  resolve(str, onError) {
    onError(`Unresolved plain scalar ${JSON.stringify(str)}`);
    return str;
  }
};
var schema2 = [map, seq].concat(jsonScalars, jsonError);

// workflow-core/node_modules/yaml/browser/dist/schema/yaml-1.1/binary.js
var binary = {
  identify: (value2) => value2 instanceof Uint8Array,
  // Buffer inherits from Uint8Array
  default: false,
  tag: "tag:yaml.org,2002:binary",
  /**
   * Returns a Buffer in node and an Uint8Array in browsers
   *
   * To use the resulting buffer as an image, you'll want to do something like:
   *
   *   const blob = new Blob([buffer], { type: 'image/jpeg' })
   *   document.querySelector('#photo').src = URL.createObjectURL(blob)
   */
  resolve(src, onError) {
    if (typeof atob === "function") {
      const str = atob(src.replace(/[\n\r]/g, ""));
      const buffer = new Uint8Array(str.length);
      for (let i = 0; i < str.length; ++i)
        buffer[i] = str.charCodeAt(i);
      return buffer;
    } else {
      onError("This environment does not support reading binary tags; either Buffer or atob is required");
      return src;
    }
  },
  stringify({ comment, type, value: value2 }, ctx, onComment, onChompKeep) {
    if (!value2)
      return "";
    const buf = value2;
    let str;
    if (typeof btoa === "function") {
      let s = "";
      for (let i = 0; i < buf.length; ++i)
        s += String.fromCharCode(buf[i]);
      str = btoa(s);
    } else {
      throw new Error("This environment does not support writing binary tags; either Buffer or btoa is required");
    }
    type ?? (type = Scalar.BLOCK_LITERAL);
    if (type !== Scalar.QUOTE_DOUBLE) {
      const lineWidth = Math.max(ctx.options.lineWidth - ctx.indent.length, ctx.options.minContentWidth);
      const n = Math.ceil(str.length / lineWidth);
      const lines = new Array(n);
      for (let i = 0, o = 0; i < n; ++i, o += lineWidth) {
        lines[i] = str.substr(o, lineWidth);
      }
      str = lines.join(type === Scalar.BLOCK_LITERAL ? "\n" : " ");
    }
    return stringifyString({ comment, type, value: str }, ctx, onComment, onChompKeep);
  }
};

// workflow-core/node_modules/yaml/browser/dist/schema/yaml-1.1/pairs.js
function resolvePairs(seq2, onError) {
  if (isSeq(seq2)) {
    for (let i = 0; i < seq2.items.length; ++i) {
      let item = seq2.items[i];
      if (isPair(item))
        continue;
      else if (isMap(item)) {
        if (item.items.length > 1)
          onError("Each pair must have its own sequence indicator");
        const pair = item.items[0] || new Pair(new Scalar(null));
        if (item.commentBefore)
          pair.key.commentBefore = pair.key.commentBefore ? `${item.commentBefore}
${pair.key.commentBefore}` : item.commentBefore;
        if (item.comment) {
          const cn = pair.value ?? pair.key;
          cn.comment = cn.comment ? `${item.comment}
${cn.comment}` : item.comment;
        }
        item = pair;
      }
      seq2.items[i] = isPair(item) ? item : new Pair(item);
    }
  } else
    onError("Expected a sequence for this tag");
  return seq2;
}
function createPairs(schema4, iterable, ctx) {
  const { replacer } = ctx;
  const pairs2 = new YAMLSeq(schema4);
  pairs2.tag = "tag:yaml.org,2002:pairs";
  let i = 0;
  if (iterable && Symbol.iterator in Object(iterable))
    for (let it of iterable) {
      if (typeof replacer === "function")
        it = replacer.call(iterable, String(i++), it);
      let key, value2;
      if (Array.isArray(it)) {
        if (it.length === 2) {
          key = it[0];
          value2 = it[1];
        } else
          throw new TypeError(`Expected [key, value] tuple: ${it}`);
      } else if (it && it instanceof Object) {
        const keys = Object.keys(it);
        if (keys.length === 1) {
          key = keys[0];
          value2 = it[key];
        } else {
          throw new TypeError(`Expected tuple with one key, not ${keys.length} keys`);
        }
      } else {
        key = it;
      }
      pairs2.items.push(createPair(key, value2, ctx));
    }
  return pairs2;
}
var pairs = {
  collection: "seq",
  default: false,
  tag: "tag:yaml.org,2002:pairs",
  resolve: resolvePairs,
  createNode: createPairs
};

// workflow-core/node_modules/yaml/browser/dist/schema/yaml-1.1/omap.js
var YAMLOMap = class _YAMLOMap extends YAMLSeq {
  constructor() {
    super();
    this.add = YAMLMap.prototype.add.bind(this);
    this.delete = YAMLMap.prototype.delete.bind(this);
    this.get = YAMLMap.prototype.get.bind(this);
    this.has = YAMLMap.prototype.has.bind(this);
    this.set = YAMLMap.prototype.set.bind(this);
    this.tag = _YAMLOMap.tag;
  }
  /**
   * If `ctx` is given, the return type is actually `Map<unknown, unknown>`,
   * but TypeScript won't allow widening the signature of a child method.
   */
  toJSON(_, ctx) {
    if (!ctx)
      return super.toJSON(_);
    const map2 = /* @__PURE__ */ new Map();
    if (ctx?.onCreate)
      ctx.onCreate(map2);
    for (const pair of this.items) {
      let key, value2;
      if (isPair(pair)) {
        key = toJS(pair.key, "", ctx);
        value2 = toJS(pair.value, key, ctx);
      } else {
        key = toJS(pair, "", ctx);
      }
      if (map2.has(key))
        throw new Error("Ordered maps must not include duplicate keys");
      map2.set(key, value2);
    }
    return map2;
  }
  static from(schema4, iterable, ctx) {
    const pairs2 = createPairs(schema4, iterable, ctx);
    const omap2 = new this();
    omap2.items = pairs2.items;
    return omap2;
  }
};
YAMLOMap.tag = "tag:yaml.org,2002:omap";
var omap = {
  collection: "seq",
  identify: (value2) => value2 instanceof Map,
  nodeClass: YAMLOMap,
  default: false,
  tag: "tag:yaml.org,2002:omap",
  resolve(seq2, onError) {
    const pairs2 = resolvePairs(seq2, onError);
    const seenKeys = [];
    for (const { key } of pairs2.items) {
      if (isScalar(key)) {
        if (seenKeys.includes(key.value)) {
          onError(`Ordered maps must not include duplicate keys: ${key.value}`);
        } else {
          seenKeys.push(key.value);
        }
      }
    }
    return Object.assign(new YAMLOMap(), pairs2);
  },
  createNode: (schema4, iterable, ctx) => YAMLOMap.from(schema4, iterable, ctx)
};

// workflow-core/node_modules/yaml/browser/dist/schema/yaml-1.1/bool.js
function boolStringify({ value: value2, source }, ctx) {
  const boolObj = value2 ? trueTag : falseTag;
  if (source && boolObj.test.test(source))
    return source;
  return value2 ? ctx.options.trueStr : ctx.options.falseStr;
}
var trueTag = {
  identify: (value2) => value2 === true,
  default: true,
  tag: "tag:yaml.org,2002:bool",
  test: /^(?:Y|y|[Yy]es|YES|[Tt]rue|TRUE|[Oo]n|ON)$/,
  resolve: () => new Scalar(true),
  stringify: boolStringify
};
var falseTag = {
  identify: (value2) => value2 === false,
  default: true,
  tag: "tag:yaml.org,2002:bool",
  test: /^(?:N|n|[Nn]o|NO|[Ff]alse|FALSE|[Oo]ff|OFF)$/,
  resolve: () => new Scalar(false),
  stringify: boolStringify
};

// workflow-core/node_modules/yaml/browser/dist/schema/yaml-1.1/float.js
var floatNaN2 = {
  identify: (value2) => typeof value2 === "number",
  default: true,
  tag: "tag:yaml.org,2002:float",
  test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
  resolve: (str) => str.slice(-3).toLowerCase() === "nan" ? NaN : str[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
  stringify: stringifyNumber
};
var floatExp2 = {
  identify: (value2) => typeof value2 === "number",
  default: true,
  tag: "tag:yaml.org,2002:float",
  format: "EXP",
  test: /^[-+]?(?:[0-9][0-9_]*)?(?:\.[0-9_]*)?[eE][-+]?[0-9]+$/,
  resolve: (str) => parseFloat(str.replace(/_/g, "")),
  stringify(node) {
    const num = Number(node.value);
    return isFinite(num) ? num.toExponential() : stringifyNumber(node);
  }
};
var float2 = {
  identify: (value2) => typeof value2 === "number",
  default: true,
  tag: "tag:yaml.org,2002:float",
  test: /^[-+]?(?:[0-9][0-9_]*)?\.[0-9_]*$/,
  resolve(str) {
    const node = new Scalar(parseFloat(str.replace(/_/g, "")));
    const dot = str.indexOf(".");
    if (dot !== -1) {
      const f = str.substring(dot + 1).replace(/_/g, "");
      if (f[f.length - 1] === "0")
        node.minFractionDigits = f.length;
    }
    return node;
  },
  stringify: stringifyNumber
};

// workflow-core/node_modules/yaml/browser/dist/schema/yaml-1.1/int.js
var intIdentify3 = (value2) => typeof value2 === "bigint" || Number.isInteger(value2);
function intResolve2(str, offset, radix, { intAsBigInt }) {
  const sign = str[0];
  if (sign === "-" || sign === "+")
    offset += 1;
  str = str.substring(offset).replace(/_/g, "");
  if (intAsBigInt) {
    switch (radix) {
      case 2:
        str = `0b${str}`;
        break;
      case 8:
        str = `0o${str}`;
        break;
      case 16:
        str = `0x${str}`;
        break;
    }
    const n2 = BigInt(str);
    return sign === "-" ? BigInt(-1) * n2 : n2;
  }
  const n = parseInt(str, radix);
  return sign === "-" ? -1 * n : n;
}
function intStringify2(node, radix, prefix) {
  const { value: value2 } = node;
  if (intIdentify3(value2)) {
    const str = value2.toString(radix);
    return value2 < 0 ? "-" + prefix + str.substr(1) : prefix + str;
  }
  return stringifyNumber(node);
}
var intBin = {
  identify: intIdentify3,
  default: true,
  tag: "tag:yaml.org,2002:int",
  format: "BIN",
  test: /^[-+]?0b[0-1_]+$/,
  resolve: (str, _onError, opt) => intResolve2(str, 2, 2, opt),
  stringify: (node) => intStringify2(node, 2, "0b")
};
var intOct2 = {
  identify: intIdentify3,
  default: true,
  tag: "tag:yaml.org,2002:int",
  format: "OCT",
  test: /^[-+]?0[0-7_]+$/,
  resolve: (str, _onError, opt) => intResolve2(str, 1, 8, opt),
  stringify: (node) => intStringify2(node, 8, "0")
};
var int2 = {
  identify: intIdentify3,
  default: true,
  tag: "tag:yaml.org,2002:int",
  test: /^[-+]?[0-9][0-9_]*$/,
  resolve: (str, _onError, opt) => intResolve2(str, 0, 10, opt),
  stringify: stringifyNumber
};
var intHex2 = {
  identify: intIdentify3,
  default: true,
  tag: "tag:yaml.org,2002:int",
  format: "HEX",
  test: /^[-+]?0x[0-9a-fA-F_]+$/,
  resolve: (str, _onError, opt) => intResolve2(str, 2, 16, opt),
  stringify: (node) => intStringify2(node, 16, "0x")
};

// workflow-core/node_modules/yaml/browser/dist/schema/yaml-1.1/set.js
var YAMLSet = class _YAMLSet extends YAMLMap {
  constructor(schema4) {
    super(schema4);
    this.tag = _YAMLSet.tag;
  }
  add(key) {
    let pair;
    if (isPair(key))
      pair = key;
    else if (key && typeof key === "object" && "key" in key && "value" in key && key.value === null)
      pair = new Pair(key.key, null);
    else
      pair = new Pair(key, null);
    const prev = findPair(this.items, pair.key);
    if (!prev)
      this.items.push(pair);
  }
  /**
   * If `keepPair` is `true`, returns the Pair matching `key`.
   * Otherwise, returns the value of that Pair's key.
   */
  get(key, keepPair) {
    const pair = findPair(this.items, key);
    return !keepPair && isPair(pair) ? isScalar(pair.key) ? pair.key.value : pair.key : pair;
  }
  set(key, value2) {
    if (typeof value2 !== "boolean")
      throw new Error(`Expected boolean value for set(key, value) in a YAML set, not ${typeof value2}`);
    const prev = findPair(this.items, key);
    if (prev && !value2) {
      this.items.splice(this.items.indexOf(prev), 1);
    } else if (!prev && value2) {
      this.items.push(new Pair(key));
    }
  }
  toJSON(_, ctx) {
    return super.toJSON(_, ctx, Set);
  }
  toString(ctx, onComment, onChompKeep) {
    if (!ctx)
      return JSON.stringify(this);
    if (this.hasAllNullValues(true))
      return super.toString(Object.assign({}, ctx, { allNullValues: true }), onComment, onChompKeep);
    else
      throw new Error("Set items must all have null values");
  }
  static from(schema4, iterable, ctx) {
    const { replacer } = ctx;
    const set2 = new this(schema4);
    if (iterable && Symbol.iterator in Object(iterable))
      for (let value2 of iterable) {
        if (typeof replacer === "function")
          value2 = replacer.call(iterable, value2, value2);
        set2.items.push(createPair(value2, null, ctx));
      }
    return set2;
  }
};
YAMLSet.tag = "tag:yaml.org,2002:set";
var set = {
  collection: "map",
  identify: (value2) => value2 instanceof Set,
  nodeClass: YAMLSet,
  default: false,
  tag: "tag:yaml.org,2002:set",
  createNode: (schema4, iterable, ctx) => YAMLSet.from(schema4, iterable, ctx),
  resolve(map2, onError) {
    if (isMap(map2)) {
      if (map2.hasAllNullValues(true))
        return Object.assign(new YAMLSet(), map2);
      else
        onError("Set items must all have null values");
    } else
      onError("Expected a mapping for this tag");
    return map2;
  }
};

// workflow-core/node_modules/yaml/browser/dist/schema/yaml-1.1/timestamp.js
function parseSexagesimal(str, asBigInt) {
  const sign = str[0];
  const parts2 = sign === "-" || sign === "+" ? str.substring(1) : str;
  const num = (n) => asBigInt ? BigInt(n) : Number(n);
  const res = parts2.replace(/_/g, "").split(":").reduce((res2, p) => res2 * num(60) + num(p), num(0));
  return sign === "-" ? num(-1) * res : res;
}
function stringifySexagesimal(node) {
  let { value: value2 } = node;
  let num = (n) => n;
  if (typeof value2 === "bigint")
    num = (n) => BigInt(n);
  else if (isNaN(value2) || !isFinite(value2))
    return stringifyNumber(node);
  let sign = "";
  if (value2 < 0) {
    sign = "-";
    value2 *= num(-1);
  }
  const _60 = num(60);
  const parts2 = [value2 % _60];
  if (value2 < 60) {
    parts2.unshift(0);
  } else {
    value2 = (value2 - parts2[0]) / _60;
    parts2.unshift(value2 % _60);
    if (value2 >= 60) {
      value2 = (value2 - parts2[0]) / _60;
      parts2.unshift(value2);
    }
  }
  return sign + parts2.map((n) => String(n).padStart(2, "0")).join(":").replace(/000000\d*$/, "");
}
var intTime = {
  identify: (value2) => typeof value2 === "bigint" || Number.isInteger(value2),
  default: true,
  tag: "tag:yaml.org,2002:int",
  format: "TIME",
  test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+$/,
  resolve: (str, _onError, { intAsBigInt }) => parseSexagesimal(str, intAsBigInt),
  stringify: stringifySexagesimal
};
var floatTime = {
  identify: (value2) => typeof value2 === "number",
  default: true,
  tag: "tag:yaml.org,2002:float",
  format: "TIME",
  test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+\.[0-9_]*$/,
  resolve: (str) => parseSexagesimal(str, false),
  stringify: stringifySexagesimal
};
var timestamp = {
  identify: (value2) => value2 instanceof Date,
  default: true,
  tag: "tag:yaml.org,2002:timestamp",
  // If the time zone is omitted, the timestamp is assumed to be specified in UTC. The time part
  // may be omitted altogether, resulting in a date format. In such a case, the time part is
  // assumed to be 00:00:00Z (start of day, UTC).
  test: RegExp("^([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})(?:(?:t|T|[ \\t]+)([0-9]{1,2}):([0-9]{1,2}):([0-9]{1,2}(\\.[0-9]+)?)(?:[ \\t]*(Z|[-+][012]?[0-9](?::[0-9]{2})?))?)?$"),
  resolve(str) {
    const match = str.match(timestamp.test);
    if (!match)
      throw new Error("!!timestamp expects a date, starting with yyyy-mm-dd");
    const [, year, month, day, hour, minute, second] = match.map(Number);
    const millisec = match[7] ? Number((match[7] + "00").substr(1, 3)) : 0;
    let date = Date.UTC(year, month - 1, day, hour || 0, minute || 0, second || 0, millisec);
    const tz = match[8];
    if (tz && tz !== "Z") {
      let d = parseSexagesimal(tz, false);
      if (Math.abs(d) < 30)
        d *= 60;
      date -= 6e4 * d;
    }
    return new Date(date);
  },
  stringify: ({ value: value2 }) => value2?.toISOString().replace(/(T00:00:00)?\.000Z$/, "") ?? ""
};

// workflow-core/node_modules/yaml/browser/dist/schema/yaml-1.1/schema.js
var schema3 = [
  map,
  seq,
  string,
  nullTag,
  trueTag,
  falseTag,
  intBin,
  intOct2,
  int2,
  intHex2,
  floatNaN2,
  floatExp2,
  float2,
  binary,
  merge,
  omap,
  pairs,
  set,
  intTime,
  floatTime,
  timestamp
];

// workflow-core/node_modules/yaml/browser/dist/schema/tags.js
var schemas = /* @__PURE__ */ new Map([
  ["core", schema],
  ["failsafe", [map, seq, string]],
  ["json", schema2],
  ["yaml11", schema3],
  ["yaml-1.1", schema3]
]);
var tagsByName = {
  binary,
  bool: boolTag,
  float,
  floatExp,
  floatNaN,
  floatTime,
  int,
  intHex,
  intOct,
  intTime,
  map,
  merge,
  null: nullTag,
  omap,
  pairs,
  seq,
  set,
  timestamp
};
var coreKnownTags = {
  "tag:yaml.org,2002:binary": binary,
  "tag:yaml.org,2002:merge": merge,
  "tag:yaml.org,2002:omap": omap,
  "tag:yaml.org,2002:pairs": pairs,
  "tag:yaml.org,2002:set": set,
  "tag:yaml.org,2002:timestamp": timestamp
};
function getTags(customTags, schemaName, addMergeTag) {
  const schemaTags = schemas.get(schemaName);
  if (schemaTags && !customTags) {
    return addMergeTag && !schemaTags.includes(merge) ? schemaTags.concat(merge) : schemaTags.slice();
  }
  let tags = schemaTags;
  if (!tags) {
    if (Array.isArray(customTags))
      tags = [];
    else {
      const keys = Array.from(schemas.keys()).filter((key) => key !== "yaml11").map((key) => JSON.stringify(key)).join(", ");
      throw new Error(`Unknown schema "${schemaName}"; use one of ${keys} or define customTags array`);
    }
  }
  if (Array.isArray(customTags)) {
    for (const tag of customTags)
      tags = tags.concat(tag);
  } else if (typeof customTags === "function") {
    tags = customTags(tags.slice());
  }
  if (addMergeTag)
    tags = tags.concat(merge);
  return tags.reduce((tags2, tag) => {
    const tagObj = typeof tag === "string" ? tagsByName[tag] : tag;
    if (!tagObj) {
      const tagName = JSON.stringify(tag);
      const keys = Object.keys(tagsByName).map((key) => JSON.stringify(key)).join(", ");
      throw new Error(`Unknown custom tag ${tagName}; use one of ${keys}`);
    }
    if (!tags2.includes(tagObj))
      tags2.push(tagObj);
    return tags2;
  }, []);
}

// workflow-core/node_modules/yaml/browser/dist/schema/Schema.js
var sortMapEntriesByKey = (a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
var Schema = class _Schema {
  constructor({ compat, customTags, merge: merge2, resolveKnownTags, schema: schema4, sortMapEntries, toStringDefaults }) {
    this.compat = Array.isArray(compat) ? getTags(compat, "compat") : compat ? getTags(null, compat) : null;
    this.name = typeof schema4 === "string" && schema4 || "core";
    this.knownTags = resolveKnownTags ? coreKnownTags : {};
    this.tags = getTags(customTags, this.name, merge2);
    this.toStringOptions = toStringDefaults ?? null;
    Object.defineProperty(this, MAP, { value: map });
    Object.defineProperty(this, SCALAR, { value: string });
    Object.defineProperty(this, SEQ, { value: seq });
    this.sortMapEntries = typeof sortMapEntries === "function" ? sortMapEntries : sortMapEntries === true ? sortMapEntriesByKey : null;
  }
  clone() {
    const copy = Object.create(_Schema.prototype, Object.getOwnPropertyDescriptors(this));
    copy.tags = this.tags.slice();
    return copy;
  }
};

// workflow-core/node_modules/yaml/browser/dist/stringify/stringifyDocument.js
function stringifyDocument(doc, options2) {
  const lines = [];
  let hasDirectives = options2.directives === true;
  if (options2.directives !== false && doc.directives) {
    const dir = doc.directives.toString(doc);
    if (dir) {
      lines.push(dir);
      hasDirectives = true;
    } else if (doc.directives.docStart)
      hasDirectives = true;
  }
  if (hasDirectives)
    lines.push("---");
  const ctx = createStringifyContext(doc, options2);
  const { commentString } = ctx.options;
  if (doc.commentBefore) {
    if (lines.length !== 1)
      lines.unshift("");
    const cs = commentString(doc.commentBefore);
    lines.unshift(indentComment(cs, ""));
  }
  let chompKeep = false;
  let contentComment = null;
  if (doc.contents) {
    if (isNode(doc.contents)) {
      if (doc.contents.spaceBefore && hasDirectives)
        lines.push("");
      if (doc.contents.commentBefore) {
        const cs = commentString(doc.contents.commentBefore);
        lines.push(indentComment(cs, ""));
      }
      ctx.forceBlockIndent = !!doc.comment;
      contentComment = doc.contents.comment;
    }
    const onChompKeep = contentComment ? void 0 : () => chompKeep = true;
    let body = stringify(doc.contents, ctx, () => contentComment = null, onChompKeep);
    if (contentComment)
      body += lineComment(body, "", commentString(contentComment));
    if ((body[0] === "|" || body[0] === ">") && lines[lines.length - 1] === "---") {
      lines[lines.length - 1] = `--- ${body}`;
    } else
      lines.push(body);
  } else {
    lines.push(stringify(doc.contents, ctx));
  }
  if (doc.directives?.docEnd) {
    if (doc.comment) {
      const cs = commentString(doc.comment);
      if (cs.includes("\n")) {
        lines.push("...");
        lines.push(indentComment(cs, ""));
      } else {
        lines.push(`... ${cs}`);
      }
    } else {
      lines.push("...");
    }
  } else {
    let dc = doc.comment;
    if (dc && chompKeep)
      dc = dc.replace(/^\n+/, "");
    if (dc) {
      if ((!chompKeep || contentComment) && lines[lines.length - 1] !== "")
        lines.push("");
      lines.push(indentComment(commentString(dc), ""));
    }
  }
  return lines.join("\n") + "\n";
}

// workflow-core/node_modules/yaml/browser/dist/doc/Document.js
var Document = class _Document {
  constructor(value2, replacer, options2) {
    this.commentBefore = null;
    this.comment = null;
    this.errors = [];
    this.warnings = [];
    Object.defineProperty(this, NODE_TYPE, { value: DOC });
    let _replacer = null;
    if (typeof replacer === "function" || Array.isArray(replacer)) {
      _replacer = replacer;
    } else if (options2 === void 0 && replacer) {
      options2 = replacer;
      replacer = void 0;
    }
    const opt = Object.assign({
      intAsBigInt: false,
      keepSourceTokens: false,
      logLevel: "warn",
      prettyErrors: true,
      strict: true,
      stringKeys: false,
      uniqueKeys: true,
      version: "1.2"
    }, options2);
    this.options = opt;
    let { version } = opt;
    if (options2?._directives) {
      this.directives = options2._directives.atDocument();
      if (this.directives.yaml.explicit)
        version = this.directives.yaml.version;
    } else
      this.directives = new Directives({ version });
    this.setSchema(version, options2);
    this.contents = value2 === void 0 ? null : this.createNode(value2, _replacer, options2);
  }
  /**
   * Create a deep copy of this Document and its contents.
   *
   * Custom Node values that inherit from `Object` still refer to their original instances.
   */
  clone() {
    const copy = Object.create(_Document.prototype, {
      [NODE_TYPE]: { value: DOC }
    });
    copy.commentBefore = this.commentBefore;
    copy.comment = this.comment;
    copy.errors = this.errors.slice();
    copy.warnings = this.warnings.slice();
    copy.options = Object.assign({}, this.options);
    if (this.directives)
      copy.directives = this.directives.clone();
    copy.schema = this.schema.clone();
    copy.contents = isNode(this.contents) ? this.contents.clone(copy.schema) : this.contents;
    if (this.range)
      copy.range = this.range.slice();
    return copy;
  }
  /** Adds a value to the document. */
  add(value2) {
    if (assertCollection(this.contents))
      this.contents.add(value2);
  }
  /** Adds a value to the document. */
  addIn(path, value2) {
    if (assertCollection(this.contents))
      this.contents.addIn(path, value2);
  }
  /**
   * Create a new `Alias` node, ensuring that the target `node` has the required anchor.
   *
   * If `node` already has an anchor, `name` is ignored.
   * Otherwise, the `node.anchor` value will be set to `name`,
   * or if an anchor with that name is already present in the document,
   * `name` will be used as a prefix for a new unique anchor.
   * If `name` is undefined, the generated anchor will use 'a' as a prefix.
   */
  createAlias(node, name2) {
    if (!node.anchor) {
      const prev = anchorNames(this);
      node.anchor = // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
      !name2 || prev.has(name2) ? findNewAnchor(name2 || "a", prev) : name2;
    }
    return new Alias(node.anchor);
  }
  createNode(value2, replacer, options2) {
    let _replacer = void 0;
    if (typeof replacer === "function") {
      value2 = replacer.call({ "": value2 }, "", value2);
      _replacer = replacer;
    } else if (Array.isArray(replacer)) {
      const keyToStr = (v) => typeof v === "number" || v instanceof String || v instanceof Number;
      const asStr = replacer.filter(keyToStr).map(String);
      if (asStr.length > 0)
        replacer = replacer.concat(asStr);
      _replacer = replacer;
    } else if (options2 === void 0 && replacer) {
      options2 = replacer;
      replacer = void 0;
    }
    const { aliasDuplicateObjects, anchorPrefix, flow, keepUndefined, onTagObj, tag } = options2 ?? {};
    const { onAnchor, setAnchors, sourceObjects } = createNodeAnchors(
      this,
      // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
      anchorPrefix || "a"
    );
    const ctx = {
      aliasDuplicateObjects: aliasDuplicateObjects ?? true,
      keepUndefined: keepUndefined ?? false,
      onAnchor,
      onTagObj,
      replacer: _replacer,
      schema: this.schema,
      sourceObjects
    };
    const node = createNode(value2, tag, ctx);
    if (flow && isCollection(node))
      node.flow = true;
    setAnchors();
    return node;
  }
  /**
   * Convert a key and a value into a `Pair` using the current schema,
   * recursively wrapping all values as `Scalar` or `Collection` nodes.
   */
  createPair(key, value2, options2 = {}) {
    const k = this.createNode(key, null, options2);
    const v = this.createNode(value2, null, options2);
    return new Pair(k, v);
  }
  /**
   * Removes a value from the document.
   * @returns `true` if the item was found and removed.
   */
  delete(key) {
    return assertCollection(this.contents) ? this.contents.delete(key) : false;
  }
  /**
   * Removes a value from the document.
   * @returns `true` if the item was found and removed.
   */
  deleteIn(path) {
    if (isEmptyPath(path)) {
      if (this.contents == null)
        return false;
      this.contents = null;
      return true;
    }
    return assertCollection(this.contents) ? this.contents.deleteIn(path) : false;
  }
  /**
   * Returns item at `key`, or `undefined` if not found. By default unwraps
   * scalar values from their surrounding node; to disable set `keepScalar` to
   * `true` (collections are always returned intact).
   */
  get(key, keepScalar) {
    return isCollection(this.contents) ? this.contents.get(key, keepScalar) : void 0;
  }
  /**
   * Returns item at `path`, or `undefined` if not found. By default unwraps
   * scalar values from their surrounding node; to disable set `keepScalar` to
   * `true` (collections are always returned intact).
   */
  getIn(path, keepScalar) {
    if (isEmptyPath(path))
      return !keepScalar && isScalar(this.contents) ? this.contents.value : this.contents;
    return isCollection(this.contents) ? this.contents.getIn(path, keepScalar) : void 0;
  }
  /**
   * Checks if the document includes a value with the key `key`.
   */
  has(key) {
    return isCollection(this.contents) ? this.contents.has(key) : false;
  }
  /**
   * Checks if the document includes a value at `path`.
   */
  hasIn(path) {
    if (isEmptyPath(path))
      return this.contents !== void 0;
    return isCollection(this.contents) ? this.contents.hasIn(path) : false;
  }
  /**
   * Sets a value in this document. For `!!set`, `value` needs to be a
   * boolean to add/remove the item from the set.
   */
  set(key, value2) {
    if (this.contents == null) {
      this.contents = collectionFromPath(this.schema, [key], value2);
    } else if (assertCollection(this.contents)) {
      this.contents.set(key, value2);
    }
  }
  /**
   * Sets a value in this document. For `!!set`, `value` needs to be a
   * boolean to add/remove the item from the set.
   */
  setIn(path, value2) {
    if (isEmptyPath(path)) {
      this.contents = value2;
    } else if (this.contents == null) {
      this.contents = collectionFromPath(this.schema, Array.from(path), value2);
    } else if (assertCollection(this.contents)) {
      this.contents.setIn(path, value2);
    }
  }
  /**
   * Change the YAML version and schema used by the document.
   * A `null` version disables support for directives, explicit tags, anchors, and aliases.
   * It also requires the `schema` option to be given as a `Schema` instance value.
   *
   * Overrides all previously set schema options.
   */
  setSchema(version, options2 = {}) {
    if (typeof version === "number")
      version = String(version);
    let opt;
    switch (version) {
      case "1.1":
        if (this.directives)
          this.directives.yaml.version = "1.1";
        else
          this.directives = new Directives({ version: "1.1" });
        opt = { resolveKnownTags: false, schema: "yaml-1.1" };
        break;
      case "1.2":
      case "next":
        if (this.directives)
          this.directives.yaml.version = version;
        else
          this.directives = new Directives({ version });
        opt = { resolveKnownTags: true, schema: "core" };
        break;
      case null:
        if (this.directives)
          delete this.directives;
        opt = null;
        break;
      default: {
        const sv = JSON.stringify(version);
        throw new Error(`Expected '1.1', '1.2' or null as first argument, but found: ${sv}`);
      }
    }
    if (options2.schema instanceof Object)
      this.schema = options2.schema;
    else if (opt)
      this.schema = new Schema(Object.assign(opt, options2));
    else
      throw new Error(`With a null YAML version, the { schema: Schema } option is required`);
  }
  // json & jsonArg are only used from toJSON()
  toJS({ json, jsonArg, mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
    const ctx = {
      anchors: /* @__PURE__ */ new Map(),
      doc: this,
      keep: !json,
      mapAsMap: mapAsMap === true,
      mapKeyWarned: false,
      maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
    };
    const res = toJS(this.contents, jsonArg ?? "", ctx);
    if (typeof onAnchor === "function")
      for (const { count, res: res2 } of ctx.anchors.values())
        onAnchor(res2, count);
    return typeof reviver === "function" ? applyReviver(reviver, { "": res }, "", res) : res;
  }
  /**
   * A JSON representation of the document `contents`.
   *
   * @param jsonArg Used by `JSON.stringify` to indicate the array index or
   *   property name.
   */
  toJSON(jsonArg, onAnchor) {
    return this.toJS({ json: true, jsonArg, mapAsMap: false, onAnchor });
  }
  /** A YAML representation of the document. */
  toString(options2 = {}) {
    if (this.errors.length > 0)
      throw new Error("Document with errors cannot be stringified");
    if ("indent" in options2 && (!Number.isInteger(options2.indent) || Number(options2.indent) <= 0)) {
      const s = JSON.stringify(options2.indent);
      throw new Error(`"indent" option must be a positive integer, not ${s}`);
    }
    return stringifyDocument(this, options2);
  }
};
function assertCollection(contents) {
  if (isCollection(contents))
    return true;
  throw new Error("Expected a YAML collection as document contents");
}

// workflow-core/node_modules/yaml/browser/dist/errors.js
var YAMLError = class extends Error {
  constructor(name2, pos, code, message) {
    super();
    this.name = name2;
    this.code = code;
    this.message = message;
    this.pos = pos;
  }
};
var YAMLParseError = class extends YAMLError {
  constructor(pos, code, message) {
    super("YAMLParseError", pos, code, message);
  }
};
var YAMLWarning = class extends YAMLError {
  constructor(pos, code, message) {
    super("YAMLWarning", pos, code, message);
  }
};
var prettifyError = (src, lc) => (error) => {
  if (error.pos[0] === -1)
    return;
  error.linePos = error.pos.map((pos) => lc.linePos(pos));
  const { line, col } = error.linePos[0];
  error.message += ` at line ${line}, column ${col}`;
  let ci = col - 1;
  let lineStr = src.substring(lc.lineStarts[line - 1], lc.lineStarts[line]).replace(/[\n\r]+$/, "");
  if (ci >= 60 && lineStr.length > 80) {
    const trimStart = Math.min(ci - 39, lineStr.length - 79);
    lineStr = "…" + lineStr.substring(trimStart);
    ci -= trimStart - 1;
  }
  if (lineStr.length > 80)
    lineStr = lineStr.substring(0, 79) + "…";
  if (line > 1 && /^ *$/.test(lineStr.substring(0, ci))) {
    let prev = src.substring(lc.lineStarts[line - 2], lc.lineStarts[line - 1]);
    if (prev.length > 80)
      prev = prev.substring(0, 79) + "…\n";
    lineStr = prev + lineStr;
  }
  if (/[^ ]/.test(lineStr)) {
    let count = 1;
    const end = error.linePos[1];
    if (end?.line === line && end.col > col) {
      count = Math.max(1, Math.min(end.col - col, 80 - ci));
    }
    const pointer = " ".repeat(ci) + "^".repeat(count);
    error.message += `:

${lineStr}
${pointer}
`;
  }
};

// workflow-core/node_modules/yaml/browser/dist/compose/resolve-props.js
function resolveProps(tokens, { flow, indicator, next, offset, onError, parentIndent, startOnNewline }) {
  let spaceBefore = false;
  let atNewline = startOnNewline;
  let hasSpace = startOnNewline;
  let comment = "";
  let commentSep = "";
  let hasNewline = false;
  let reqSpace = false;
  let tab = null;
  let anchor = null;
  let tag = null;
  let newlineAfterProp = null;
  let comma = null;
  let found = null;
  let start = null;
  for (const token of tokens) {
    if (reqSpace) {
      if (token.type !== "space" && token.type !== "newline" && token.type !== "comma")
        onError(token.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
      reqSpace = false;
    }
    if (tab) {
      if (atNewline && token.type !== "comment" && token.type !== "newline") {
        onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
      }
      tab = null;
    }
    switch (token.type) {
      case "space":
        if (!flow && (indicator !== "doc-start" || next?.type !== "flow-collection") && token.source.includes("	")) {
          tab = token;
        }
        hasSpace = true;
        break;
      case "comment": {
        if (!hasSpace)
          onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
        const cb = token.source.substring(1) || " ";
        if (!comment)
          comment = cb;
        else
          comment += commentSep + cb;
        commentSep = "";
        atNewline = false;
        break;
      }
      case "newline":
        if (atNewline) {
          if (comment)
            comment += token.source;
          else if (!found || indicator !== "seq-item-ind")
            spaceBefore = true;
        } else
          commentSep += token.source;
        atNewline = true;
        hasNewline = true;
        if (anchor || tag)
          newlineAfterProp = token;
        hasSpace = true;
        break;
      case "anchor":
        if (anchor)
          onError(token, "MULTIPLE_ANCHORS", "A node can have at most one anchor");
        if (token.source.endsWith(":"))
          onError(token.offset + token.source.length - 1, "BAD_ALIAS", "Anchor ending in : is ambiguous", true);
        anchor = token;
        start ?? (start = token.offset);
        atNewline = false;
        hasSpace = false;
        reqSpace = true;
        break;
      case "tag": {
        if (tag)
          onError(token, "MULTIPLE_TAGS", "A node can have at most one tag");
        tag = token;
        start ?? (start = token.offset);
        atNewline = false;
        hasSpace = false;
        reqSpace = true;
        break;
      }
      case indicator:
        if (anchor || tag)
          onError(token, "BAD_PROP_ORDER", `Anchors and tags must be after the ${token.source} indicator`);
        if (found)
          onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.source} in ${flow ?? "collection"}`);
        found = token;
        atNewline = indicator === "seq-item-ind" || indicator === "explicit-key-ind";
        hasSpace = false;
        break;
      case "comma":
        if (flow) {
          if (comma)
            onError(token, "UNEXPECTED_TOKEN", `Unexpected , in ${flow}`);
          comma = token;
          atNewline = false;
          hasSpace = false;
          break;
        }
      // else fallthrough
      default:
        onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.type} token`);
        atNewline = false;
        hasSpace = false;
    }
  }
  const last = tokens[tokens.length - 1];
  const end = last ? last.offset + last.source.length : offset;
  if (reqSpace && next && next.type !== "space" && next.type !== "newline" && next.type !== "comma" && (next.type !== "scalar" || next.source !== "")) {
    onError(next.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
  }
  if (tab && (atNewline && tab.indent <= parentIndent || next?.type === "block-map" || next?.type === "block-seq"))
    onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
  return {
    comma,
    found,
    spaceBefore,
    comment,
    hasNewline,
    anchor,
    tag,
    newlineAfterProp,
    end,
    start: start ?? end
  };
}

// workflow-core/node_modules/yaml/browser/dist/compose/util-contains-newline.js
function containsNewline(key) {
  if (!key)
    return null;
  switch (key.type) {
    case "alias":
    case "scalar":
    case "double-quoted-scalar":
    case "single-quoted-scalar":
      if (key.source.includes("\n"))
        return true;
      if (key.end) {
        for (const st of key.end)
          if (st.type === "newline")
            return true;
      }
      return false;
    case "flow-collection":
      for (const it of key.items) {
        for (const st of it.start)
          if (st.type === "newline")
            return true;
        if (it.sep) {
          for (const st of it.sep)
            if (st.type === "newline")
              return true;
        }
        if (containsNewline(it.key) || containsNewline(it.value))
          return true;
      }
      return false;
    default:
      return true;
  }
}

// workflow-core/node_modules/yaml/browser/dist/compose/util-flow-indent-check.js
function flowIndentCheck(indent, fc, onError) {
  if (fc?.type === "flow-collection") {
    const end = fc.end[0];
    if (end.indent === indent && (end.source === "]" || end.source === "}") && containsNewline(fc)) {
      const msg = "Flow end indicator should be more indented than parent";
      onError(end, "BAD_INDENT", msg, true);
    }
  }
}

// workflow-core/node_modules/yaml/browser/dist/compose/util-map-includes.js
function mapIncludes(ctx, items, search) {
  const { uniqueKeys } = ctx.options;
  if (uniqueKeys === false)
    return false;
  const isEqual = typeof uniqueKeys === "function" ? uniqueKeys : (a, b) => a === b || isScalar(a) && isScalar(b) && a.value === b.value;
  return items.some((pair) => isEqual(pair.key, search));
}

// workflow-core/node_modules/yaml/browser/dist/compose/resolve-block-map.js
var startColMsg = "All mapping items must start at the same column";
function resolveBlockMap({ composeNode: composeNode2, composeEmptyNode: composeEmptyNode2 }, ctx, bm, onError, tag) {
  const NodeClass = tag?.nodeClass ?? YAMLMap;
  const map2 = new NodeClass(ctx.schema);
  if (ctx.atRoot)
    ctx.atRoot = false;
  let offset = bm.offset;
  let commentEnd = null;
  for (const collItem of bm.items) {
    const { start, key, sep, value: value2 } = collItem;
    const keyProps = resolveProps(start, {
      indicator: "explicit-key-ind",
      next: key ?? sep?.[0],
      offset,
      onError,
      parentIndent: bm.indent,
      startOnNewline: true
    });
    const implicitKey = !keyProps.found;
    if (implicitKey) {
      if (key) {
        if (key.type === "block-seq")
          onError(offset, "BLOCK_AS_IMPLICIT_KEY", "A block sequence may not be used as an implicit map key");
        else if ("indent" in key && key.indent !== bm.indent)
          onError(offset, "BAD_INDENT", startColMsg);
      }
      if (!keyProps.anchor && !keyProps.tag && !sep) {
        commentEnd = keyProps.end;
        if (keyProps.comment) {
          if (map2.comment)
            map2.comment += "\n" + keyProps.comment;
          else
            map2.comment = keyProps.comment;
        }
        continue;
      }
      if (keyProps.newlineAfterProp || containsNewline(key)) {
        onError(key ?? start[start.length - 1], "MULTILINE_IMPLICIT_KEY", "Implicit keys need to be on a single line");
      }
    } else if (keyProps.found?.indent !== bm.indent) {
      onError(offset, "BAD_INDENT", startColMsg);
    }
    ctx.atKey = true;
    const keyStart = keyProps.end;
    const keyNode = key ? composeNode2(ctx, key, keyProps, onError) : composeEmptyNode2(ctx, keyStart, start, null, keyProps, onError);
    if (ctx.schema.compat)
      flowIndentCheck(bm.indent, key, onError);
    ctx.atKey = false;
    if (mapIncludes(ctx, map2.items, keyNode))
      onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
    const valueProps = resolveProps(sep ?? [], {
      indicator: "map-value-ind",
      next: value2,
      offset: keyNode.range[2],
      onError,
      parentIndent: bm.indent,
      startOnNewline: !key || key.type === "block-scalar"
    });
    offset = valueProps.end;
    if (valueProps.found) {
      if (implicitKey) {
        if (value2?.type === "block-map" && !valueProps.hasNewline)
          onError(offset, "BLOCK_AS_IMPLICIT_KEY", "Nested mappings are not allowed in compact mappings");
        if (ctx.options.strict && keyProps.start < valueProps.found.offset - 1024)
          onError(keyNode.range, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit block mapping key");
      }
      const valueNode = value2 ? composeNode2(ctx, value2, valueProps, onError) : composeEmptyNode2(ctx, offset, sep, null, valueProps, onError);
      if (ctx.schema.compat)
        flowIndentCheck(bm.indent, value2, onError);
      offset = valueNode.range[2];
      const pair = new Pair(keyNode, valueNode);
      if (ctx.options.keepSourceTokens)
        pair.srcToken = collItem;
      map2.items.push(pair);
    } else {
      if (implicitKey)
        onError(keyNode.range, "MISSING_CHAR", "Implicit map keys need to be followed by map values");
      if (valueProps.comment) {
        if (keyNode.comment)
          keyNode.comment += "\n" + valueProps.comment;
        else
          keyNode.comment = valueProps.comment;
      }
      const pair = new Pair(keyNode);
      if (ctx.options.keepSourceTokens)
        pair.srcToken = collItem;
      map2.items.push(pair);
    }
  }
  if (commentEnd && commentEnd < offset)
    onError(commentEnd, "IMPOSSIBLE", "Map comment with trailing content");
  map2.range = [bm.offset, offset, commentEnd ?? offset];
  return map2;
}

// workflow-core/node_modules/yaml/browser/dist/compose/resolve-block-seq.js
function resolveBlockSeq({ composeNode: composeNode2, composeEmptyNode: composeEmptyNode2 }, ctx, bs, onError, tag) {
  const NodeClass = tag?.nodeClass ?? YAMLSeq;
  const seq2 = new NodeClass(ctx.schema);
  if (ctx.atRoot)
    ctx.atRoot = false;
  if (ctx.atKey)
    ctx.atKey = false;
  let offset = bs.offset;
  let commentEnd = null;
  for (const { start, value: value2 } of bs.items) {
    const props = resolveProps(start, {
      indicator: "seq-item-ind",
      next: value2,
      offset,
      onError,
      parentIndent: bs.indent,
      startOnNewline: true
    });
    if (!props.found) {
      if (props.anchor || props.tag || value2) {
        if (value2?.type === "block-seq")
          onError(props.end, "BAD_INDENT", "All sequence items must start at the same column");
        else
          onError(offset, "MISSING_CHAR", "Sequence item without - indicator");
      } else {
        commentEnd = props.end;
        if (props.comment)
          seq2.comment = props.comment;
        continue;
      }
    }
    const node = value2 ? composeNode2(ctx, value2, props, onError) : composeEmptyNode2(ctx, props.end, start, null, props, onError);
    if (ctx.schema.compat)
      flowIndentCheck(bs.indent, value2, onError);
    offset = node.range[2];
    seq2.items.push(node);
  }
  seq2.range = [bs.offset, offset, commentEnd ?? offset];
  return seq2;
}

// workflow-core/node_modules/yaml/browser/dist/compose/resolve-end.js
function resolveEnd(end, offset, reqSpace, onError) {
  let comment = "";
  if (end) {
    let hasSpace = false;
    let sep = "";
    for (const token of end) {
      const { source, type } = token;
      switch (type) {
        case "space":
          hasSpace = true;
          break;
        case "comment": {
          if (reqSpace && !hasSpace)
            onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
          const cb = source.substring(1) || " ";
          if (!comment)
            comment = cb;
          else
            comment += sep + cb;
          sep = "";
          break;
        }
        case "newline":
          if (comment)
            sep += source;
          hasSpace = true;
          break;
        default:
          onError(token, "UNEXPECTED_TOKEN", `Unexpected ${type} at node end`);
      }
      offset += source.length;
    }
  }
  return { comment, offset };
}

// workflow-core/node_modules/yaml/browser/dist/compose/resolve-flow-collection.js
var blockMsg = "Block collections are not allowed within flow collections";
var isBlock = (token) => token && (token.type === "block-map" || token.type === "block-seq");
function resolveFlowCollection({ composeNode: composeNode2, composeEmptyNode: composeEmptyNode2 }, ctx, fc, onError, tag) {
  const isMap2 = fc.start.source === "{";
  const fcName = isMap2 ? "flow map" : "flow sequence";
  const NodeClass = tag?.nodeClass ?? (isMap2 ? YAMLMap : YAMLSeq);
  const coll = new NodeClass(ctx.schema);
  coll.flow = true;
  const atRoot = ctx.atRoot;
  if (atRoot)
    ctx.atRoot = false;
  if (ctx.atKey)
    ctx.atKey = false;
  let offset = fc.offset + fc.start.source.length;
  for (let i = 0; i < fc.items.length; ++i) {
    const collItem = fc.items[i];
    const { start, key, sep, value: value2 } = collItem;
    const props = resolveProps(start, {
      flow: fcName,
      indicator: "explicit-key-ind",
      next: key ?? sep?.[0],
      offset,
      onError,
      parentIndent: fc.indent,
      startOnNewline: false
    });
    if (!props.found) {
      if (!props.anchor && !props.tag && !sep && !value2) {
        if (i === 0 && props.comma)
          onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
        else if (i < fc.items.length - 1)
          onError(props.start, "UNEXPECTED_TOKEN", `Unexpected empty item in ${fcName}`);
        if (props.comment) {
          if (coll.comment)
            coll.comment += "\n" + props.comment;
          else
            coll.comment = props.comment;
        }
        offset = props.end;
        continue;
      }
      if (!isMap2 && ctx.options.strict && containsNewline(key))
        onError(
          key,
          // checked by containsNewline()
          "MULTILINE_IMPLICIT_KEY",
          "Implicit keys of flow sequence pairs need to be on a single line"
        );
    }
    if (i === 0) {
      if (props.comma)
        onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
    } else {
      if (!props.comma)
        onError(props.start, "MISSING_CHAR", `Missing , between ${fcName} items`);
      if (props.comment) {
        let prevItemComment = "";
        loop: for (const st of start) {
          switch (st.type) {
            case "comma":
            case "space":
              break;
            case "comment":
              prevItemComment = st.source.substring(1);
              break loop;
            default:
              break loop;
          }
        }
        if (prevItemComment) {
          let prev = coll.items[coll.items.length - 1];
          if (isPair(prev))
            prev = prev.value ?? prev.key;
          if (prev.comment)
            prev.comment += "\n" + prevItemComment;
          else
            prev.comment = prevItemComment;
          props.comment = props.comment.substring(prevItemComment.length + 1);
        }
      }
    }
    if (!isMap2 && !sep && !props.found) {
      const valueNode = value2 ? composeNode2(ctx, value2, props, onError) : composeEmptyNode2(ctx, props.end, sep, null, props, onError);
      coll.items.push(valueNode);
      offset = valueNode.range[2];
      if (isBlock(value2))
        onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
    } else {
      ctx.atKey = true;
      const keyStart = props.end;
      const keyNode = key ? composeNode2(ctx, key, props, onError) : composeEmptyNode2(ctx, keyStart, start, null, props, onError);
      if (isBlock(key))
        onError(keyNode.range, "BLOCK_IN_FLOW", blockMsg);
      ctx.atKey = false;
      const valueProps = resolveProps(sep ?? [], {
        flow: fcName,
        indicator: "map-value-ind",
        next: value2,
        offset: keyNode.range[2],
        onError,
        parentIndent: fc.indent,
        startOnNewline: false
      });
      if (valueProps.found) {
        if (!isMap2 && !props.found && ctx.options.strict) {
          if (sep)
            for (const st of sep) {
              if (st === valueProps.found)
                break;
              if (st.type === "newline") {
                onError(st, "MULTILINE_IMPLICIT_KEY", "Implicit keys of flow sequence pairs need to be on a single line");
                break;
              }
            }
          if (props.start < valueProps.found.offset - 1024)
            onError(valueProps.found, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit flow sequence key");
        }
      } else if (value2) {
        if ("source" in value2 && value2.source?.[0] === ":")
          onError(value2, "MISSING_CHAR", `Missing space after : in ${fcName}`);
        else
          onError(valueProps.start, "MISSING_CHAR", `Missing , or : between ${fcName} items`);
      }
      const valueNode = value2 ? composeNode2(ctx, value2, valueProps, onError) : valueProps.found ? composeEmptyNode2(ctx, valueProps.end, sep, null, valueProps, onError) : null;
      if (valueNode) {
        if (isBlock(value2))
          onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
      } else if (valueProps.comment) {
        if (keyNode.comment)
          keyNode.comment += "\n" + valueProps.comment;
        else
          keyNode.comment = valueProps.comment;
      }
      const pair = new Pair(keyNode, valueNode);
      if (ctx.options.keepSourceTokens)
        pair.srcToken = collItem;
      if (isMap2) {
        const map2 = coll;
        if (mapIncludes(ctx, map2.items, keyNode))
          onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
        map2.items.push(pair);
      } else {
        const map2 = new YAMLMap(ctx.schema);
        map2.flow = true;
        map2.items.push(pair);
        const endRange = (valueNode ?? keyNode).range;
        map2.range = [keyNode.range[0], endRange[1], endRange[2]];
        coll.items.push(map2);
      }
      offset = valueNode ? valueNode.range[2] : valueProps.end;
    }
  }
  const expectedEnd = isMap2 ? "}" : "]";
  const [ce, ...ee] = fc.end;
  let cePos = offset;
  if (ce?.source === expectedEnd)
    cePos = ce.offset + ce.source.length;
  else {
    const name2 = fcName[0].toUpperCase() + fcName.substring(1);
    const msg = atRoot ? `${name2} must end with a ${expectedEnd}` : `${name2} in block collection must be sufficiently indented and end with a ${expectedEnd}`;
    onError(offset, atRoot ? "MISSING_CHAR" : "BAD_INDENT", msg);
    if (ce && ce.source.length !== 1)
      ee.unshift(ce);
  }
  if (ee.length > 0) {
    const end = resolveEnd(ee, cePos, ctx.options.strict, onError);
    if (end.comment) {
      if (coll.comment)
        coll.comment += "\n" + end.comment;
      else
        coll.comment = end.comment;
    }
    coll.range = [fc.offset, cePos, end.offset];
  } else {
    coll.range = [fc.offset, cePos, cePos];
  }
  return coll;
}

// workflow-core/node_modules/yaml/browser/dist/compose/compose-collection.js
function resolveCollection(CN2, ctx, token, onError, tagName, tag) {
  const coll = token.type === "block-map" ? resolveBlockMap(CN2, ctx, token, onError, tag) : token.type === "block-seq" ? resolveBlockSeq(CN2, ctx, token, onError, tag) : resolveFlowCollection(CN2, ctx, token, onError, tag);
  const Coll = coll.constructor;
  if (tagName === "!" || tagName === Coll.tagName) {
    coll.tag = Coll.tagName;
    return coll;
  }
  if (tagName)
    coll.tag = tagName;
  return coll;
}
function composeCollection(CN2, ctx, token, props, onError) {
  const tagToken = props.tag;
  const tagName = !tagToken ? null : ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg));
  if (token.type === "block-seq") {
    const { anchor, newlineAfterProp: nl } = props;
    const lastProp = anchor && tagToken ? anchor.offset > tagToken.offset ? anchor : tagToken : anchor ?? tagToken;
    if (lastProp && (!nl || nl.offset < lastProp.offset)) {
      const message = "Missing newline after block sequence props";
      onError(lastProp, "MISSING_CHAR", message);
    }
  }
  const expType = token.type === "block-map" ? "map" : token.type === "block-seq" ? "seq" : token.start.source === "{" ? "map" : "seq";
  if (!tagToken || !tagName || tagName === "!" || tagName === YAMLMap.tagName && expType === "map" || tagName === YAMLSeq.tagName && expType === "seq") {
    return resolveCollection(CN2, ctx, token, onError, tagName);
  }
  let tag = ctx.schema.tags.find((t) => t.tag === tagName && t.collection === expType);
  if (!tag) {
    const kt = ctx.schema.knownTags[tagName];
    if (kt?.collection === expType) {
      ctx.schema.tags.push(Object.assign({}, kt, { default: false }));
      tag = kt;
    } else {
      if (kt) {
        onError(tagToken, "BAD_COLLECTION_TYPE", `${kt.tag} used for ${expType} collection, but expects ${kt.collection ?? "scalar"}`, true);
      } else {
        onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, true);
      }
      return resolveCollection(CN2, ctx, token, onError, tagName);
    }
  }
  const coll = resolveCollection(CN2, ctx, token, onError, tagName, tag);
  const res = tag.resolve?.(coll, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg), ctx.options) ?? coll;
  const node = isNode(res) ? res : new Scalar(res);
  node.range = coll.range;
  node.tag = tagName;
  if (tag?.format)
    node.format = tag.format;
  return node;
}

// workflow-core/node_modules/yaml/browser/dist/compose/resolve-block-scalar.js
function resolveBlockScalar(ctx, scalar2, onError) {
  const start = scalar2.offset;
  const header = parseBlockScalarHeader(scalar2, ctx.options.strict, onError);
  if (!header)
    return { value: "", type: null, comment: "", range: [start, start, start] };
  const type = header.mode === ">" ? Scalar.BLOCK_FOLDED : Scalar.BLOCK_LITERAL;
  const lines = scalar2.source ? splitLines(scalar2.source) : [];
  let chompStart = lines.length;
  for (let i = lines.length - 1; i >= 0; --i) {
    const content = lines[i][1];
    if (content === "" || content === "\r")
      chompStart = i;
    else
      break;
  }
  if (chompStart === 0) {
    const value3 = header.chomp === "+" && lines.length > 0 ? "\n".repeat(Math.max(1, lines.length - 1)) : "";
    let end2 = start + header.length;
    if (scalar2.source)
      end2 += scalar2.source.length;
    return { value: value3, type, comment: header.comment, range: [start, end2, end2] };
  }
  let trimIndent = scalar2.indent + header.indent;
  let offset = scalar2.offset + header.length;
  let contentStart = 0;
  for (let i = 0; i < chompStart; ++i) {
    const [indent, content] = lines[i];
    if (content === "" || content === "\r") {
      if (header.indent === 0 && indent.length > trimIndent)
        trimIndent = indent.length;
    } else {
      if (indent.length < trimIndent) {
        const message = "Block scalars with more-indented leading empty lines must use an explicit indentation indicator";
        onError(offset + indent.length, "MISSING_CHAR", message);
      }
      if (header.indent === 0)
        trimIndent = indent.length;
      contentStart = i;
      if (trimIndent === 0 && !ctx.atRoot) {
        const message = "Block scalar values in collections must be indented";
        onError(offset, "BAD_INDENT", message);
      }
      break;
    }
    offset += indent.length + content.length + 1;
  }
  for (let i = lines.length - 1; i >= chompStart; --i) {
    if (lines[i][0].length > trimIndent)
      chompStart = i + 1;
  }
  let value2 = "";
  let sep = "";
  let prevMoreIndented = false;
  for (let i = 0; i < contentStart; ++i)
    value2 += lines[i][0].slice(trimIndent) + "\n";
  for (let i = contentStart; i < chompStart; ++i) {
    let [indent, content] = lines[i];
    offset += indent.length + content.length + 1;
    const crlf = content[content.length - 1] === "\r";
    if (crlf)
      content = content.slice(0, -1);
    if (content && indent.length < trimIndent) {
      const src = header.indent ? "explicit indentation indicator" : "first line";
      const message = `Block scalar lines must not be less indented than their ${src}`;
      onError(offset - content.length - (crlf ? 2 : 1), "BAD_INDENT", message);
      indent = "";
    }
    if (type === Scalar.BLOCK_LITERAL) {
      value2 += sep + indent.slice(trimIndent) + content;
      sep = "\n";
    } else if (indent.length > trimIndent || content[0] === "	") {
      if (sep === " ")
        sep = "\n";
      else if (!prevMoreIndented && sep === "\n")
        sep = "\n\n";
      value2 += sep + indent.slice(trimIndent) + content;
      sep = "\n";
      prevMoreIndented = true;
    } else if (content === "") {
      if (sep === "\n")
        value2 += "\n";
      else
        sep = "\n";
    } else {
      value2 += sep + content;
      sep = " ";
      prevMoreIndented = false;
    }
  }
  switch (header.chomp) {
    case "-":
      break;
    case "+":
      for (let i = chompStart; i < lines.length; ++i)
        value2 += "\n" + lines[i][0].slice(trimIndent);
      if (value2[value2.length - 1] !== "\n")
        value2 += "\n";
      break;
    default:
      value2 += "\n";
  }
  const end = start + header.length + scalar2.source.length;
  return { value: value2, type, comment: header.comment, range: [start, end, end] };
}
function parseBlockScalarHeader({ offset, props }, strict, onError) {
  if (props[0].type !== "block-scalar-header") {
    onError(props[0], "IMPOSSIBLE", "Block scalar header not found");
    return null;
  }
  const { source } = props[0];
  const mode = source[0];
  let indent = 0;
  let chomp = "";
  let error = -1;
  for (let i = 1; i < source.length; ++i) {
    const ch = source[i];
    if (!chomp && (ch === "-" || ch === "+"))
      chomp = ch;
    else {
      const n = Number(ch);
      if (!indent && n)
        indent = n;
      else if (error === -1)
        error = offset + i;
    }
  }
  if (error !== -1)
    onError(error, "UNEXPECTED_TOKEN", `Block scalar header includes extra characters: ${source}`);
  let hasSpace = false;
  let comment = "";
  let length = source.length;
  for (let i = 1; i < props.length; ++i) {
    const token = props[i];
    switch (token.type) {
      case "space":
        hasSpace = true;
      // fallthrough
      case "newline":
        length += token.source.length;
        break;
      case "comment":
        if (strict && !hasSpace) {
          const message = "Comments must be separated from other tokens by white space characters";
          onError(token, "MISSING_CHAR", message);
        }
        length += token.source.length;
        comment = token.source.substring(1);
        break;
      case "error":
        onError(token, "UNEXPECTED_TOKEN", token.message);
        length += token.source.length;
        break;
      /* istanbul ignore next should not happen */
      default: {
        const message = `Unexpected token in block scalar header: ${token.type}`;
        onError(token, "UNEXPECTED_TOKEN", message);
        const ts = token.source;
        if (ts && typeof ts === "string")
          length += ts.length;
      }
    }
  }
  return { mode, indent, chomp, comment, length };
}
function splitLines(source) {
  const split = source.split(/\n( *)/);
  const first = split[0];
  const m = first.match(/^( *)/);
  const line0 = m?.[1] ? [m[1], first.slice(m[1].length)] : ["", first];
  const lines = [line0];
  for (let i = 1; i < split.length; i += 2)
    lines.push([split[i], split[i + 1]]);
  return lines;
}

// workflow-core/node_modules/yaml/browser/dist/compose/resolve-flow-scalar.js
function resolveFlowScalar(scalar2, strict, onError) {
  const { offset, type, source, end } = scalar2;
  let _type;
  let value2;
  const _onError = (rel, code, msg) => onError(offset + rel, code, msg);
  switch (type) {
    case "scalar":
      _type = Scalar.PLAIN;
      value2 = plainValue(source, _onError);
      break;
    case "single-quoted-scalar":
      _type = Scalar.QUOTE_SINGLE;
      value2 = singleQuotedValue(source, _onError);
      break;
    case "double-quoted-scalar":
      _type = Scalar.QUOTE_DOUBLE;
      value2 = doubleQuotedValue(source, _onError);
      break;
    /* istanbul ignore next should not happen */
    default:
      onError(scalar2, "UNEXPECTED_TOKEN", `Expected a flow scalar value, but found: ${type}`);
      return {
        value: "",
        type: null,
        comment: "",
        range: [offset, offset + source.length, offset + source.length]
      };
  }
  const valueEnd = offset + source.length;
  const re = resolveEnd(end, valueEnd, strict, onError);
  return {
    value: value2,
    type: _type,
    comment: re.comment,
    range: [offset, valueEnd, re.offset]
  };
}
function plainValue(source, onError) {
  let badChar = "";
  switch (source[0]) {
    /* istanbul ignore next should not happen */
    case "	":
      badChar = "a tab character";
      break;
    case ",":
      badChar = "flow indicator character ,";
      break;
    case "%":
      badChar = "directive indicator character %";
      break;
    case "|":
    case ">": {
      badChar = `block scalar indicator ${source[0]}`;
      break;
    }
    case "@":
    case "`": {
      badChar = `reserved character ${source[0]}`;
      break;
    }
  }
  if (badChar)
    onError(0, "BAD_SCALAR_START", `Plain value cannot start with ${badChar}`);
  return unfoldLines(source);
}
function singleQuotedValue(source, onError) {
  if (source[source.length - 1] !== "'" || source.length === 1)
    onError(source.length, "MISSING_CHAR", "Missing closing 'quote");
  return unfoldLines(source.slice(1, -1)).replace(/''/g, "'");
}
function unfoldLines(source) {
  const line = /(.*?)\r?\n/sy;
  let match = line.exec(source);
  if (!match)
    return source;
  let trimEnd, trimBoth;
  try {
    trimEnd = new RegExp("(?<![ 	])[ 	]+$");
    trimBoth = new RegExp("^[ 	]+|(?<![ 	])[ 	]+$", "g");
  } catch {
    trimEnd = /[ \t]+$/;
    trimBoth = /^[ \t]+|[ \t]+$/g;
  }
  let res = match[1].replace(trimEnd, "");
  let sep = " ";
  let pos = line.lastIndex;
  while (match = line.exec(source)) {
    const lm = match[1].replace(trimBoth, "");
    if (lm === "") {
      if (sep === "\n")
        res += sep;
      else
        sep = "\n";
    } else {
      res += sep + lm;
      sep = " ";
    }
    pos = line.lastIndex;
  }
  const last = /[ \t]*(.*)/sy;
  last.lastIndex = pos;
  match = last.exec(source);
  return res + sep + (match?.[1] ?? "");
}
function doubleQuotedValue(source, onError) {
  let res = "";
  for (let i = 1; i < source.length - 1; ++i) {
    const ch = source[i];
    if (ch === "\r" && source[i + 1] === "\n")
      continue;
    if (ch === "\n") {
      const { fold, offset } = foldNewline(source, i);
      res += fold;
      i = offset;
    } else if (ch === "\\") {
      let next = source[++i];
      const cc = escapeCodes[next];
      if (cc)
        res += cc;
      else if (next === "\n") {
        next = source[i + 1];
        while (next === " " || next === "	")
          next = source[++i + 1];
      } else if (next === "\r" && source[i + 1] === "\n") {
        next = source[++i + 1];
        while (next === " " || next === "	")
          next = source[++i + 1];
      } else if (next === "x" || next === "u" || next === "U") {
        const length = next === "x" ? 2 : next === "u" ? 4 : 8;
        res += parseCharCode(source, i + 1, length, onError);
        i += length;
      } else {
        const raw = source.substr(i - 1, 2);
        onError(i - 1, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
        res += raw;
      }
    } else if (ch === " " || ch === "	") {
      const wsStart = i;
      let next = source[i + 1];
      while (next === " " || next === "	")
        next = source[++i + 1];
      if (next !== "\n" && !(next === "\r" && source[i + 2] === "\n"))
        res += i > wsStart ? source.slice(wsStart, i + 1) : ch;
    } else {
      res += ch;
    }
  }
  if (source[source.length - 1] !== '"' || source.length === 1)
    onError(source.length, "MISSING_CHAR", 'Missing closing "quote');
  return res;
}
function foldNewline(source, offset) {
  let fold = "";
  let ch = source[offset + 1];
  while (ch === " " || ch === "	" || ch === "\n" || ch === "\r") {
    if (ch === "\r" && source[offset + 2] !== "\n")
      break;
    if (ch === "\n")
      fold += "\n";
    offset += 1;
    ch = source[offset + 1];
  }
  if (!fold)
    fold = " ";
  return { fold, offset };
}
var escapeCodes = {
  "0": "\0",
  // null character
  a: "\x07",
  // bell character
  b: "\b",
  // backspace
  e: "\x1B",
  // escape character
  f: "\f",
  // form feed
  n: "\n",
  // line feed
  r: "\r",
  // carriage return
  t: "	",
  // horizontal tab
  v: "\v",
  // vertical tab
  N: "",
  // Unicode next line
  _: " ",
  // Unicode non-breaking space
  L: "\u2028",
  // Unicode line separator
  P: "\u2029",
  // Unicode paragraph separator
  " ": " ",
  '"': '"',
  "/": "/",
  "\\": "\\",
  "	": "	"
};
function parseCharCode(source, offset, length, onError) {
  const cc = source.substr(offset, length);
  const ok = cc.length === length && /^[0-9a-fA-F]+$/.test(cc);
  const code = ok ? parseInt(cc, 16) : NaN;
  try {
    return String.fromCodePoint(code);
  } catch {
    const raw = source.substr(offset - 2, length + 2);
    onError(offset - 2, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
    return raw;
  }
}

// workflow-core/node_modules/yaml/browser/dist/compose/compose-scalar.js
function composeScalar(ctx, token, tagToken, onError) {
  const { value: value2, type, comment, range } = token.type === "block-scalar" ? resolveBlockScalar(ctx, token, onError) : resolveFlowScalar(token, ctx.options.strict, onError);
  const tagName = tagToken ? ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg)) : null;
  let tag;
  if (ctx.options.stringKeys && ctx.atKey) {
    tag = ctx.schema[SCALAR];
  } else if (tagName)
    tag = findScalarTagByName(ctx.schema, value2, tagName, tagToken, onError);
  else if (token.type === "scalar")
    tag = findScalarTagByTest(ctx, value2, token, onError);
  else
    tag = ctx.schema[SCALAR];
  let scalar2;
  try {
    const res = tag.resolve(value2, (msg) => onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg), ctx.options);
    scalar2 = isScalar(res) ? res : new Scalar(res);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg);
    scalar2 = new Scalar(value2);
  }
  scalar2.range = range;
  scalar2.source = value2;
  if (type)
    scalar2.type = type;
  if (tagName)
    scalar2.tag = tagName;
  if (tag.format)
    scalar2.format = tag.format;
  if (comment)
    scalar2.comment = comment;
  return scalar2;
}
function findScalarTagByName(schema4, value2, tagName, tagToken, onError) {
  if (tagName === "!")
    return schema4[SCALAR];
  const matchWithTest = [];
  for (const tag of schema4.tags) {
    if (!tag.collection && tag.tag === tagName) {
      if (tag.default && tag.test)
        matchWithTest.push(tag);
      else
        return tag;
    }
  }
  for (const tag of matchWithTest)
    if (tag.test?.test(value2))
      return tag;
  const kt = schema4.knownTags[tagName];
  if (kt && !kt.collection) {
    schema4.tags.push(Object.assign({}, kt, { default: false, test: void 0 }));
    return kt;
  }
  onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, tagName !== "tag:yaml.org,2002:str");
  return schema4[SCALAR];
}
function findScalarTagByTest({ atKey, directives, schema: schema4 }, value2, token, onError) {
  const tag = schema4.tags.find((tag2) => (tag2.default === true || atKey && tag2.default === "key") && tag2.test?.test(value2)) || schema4[SCALAR];
  if (schema4.compat) {
    const compat = schema4.compat.find((tag2) => tag2.default && tag2.test?.test(value2)) ?? schema4[SCALAR];
    if (tag.tag !== compat.tag) {
      const ts = directives.tagString(tag.tag);
      const cs = directives.tagString(compat.tag);
      const msg = `Value may be parsed as either ${ts} or ${cs}`;
      onError(token, "TAG_RESOLVE_FAILED", msg, true);
    }
  }
  return tag;
}

// workflow-core/node_modules/yaml/browser/dist/compose/util-empty-scalar-position.js
function emptyScalarPosition(offset, before, pos) {
  if (before) {
    pos ?? (pos = before.length);
    for (let i = pos - 1; i >= 0; --i) {
      let st = before[i];
      switch (st.type) {
        case "space":
        case "comment":
        case "newline":
          offset -= st.source.length;
          continue;
      }
      st = before[++i];
      while (st?.type === "space") {
        offset += st.source.length;
        st = before[++i];
      }
      break;
    }
  }
  return offset;
}

// workflow-core/node_modules/yaml/browser/dist/compose/compose-node.js
var CN = { composeNode, composeEmptyNode };
function composeNode(ctx, token, props, onError) {
  const atKey = ctx.atKey;
  const { spaceBefore, comment, anchor, tag } = props;
  let node;
  let isSrcToken = true;
  switch (token.type) {
    case "alias":
      node = composeAlias(ctx, token, onError);
      if (anchor || tag)
        onError(token, "ALIAS_PROPS", "An alias node must not specify any properties");
      break;
    case "scalar":
    case "single-quoted-scalar":
    case "double-quoted-scalar":
    case "block-scalar":
      node = composeScalar(ctx, token, tag, onError);
      if (anchor)
        node.anchor = anchor.source.substring(1);
      break;
    case "block-map":
    case "block-seq":
    case "flow-collection":
      try {
        node = composeCollection(CN, ctx, token, props, onError);
        if (anchor)
          node.anchor = anchor.source.substring(1);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        onError(token, "RESOURCE_EXHAUSTION", message);
      }
      break;
    default: {
      const message = token.type === "error" ? token.message : `Unsupported token (type: ${token.type})`;
      onError(token, "UNEXPECTED_TOKEN", message);
      isSrcToken = false;
    }
  }
  node ?? (node = composeEmptyNode(ctx, token.offset, void 0, null, props, onError));
  if (anchor && node.anchor === "")
    onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
  if (atKey && ctx.options.stringKeys && (!isScalar(node) || typeof node.value !== "string" || node.tag && node.tag !== "tag:yaml.org,2002:str")) {
    const msg = "With stringKeys, all keys must be strings";
    onError(tag ?? token, "NON_STRING_KEY", msg);
  }
  if (spaceBefore)
    node.spaceBefore = true;
  if (comment) {
    if (token.type === "scalar" && token.source === "")
      node.comment = comment;
    else
      node.commentBefore = comment;
  }
  if (ctx.options.keepSourceTokens && isSrcToken)
    node.srcToken = token;
  return node;
}
function composeEmptyNode(ctx, offset, before, pos, { spaceBefore, comment, anchor, tag, end }, onError) {
  const token = {
    type: "scalar",
    offset: emptyScalarPosition(offset, before, pos),
    indent: -1,
    source: ""
  };
  const node = composeScalar(ctx, token, tag, onError);
  if (anchor) {
    node.anchor = anchor.source.substring(1);
    if (node.anchor === "")
      onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
  }
  if (spaceBefore)
    node.spaceBefore = true;
  if (comment) {
    node.comment = comment;
    node.range[2] = end;
  }
  return node;
}
function composeAlias({ options: options2 }, { offset, source, end }, onError) {
  const alias = new Alias(source.substring(1));
  if (alias.source === "")
    onError(offset, "BAD_ALIAS", "Alias cannot be an empty string");
  if (alias.source.endsWith(":"))
    onError(offset + source.length - 1, "BAD_ALIAS", "Alias ending in : is ambiguous", true);
  const valueEnd = offset + source.length;
  const re = resolveEnd(end, valueEnd, options2.strict, onError);
  alias.range = [offset, valueEnd, re.offset];
  if (re.comment)
    alias.comment = re.comment;
  return alias;
}

// workflow-core/node_modules/yaml/browser/dist/compose/compose-doc.js
function composeDoc(options2, directives, { offset, start, value: value2, end }, onError) {
  const opts = Object.assign({ _directives: directives }, options2);
  const doc = new Document(void 0, opts);
  const ctx = {
    atKey: false,
    atRoot: true,
    directives: doc.directives,
    options: doc.options,
    schema: doc.schema
  };
  const props = resolveProps(start, {
    indicator: "doc-start",
    next: value2 ?? end?.[0],
    offset,
    onError,
    parentIndent: 0,
    startOnNewline: true
  });
  if (props.found) {
    doc.directives.docStart = true;
    if (value2 && (value2.type === "block-map" || value2.type === "block-seq") && !props.hasNewline)
      onError(props.end, "MISSING_CHAR", "Block collection cannot start on same line with directives-end marker");
  }
  doc.contents = value2 ? composeNode(ctx, value2, props, onError) : composeEmptyNode(ctx, props.end, start, null, props, onError);
  const contentEnd = doc.contents.range[2];
  const re = resolveEnd(end, contentEnd, false, onError);
  if (re.comment)
    doc.comment = re.comment;
  doc.range = [offset, contentEnd, re.offset];
  return doc;
}

// workflow-core/node_modules/yaml/browser/dist/compose/composer.js
function getErrorPos(src) {
  if (typeof src === "number")
    return [src, src + 1];
  if (Array.isArray(src))
    return src.length === 2 ? src : [src[0], src[1]];
  const { offset, source } = src;
  return [offset, offset + (typeof source === "string" ? source.length : 1)];
}
function parsePrelude(prelude) {
  let comment = "";
  let atComment = false;
  let afterEmptyLine = false;
  for (let i = 0; i < prelude.length; ++i) {
    const source = prelude[i];
    switch (source[0]) {
      case "#":
        comment += (comment === "" ? "" : afterEmptyLine ? "\n\n" : "\n") + (source.substring(1) || " ");
        atComment = true;
        afterEmptyLine = false;
        break;
      case "%":
        if (prelude[i + 1]?.[0] !== "#")
          i += 1;
        atComment = false;
        break;
      default:
        if (!atComment)
          afterEmptyLine = true;
        atComment = false;
    }
  }
  return { comment, afterEmptyLine };
}
var Composer = class {
  constructor(options2 = {}) {
    this.doc = null;
    this.atDirectives = false;
    this.prelude = [];
    this.errors = [];
    this.warnings = [];
    this.onError = (source, code, message, warning) => {
      const pos = getErrorPos(source);
      if (warning)
        this.warnings.push(new YAMLWarning(pos, code, message));
      else
        this.errors.push(new YAMLParseError(pos, code, message));
    };
    this.directives = new Directives({ version: options2.version || "1.2" });
    this.options = options2;
  }
  decorate(doc, afterDoc) {
    const { comment, afterEmptyLine } = parsePrelude(this.prelude);
    if (comment) {
      const dc = doc.contents;
      if (afterDoc) {
        doc.comment = doc.comment ? `${doc.comment}
${comment}` : comment;
      } else if (afterEmptyLine || doc.directives.docStart || !dc) {
        doc.commentBefore = comment;
      } else if (isCollection(dc) && !dc.flow && dc.items.length > 0) {
        let it = dc.items[0];
        if (isPair(it))
          it = it.key;
        const cb = it.commentBefore;
        it.commentBefore = cb ? `${comment}
${cb}` : comment;
      } else {
        const cb = dc.commentBefore;
        dc.commentBefore = cb ? `${comment}
${cb}` : comment;
      }
    }
    if (afterDoc) {
      for (let i = 0; i < this.errors.length; ++i)
        doc.errors.push(this.errors[i]);
      for (let i = 0; i < this.warnings.length; ++i)
        doc.warnings.push(this.warnings[i]);
    } else {
      doc.errors = this.errors;
      doc.warnings = this.warnings;
    }
    this.prelude = [];
    this.errors = [];
    this.warnings = [];
  }
  /**
   * Current stream status information.
   *
   * Mostly useful at the end of input for an empty stream.
   */
  streamInfo() {
    return {
      comment: parsePrelude(this.prelude).comment,
      directives: this.directives,
      errors: this.errors,
      warnings: this.warnings
    };
  }
  /**
   * Compose tokens into documents.
   *
   * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
   * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
   */
  *compose(tokens, forceDoc = false, endOffset = -1) {
    for (const token of tokens)
      yield* this.next(token);
    yield* this.end(forceDoc, endOffset);
  }
  /** Advance the composer by one CST token. */
  *next(token) {
    switch (token.type) {
      case "directive":
        this.directives.add(token.source, (offset, message, warning) => {
          const pos = getErrorPos(token);
          pos[0] += offset;
          this.onError(pos, "BAD_DIRECTIVE", message, warning);
        });
        this.prelude.push(token.source);
        this.atDirectives = true;
        break;
      case "document": {
        const doc = composeDoc(this.options, this.directives, token, this.onError);
        if (this.atDirectives && !doc.directives.docStart)
          this.onError(token, "MISSING_CHAR", "Missing directives-end/doc-start indicator line");
        this.decorate(doc, false);
        if (this.doc)
          yield this.doc;
        this.doc = doc;
        this.atDirectives = false;
        break;
      }
      case "byte-order-mark":
      case "space":
        break;
      case "comment":
      case "newline":
        this.prelude.push(token.source);
        break;
      case "error": {
        const msg = token.source ? `${token.message}: ${JSON.stringify(token.source)}` : token.message;
        const error = new YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg);
        if (this.atDirectives || !this.doc)
          this.errors.push(error);
        else
          this.doc.errors.push(error);
        break;
      }
      case "doc-end": {
        if (!this.doc) {
          const msg = "Unexpected doc-end without preceding document";
          this.errors.push(new YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg));
          break;
        }
        this.doc.directives.docEnd = true;
        const end = resolveEnd(token.end, token.offset + token.source.length, this.doc.options.strict, this.onError);
        this.decorate(this.doc, true);
        if (end.comment) {
          const dc = this.doc.comment;
          this.doc.comment = dc ? `${dc}
${end.comment}` : end.comment;
        }
        this.doc.range[2] = end.offset;
        break;
      }
      default:
        this.errors.push(new YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", `Unsupported token ${token.type}`));
    }
  }
  /**
   * Call at end of input to yield any remaining document.
   *
   * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
   * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
   */
  *end(forceDoc = false, endOffset = -1) {
    if (this.doc) {
      this.decorate(this.doc, true);
      yield this.doc;
      this.doc = null;
    } else if (forceDoc) {
      const opts = Object.assign({ _directives: this.directives }, this.options);
      const doc = new Document(void 0, opts);
      if (this.atDirectives)
        this.onError(endOffset, "MISSING_CHAR", "Missing directives-end indicator line");
      doc.range = [0, endOffset, endOffset];
      this.decorate(doc, false);
      yield doc;
    }
  }
};

// workflow-core/node_modules/yaml/browser/dist/parse/cst-visit.js
var BREAK2 = /* @__PURE__ */ Symbol("break visit");
var SKIP2 = /* @__PURE__ */ Symbol("skip children");
var REMOVE2 = /* @__PURE__ */ Symbol("remove item");
function visit2(cst, visitor) {
  if ("type" in cst && cst.type === "document")
    cst = { start: cst.start, value: cst.value };
  _visit(Object.freeze([]), cst, visitor);
}
visit2.BREAK = BREAK2;
visit2.SKIP = SKIP2;
visit2.REMOVE = REMOVE2;
visit2.itemAtPath = (cst, path) => {
  let item = cst;
  for (const [field, index] of path) {
    const tok = item?.[field];
    if (tok && "items" in tok) {
      item = tok.items[index];
    } else
      return void 0;
  }
  return item;
};
visit2.parentCollection = (cst, path) => {
  const parent = visit2.itemAtPath(cst, path.slice(0, -1));
  const field = path[path.length - 1][0];
  const coll = parent?.[field];
  if (coll && "items" in coll)
    return coll;
  throw new Error("Parent collection not found");
};
function _visit(path, item, visitor) {
  let ctrl = visitor(item, path);
  if (typeof ctrl === "symbol")
    return ctrl;
  for (const field of ["key", "value"]) {
    const token = item[field];
    if (token && "items" in token) {
      for (let i = 0; i < token.items.length; ++i) {
        const ci = _visit(Object.freeze(path.concat([[field, i]])), token.items[i], visitor);
        if (typeof ci === "number")
          i = ci - 1;
        else if (ci === BREAK2)
          return BREAK2;
        else if (ci === REMOVE2) {
          token.items.splice(i, 1);
          i -= 1;
        }
      }
      if (typeof ctrl === "function" && field === "key")
        ctrl = ctrl(item, path);
    }
  }
  return typeof ctrl === "function" ? ctrl(item, path) : ctrl;
}

// workflow-core/node_modules/yaml/browser/dist/parse/cst.js
var BOM = "\uFEFF";
var DOCUMENT = "";
var FLOW_END = "";
var SCALAR2 = "";
function tokenType(source) {
  switch (source) {
    case BOM:
      return "byte-order-mark";
    case DOCUMENT:
      return "doc-mode";
    case FLOW_END:
      return "flow-error-end";
    case SCALAR2:
      return "scalar";
    case "---":
      return "doc-start";
    case "...":
      return "doc-end";
    case "":
    case "\n":
    case "\r\n":
      return "newline";
    case "-":
      return "seq-item-ind";
    case "?":
      return "explicit-key-ind";
    case ":":
      return "map-value-ind";
    case "{":
      return "flow-map-start";
    case "}":
      return "flow-map-end";
    case "[":
      return "flow-seq-start";
    case "]":
      return "flow-seq-end";
    case ",":
      return "comma";
  }
  switch (source[0]) {
    case " ":
    case "	":
      return "space";
    case "#":
      return "comment";
    case "%":
      return "directive-line";
    case "*":
      return "alias";
    case "&":
      return "anchor";
    case "!":
      return "tag";
    case "'":
      return "single-quoted-scalar";
    case '"':
      return "double-quoted-scalar";
    case "|":
    case ">":
      return "block-scalar-header";
  }
  return null;
}

// workflow-core/node_modules/yaml/browser/dist/parse/lexer.js
function isEmpty(ch) {
  switch (ch) {
    case void 0:
    case " ":
    case "\n":
    case "\r":
    case "	":
      return true;
    default:
      return false;
  }
}
var hexDigits = new Set("0123456789ABCDEFabcdef");
var tagChars = new Set("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-#;/?:@&=+$_.!~*'()");
var flowIndicatorChars = new Set(",[]{}");
var invalidAnchorChars = new Set(" ,[]{}\n\r	");
var isNotAnchorChar = (ch) => !ch || invalidAnchorChars.has(ch);
var Lexer = class {
  constructor() {
    this.atEnd = false;
    this.blockScalarIndent = -1;
    this.blockScalarKeep = false;
    this.buffer = "";
    this.flowKey = false;
    this.flowLevel = 0;
    this.indentNext = 0;
    this.indentValue = 0;
    this.lineEndPos = null;
    this.next = null;
    this.pos = 0;
  }
  /**
   * Generate YAML tokens from the `source` string. If `incomplete`,
   * a part of the last line may be left as a buffer for the next call.
   *
   * @returns A generator of lexical tokens
   */
  *lex(source, incomplete = false) {
    if (source) {
      if (typeof source !== "string")
        throw TypeError("source is not a string");
      this.buffer = this.buffer ? this.buffer + source : source;
      this.lineEndPos = null;
    }
    this.atEnd = !incomplete;
    let next = this.next ?? "stream";
    while (next && (incomplete || this.hasChars(1)))
      next = yield* this.parseNext(next);
  }
  atLineEnd() {
    let i = this.pos;
    let ch = this.buffer[i];
    while (ch === " " || ch === "	")
      ch = this.buffer[++i];
    if (!ch || ch === "#" || ch === "\n")
      return true;
    if (ch === "\r")
      return this.buffer[i + 1] === "\n";
    return false;
  }
  charAt(n) {
    return this.buffer[this.pos + n];
  }
  continueScalar(offset) {
    let ch = this.buffer[offset];
    if (this.indentNext > 0) {
      let indent = 0;
      while (ch === " ")
        ch = this.buffer[++indent + offset];
      if (ch === "\r") {
        const next = this.buffer[indent + offset + 1];
        if (next === "\n" || !next && !this.atEnd)
          return offset + indent + 1;
      }
      return ch === "\n" || indent >= this.indentNext || !ch && !this.atEnd ? offset + indent : -1;
    }
    if (ch === "-" || ch === ".") {
      const dt = this.buffer.substr(offset, 3);
      if ((dt === "---" || dt === "...") && isEmpty(this.buffer[offset + 3]))
        return -1;
    }
    return offset;
  }
  getLine() {
    let end = this.lineEndPos;
    if (typeof end !== "number" || end !== -1 && end < this.pos) {
      end = this.buffer.indexOf("\n", this.pos);
      this.lineEndPos = end;
    }
    if (end === -1)
      return this.atEnd ? this.buffer.substring(this.pos) : null;
    if (this.buffer[end - 1] === "\r")
      end -= 1;
    return this.buffer.substring(this.pos, end);
  }
  hasChars(n) {
    return this.pos + n <= this.buffer.length;
  }
  setNext(state) {
    this.buffer = this.buffer.substring(this.pos);
    this.pos = 0;
    this.lineEndPos = null;
    this.next = state;
    return null;
  }
  peek(n) {
    return this.buffer.substr(this.pos, n);
  }
  *parseNext(next) {
    switch (next) {
      case "stream":
        return yield* this.parseStream();
      case "line-start":
        return yield* this.parseLineStart();
      case "block-start":
        return yield* this.parseBlockStart();
      case "doc":
        return yield* this.parseDocument();
      case "flow":
        return yield* this.parseFlowCollection();
      case "quoted-scalar":
        return yield* this.parseQuotedScalar();
      case "block-scalar":
        return yield* this.parseBlockScalar();
      case "plain-scalar":
        return yield* this.parsePlainScalar();
    }
  }
  *parseStream() {
    let line = this.getLine();
    if (line === null)
      return this.setNext("stream");
    if (line[0] === BOM) {
      yield* this.pushCount(1);
      line = line.substring(1);
    }
    if (line[0] === "%") {
      let dirEnd = line.length;
      let cs = line.indexOf("#");
      while (cs !== -1) {
        const ch = line[cs - 1];
        if (ch === " " || ch === "	") {
          dirEnd = cs - 1;
          break;
        } else {
          cs = line.indexOf("#", cs + 1);
        }
      }
      while (true) {
        const ch = line[dirEnd - 1];
        if (ch === " " || ch === "	")
          dirEnd -= 1;
        else
          break;
      }
      const n = (yield* this.pushCount(dirEnd)) + (yield* this.pushSpaces(true));
      yield* this.pushCount(line.length - n);
      this.pushNewline();
      return "stream";
    }
    if (this.atLineEnd()) {
      const sp = yield* this.pushSpaces(true);
      yield* this.pushCount(line.length - sp);
      yield* this.pushNewline();
      return "stream";
    }
    yield DOCUMENT;
    return yield* this.parseLineStart();
  }
  *parseLineStart() {
    const ch = this.charAt(0);
    if (!ch && !this.atEnd)
      return this.setNext("line-start");
    if (ch === "-" || ch === ".") {
      if (!this.atEnd && !this.hasChars(4))
        return this.setNext("line-start");
      const s = this.peek(3);
      if ((s === "---" || s === "...") && isEmpty(this.charAt(3))) {
        yield* this.pushCount(3);
        this.indentValue = 0;
        this.indentNext = 0;
        return s === "---" ? "doc" : "stream";
      }
    }
    this.indentValue = yield* this.pushSpaces(false);
    if (this.indentNext > this.indentValue && !isEmpty(this.charAt(1)))
      this.indentNext = this.indentValue;
    return yield* this.parseBlockStart();
  }
  *parseBlockStart() {
    const [ch0, ch1] = this.peek(2);
    if (!ch1 && !this.atEnd)
      return this.setNext("block-start");
    if ((ch0 === "-" || ch0 === "?" || ch0 === ":") && isEmpty(ch1)) {
      const n = (yield* this.pushCount(1)) + (yield* this.pushSpaces(true));
      this.indentNext = this.indentValue + 1;
      this.indentValue += n;
      return "block-start";
    }
    return "doc";
  }
  *parseDocument() {
    yield* this.pushSpaces(true);
    const line = this.getLine();
    if (line === null)
      return this.setNext("doc");
    let n = yield* this.pushIndicators();
    switch (line[n]) {
      case "#":
        yield* this.pushCount(line.length - n);
      // fallthrough
      case void 0:
        yield* this.pushNewline();
        return yield* this.parseLineStart();
      case "{":
      case "[":
        yield* this.pushCount(1);
        this.flowKey = false;
        this.flowLevel = 1;
        return "flow";
      case "}":
      case "]":
        yield* this.pushCount(1);
        return "doc";
      case "*":
        yield* this.pushUntil(isNotAnchorChar);
        return "doc";
      case '"':
      case "'":
        return yield* this.parseQuotedScalar();
      case "|":
      case ">":
        n += yield* this.parseBlockScalarHeader();
        n += yield* this.pushSpaces(true);
        yield* this.pushCount(line.length - n);
        yield* this.pushNewline();
        return yield* this.parseBlockScalar();
      default:
        return yield* this.parsePlainScalar();
    }
  }
  *parseFlowCollection() {
    let nl, sp;
    let indent = -1;
    do {
      nl = yield* this.pushNewline();
      if (nl > 0) {
        sp = yield* this.pushSpaces(false);
        this.indentValue = indent = sp;
      } else {
        sp = 0;
      }
      sp += yield* this.pushSpaces(true);
    } while (nl + sp > 0);
    const line = this.getLine();
    if (line === null)
      return this.setNext("flow");
    if (indent !== -1 && indent < this.indentNext && line[0] !== "#" || indent === 0 && (line.startsWith("---") || line.startsWith("...")) && isEmpty(line[3])) {
      const atFlowEndMarker = indent === this.indentNext - 1 && this.flowLevel === 1 && (line[0] === "]" || line[0] === "}");
      if (!atFlowEndMarker) {
        this.flowLevel = 0;
        yield FLOW_END;
        return yield* this.parseLineStart();
      }
    }
    let n = 0;
    while (line[n] === ",") {
      n += yield* this.pushCount(1);
      n += yield* this.pushSpaces(true);
      this.flowKey = false;
    }
    n += yield* this.pushIndicators();
    switch (line[n]) {
      case void 0:
        return "flow";
      case "#":
        yield* this.pushCount(line.length - n);
        return "flow";
      case "{":
      case "[":
        yield* this.pushCount(1);
        this.flowKey = false;
        this.flowLevel += 1;
        return "flow";
      case "}":
      case "]":
        yield* this.pushCount(1);
        this.flowKey = true;
        this.flowLevel -= 1;
        return this.flowLevel ? "flow" : "doc";
      case "*":
        yield* this.pushUntil(isNotAnchorChar);
        return "flow";
      case '"':
      case "'":
        this.flowKey = true;
        return yield* this.parseQuotedScalar();
      case ":": {
        const next = this.charAt(1);
        if (this.flowKey || isEmpty(next) || next === ",") {
          this.flowKey = false;
          yield* this.pushCount(1);
          yield* this.pushSpaces(true);
          return "flow";
        }
      }
      // fallthrough
      default:
        this.flowKey = false;
        return yield* this.parsePlainScalar();
    }
  }
  *parseQuotedScalar() {
    const quote = this.charAt(0);
    let end = this.buffer.indexOf(quote, this.pos + 1);
    if (quote === "'") {
      while (end !== -1 && this.buffer[end + 1] === "'")
        end = this.buffer.indexOf("'", end + 2);
    } else {
      while (end !== -1) {
        let n = 0;
        while (this.buffer[end - 1 - n] === "\\")
          n += 1;
        if (n % 2 === 0)
          break;
        end = this.buffer.indexOf('"', end + 1);
      }
    }
    const qb = this.buffer.substring(0, end);
    let nl = qb.indexOf("\n", this.pos);
    if (nl !== -1) {
      while (nl !== -1) {
        const cs = this.continueScalar(nl + 1);
        if (cs === -1)
          break;
        nl = qb.indexOf("\n", cs);
      }
      if (nl !== -1) {
        end = nl - (qb[nl - 1] === "\r" ? 2 : 1);
      }
    }
    if (end === -1) {
      if (!this.atEnd)
        return this.setNext("quoted-scalar");
      end = this.buffer.length;
    }
    yield* this.pushToIndex(end + 1, false);
    return this.flowLevel ? "flow" : "doc";
  }
  *parseBlockScalarHeader() {
    this.blockScalarIndent = -1;
    this.blockScalarKeep = false;
    let i = this.pos;
    while (true) {
      const ch = this.buffer[++i];
      if (ch === "+")
        this.blockScalarKeep = true;
      else if (ch > "0" && ch <= "9")
        this.blockScalarIndent = Number(ch) - 1;
      else if (ch !== "-")
        break;
    }
    return yield* this.pushUntil((ch) => isEmpty(ch) || ch === "#");
  }
  *parseBlockScalar() {
    let nl = this.pos - 1;
    let indent = 0;
    let ch;
    loop: for (let i2 = this.pos; ch = this.buffer[i2]; ++i2) {
      switch (ch) {
        case " ":
          indent += 1;
          break;
        case "\n":
          nl = i2;
          indent = 0;
          break;
        case "\r": {
          const next = this.buffer[i2 + 1];
          if (!next && !this.atEnd)
            return this.setNext("block-scalar");
          if (next === "\n")
            break;
        }
        // fallthrough
        default:
          break loop;
      }
    }
    if (!ch && !this.atEnd)
      return this.setNext("block-scalar");
    if (indent >= this.indentNext) {
      if (this.blockScalarIndent === -1)
        this.indentNext = indent;
      else {
        this.indentNext = this.blockScalarIndent + (this.indentNext === 0 ? 1 : this.indentNext);
      }
      do {
        const cs = this.continueScalar(nl + 1);
        if (cs === -1)
          break;
        nl = this.buffer.indexOf("\n", cs);
      } while (nl !== -1);
      if (nl === -1) {
        if (!this.atEnd)
          return this.setNext("block-scalar");
        nl = this.buffer.length;
      }
    }
    let i = nl + 1;
    ch = this.buffer[i];
    while (ch === " ")
      ch = this.buffer[++i];
    if (ch === "	") {
      while (ch === "	" || ch === " " || ch === "\r" || ch === "\n")
        ch = this.buffer[++i];
      nl = i - 1;
    } else if (!this.blockScalarKeep) {
      do {
        let i2 = nl - 1;
        let ch2 = this.buffer[i2];
        if (ch2 === "\r")
          ch2 = this.buffer[--i2];
        const lastChar = i2;
        while (ch2 === " ")
          ch2 = this.buffer[--i2];
        if (ch2 === "\n" && i2 >= this.pos && i2 + 1 + indent > lastChar)
          nl = i2;
        else
          break;
      } while (true);
    }
    yield SCALAR2;
    yield* this.pushToIndex(nl + 1, true);
    return yield* this.parseLineStart();
  }
  *parsePlainScalar() {
    const inFlow = this.flowLevel > 0;
    let end = this.pos - 1;
    let i = this.pos - 1;
    let ch;
    while (ch = this.buffer[++i]) {
      if (ch === ":") {
        const next = this.buffer[i + 1];
        if (isEmpty(next) || inFlow && flowIndicatorChars.has(next))
          break;
        end = i;
      } else if (isEmpty(ch)) {
        let next = this.buffer[i + 1];
        if (ch === "\r") {
          if (next === "\n") {
            i += 1;
            ch = "\n";
            next = this.buffer[i + 1];
          } else
            end = i;
        }
        if (next === "#" || inFlow && flowIndicatorChars.has(next))
          break;
        if (ch === "\n") {
          const cs = this.continueScalar(i + 1);
          if (cs === -1)
            break;
          i = Math.max(i, cs - 2);
        }
      } else {
        if (inFlow && flowIndicatorChars.has(ch))
          break;
        end = i;
      }
    }
    if (!ch && !this.atEnd)
      return this.setNext("plain-scalar");
    yield SCALAR2;
    yield* this.pushToIndex(end + 1, true);
    return inFlow ? "flow" : "doc";
  }
  *pushCount(n) {
    if (n > 0) {
      yield this.buffer.substr(this.pos, n);
      this.pos += n;
      return n;
    }
    return 0;
  }
  *pushToIndex(i, allowEmpty) {
    const s = this.buffer.slice(this.pos, i);
    if (s) {
      yield s;
      this.pos += s.length;
      return s.length;
    } else if (allowEmpty)
      yield "";
    return 0;
  }
  *pushIndicators() {
    let n = 0;
    loop: while (true) {
      switch (this.charAt(0)) {
        case "!":
          n += yield* this.pushTag();
          n += yield* this.pushSpaces(true);
          continue loop;
        case "&":
          n += yield* this.pushUntil(isNotAnchorChar);
          n += yield* this.pushSpaces(true);
          continue loop;
        case "-":
        // this is an error
        case "?":
        // this is an error outside flow collections
        case ":": {
          const inFlow = this.flowLevel > 0;
          const ch1 = this.charAt(1);
          if (isEmpty(ch1) || inFlow && flowIndicatorChars.has(ch1)) {
            if (!inFlow)
              this.indentNext = this.indentValue + 1;
            else if (this.flowKey)
              this.flowKey = false;
            n += yield* this.pushCount(1);
            n += yield* this.pushSpaces(true);
            continue loop;
          }
        }
      }
      break loop;
    }
    return n;
  }
  *pushTag() {
    if (this.charAt(1) === "<") {
      let i = this.pos + 2;
      let ch = this.buffer[i];
      while (!isEmpty(ch) && ch !== ">")
        ch = this.buffer[++i];
      return yield* this.pushToIndex(ch === ">" ? i + 1 : i, false);
    } else {
      let i = this.pos + 1;
      let ch = this.buffer[i];
      while (ch) {
        if (tagChars.has(ch))
          ch = this.buffer[++i];
        else if (ch === "%" && hexDigits.has(this.buffer[i + 1]) && hexDigits.has(this.buffer[i + 2])) {
          ch = this.buffer[i += 3];
        } else
          break;
      }
      return yield* this.pushToIndex(i, false);
    }
  }
  *pushNewline() {
    const ch = this.buffer[this.pos];
    if (ch === "\n")
      return yield* this.pushCount(1);
    else if (ch === "\r" && this.charAt(1) === "\n")
      return yield* this.pushCount(2);
    else
      return 0;
  }
  *pushSpaces(allowTabs) {
    let i = this.pos - 1;
    let ch;
    do {
      ch = this.buffer[++i];
    } while (ch === " " || allowTabs && ch === "	");
    const n = i - this.pos;
    if (n > 0) {
      yield this.buffer.substr(this.pos, n);
      this.pos = i;
    }
    return n;
  }
  *pushUntil(test) {
    let i = this.pos;
    let ch = this.buffer[i];
    while (!test(ch))
      ch = this.buffer[++i];
    return yield* this.pushToIndex(i, false);
  }
};

// workflow-core/node_modules/yaml/browser/dist/parse/line-counter.js
var LineCounter = class {
  constructor() {
    this.lineStarts = [];
    this.addNewLine = (offset) => this.lineStarts.push(offset);
    this.linePos = (offset) => {
      let low = 0;
      let high = this.lineStarts.length;
      while (low < high) {
        const mid = low + high >> 1;
        if (this.lineStarts[mid] < offset)
          low = mid + 1;
        else
          high = mid;
      }
      if (this.lineStarts[low] === offset)
        return { line: low + 1, col: 1 };
      if (low === 0)
        return { line: 0, col: offset };
      const start = this.lineStarts[low - 1];
      return { line: low, col: offset - start + 1 };
    };
  }
};

// workflow-core/node_modules/yaml/browser/dist/parse/parser.js
function includesToken(list, type) {
  for (let i = 0; i < list.length; ++i)
    if (list[i].type === type)
      return true;
  return false;
}
function findNonEmptyIndex(list) {
  for (let i = 0; i < list.length; ++i) {
    switch (list[i].type) {
      case "space":
      case "comment":
      case "newline":
        break;
      default:
        return i;
    }
  }
  return -1;
}
function isFlowToken(token) {
  switch (token?.type) {
    case "alias":
    case "scalar":
    case "single-quoted-scalar":
    case "double-quoted-scalar":
    case "flow-collection":
      return true;
    default:
      return false;
  }
}
function getPrevProps(parent) {
  switch (parent.type) {
    case "document":
      return parent.start;
    case "block-map": {
      const it = parent.items[parent.items.length - 1];
      return it.sep ?? it.start;
    }
    case "block-seq":
      return parent.items[parent.items.length - 1].start;
    /* istanbul ignore next should not happen */
    default:
      return [];
  }
}
function getFirstKeyStartProps(prev) {
  if (prev.length === 0)
    return [];
  let i = prev.length;
  loop: while (--i >= 0) {
    switch (prev[i].type) {
      case "doc-start":
      case "explicit-key-ind":
      case "map-value-ind":
      case "seq-item-ind":
      case "newline":
        break loop;
    }
  }
  while (prev[++i]?.type === "space") {
  }
  return prev.splice(i, prev.length);
}
function arrayPushArray(target, source) {
  if (source.length < 1e5)
    Array.prototype.push.apply(target, source);
  else
    for (let i = 0; i < source.length; ++i)
      target.push(source[i]);
}
function fixFlowSeqItems(fc) {
  if (fc.start.type === "flow-seq-start") {
    for (const it of fc.items) {
      if (it.sep && !it.value && !includesToken(it.start, "explicit-key-ind") && !includesToken(it.sep, "map-value-ind")) {
        if (it.key)
          it.value = it.key;
        delete it.key;
        if (isFlowToken(it.value)) {
          if (it.value.end)
            arrayPushArray(it.value.end, it.sep);
          else
            it.value.end = it.sep;
        } else
          arrayPushArray(it.start, it.sep);
        delete it.sep;
      }
    }
  }
}
var Parser = class {
  /**
   * @param onNewLine - If defined, called separately with the start position of
   *   each new line (in `parse()`, including the start of input).
   */
  constructor(onNewLine) {
    this.atNewLine = true;
    this.atScalar = false;
    this.indent = 0;
    this.offset = 0;
    this.onKeyLine = false;
    this.stack = [];
    this.source = "";
    this.type = "";
    this.lexer = new Lexer();
    this.onNewLine = onNewLine;
  }
  /**
   * Parse `source` as a YAML stream.
   * If `incomplete`, a part of the last line may be left as a buffer for the next call.
   *
   * Errors are not thrown, but yielded as `{ type: 'error', message }` tokens.
   *
   * @returns A generator of tokens representing each directive, document, and other structure.
   */
  *parse(source, incomplete = false) {
    if (this.onNewLine && this.offset === 0)
      this.onNewLine(0);
    for (const lexeme of this.lexer.lex(source, incomplete))
      yield* this.next(lexeme);
    if (!incomplete)
      yield* this.end();
  }
  /**
   * Advance the parser by the `source` of one lexical token.
   */
  *next(source) {
    this.source = source;
    if (this.atScalar) {
      this.atScalar = false;
      yield* this.step();
      this.offset += source.length;
      return;
    }
    const type = tokenType(source);
    if (!type) {
      const message = `Not a YAML token: ${source}`;
      yield* this.pop({ type: "error", offset: this.offset, message, source });
      this.offset += source.length;
    } else if (type === "scalar") {
      this.atNewLine = false;
      this.atScalar = true;
      this.type = "scalar";
    } else {
      this.type = type;
      yield* this.step();
      switch (type) {
        case "newline":
          this.atNewLine = true;
          this.indent = 0;
          if (this.onNewLine)
            this.onNewLine(this.offset + source.length);
          break;
        case "space":
          if (this.atNewLine && source[0] === " ")
            this.indent += source.length;
          break;
        case "explicit-key-ind":
        case "map-value-ind":
        case "seq-item-ind":
          if (this.atNewLine)
            this.indent += source.length;
          break;
        case "doc-mode":
        case "flow-error-end":
          return;
        default:
          this.atNewLine = false;
      }
      this.offset += source.length;
    }
  }
  /** Call at end of input to push out any remaining constructions */
  *end() {
    while (this.stack.length > 0)
      yield* this.pop();
  }
  get sourceToken() {
    const st = {
      type: this.type,
      offset: this.offset,
      indent: this.indent,
      source: this.source
    };
    return st;
  }
  *step() {
    const top = this.peek(1);
    if (this.type === "doc-end" && top?.type !== "doc-end") {
      while (this.stack.length > 0)
        yield* this.pop();
      this.stack.push({
        type: "doc-end",
        offset: this.offset,
        source: this.source
      });
      return;
    }
    if (!top)
      return yield* this.stream();
    switch (top.type) {
      case "document":
        return yield* this.document(top);
      case "alias":
      case "scalar":
      case "single-quoted-scalar":
      case "double-quoted-scalar":
        return yield* this.scalar(top);
      case "block-scalar":
        return yield* this.blockScalar(top);
      case "block-map":
        return yield* this.blockMap(top);
      case "block-seq":
        return yield* this.blockSequence(top);
      case "flow-collection":
        return yield* this.flowCollection(top);
      case "doc-end":
        return yield* this.documentEnd(top);
    }
    yield* this.pop();
  }
  peek(n) {
    return this.stack[this.stack.length - n];
  }
  *pop(error) {
    const token = error ?? this.stack.pop();
    if (!token) {
      const message = "Tried to pop an empty stack";
      yield { type: "error", offset: this.offset, source: "", message };
    } else if (this.stack.length === 0) {
      yield token;
    } else {
      const top = this.peek(1);
      if (token.type === "block-scalar") {
        token.indent = "indent" in top ? top.indent : 0;
      } else if (token.type === "flow-collection" && top.type === "document") {
        token.indent = 0;
      }
      if (token.type === "flow-collection")
        fixFlowSeqItems(token);
      switch (top.type) {
        case "document":
          top.value = token;
          break;
        case "block-scalar":
          top.props.push(token);
          break;
        case "block-map": {
          const it = top.items[top.items.length - 1];
          if (it.value) {
            top.items.push({ start: [], key: token, sep: [] });
            this.onKeyLine = true;
            return;
          } else if (it.sep) {
            it.value = token;
          } else {
            Object.assign(it, { key: token, sep: [] });
            this.onKeyLine = !it.explicitKey;
            return;
          }
          break;
        }
        case "block-seq": {
          const it = top.items[top.items.length - 1];
          if (it.value)
            top.items.push({ start: [], value: token });
          else
            it.value = token;
          break;
        }
        case "flow-collection": {
          const it = top.items[top.items.length - 1];
          if (!it || it.value)
            top.items.push({ start: [], key: token, sep: [] });
          else if (it.sep)
            it.value = token;
          else
            Object.assign(it, { key: token, sep: [] });
          return;
        }
        /* istanbul ignore next should not happen */
        default:
          yield* this.pop();
          yield* this.pop(token);
      }
      if ((top.type === "document" || top.type === "block-map" || top.type === "block-seq") && (token.type === "block-map" || token.type === "block-seq")) {
        const last = token.items[token.items.length - 1];
        if (last && !last.sep && !last.value && last.start.length > 0 && findNonEmptyIndex(last.start) === -1 && (token.indent === 0 || last.start.every((st) => st.type !== "comment" || st.indent < token.indent))) {
          if (top.type === "document")
            top.end = last.start;
          else
            top.items.push({ start: last.start });
          token.items.splice(-1, 1);
        }
      }
    }
  }
  *stream() {
    switch (this.type) {
      case "directive-line":
        yield { type: "directive", offset: this.offset, source: this.source };
        return;
      case "byte-order-mark":
      case "space":
      case "comment":
      case "newline":
        yield this.sourceToken;
        return;
      case "doc-mode":
      case "doc-start": {
        const doc = {
          type: "document",
          offset: this.offset,
          start: []
        };
        if (this.type === "doc-start")
          doc.start.push(this.sourceToken);
        this.stack.push(doc);
        return;
      }
    }
    yield {
      type: "error",
      offset: this.offset,
      message: `Unexpected ${this.type} token in YAML stream`,
      source: this.source
    };
  }
  *document(doc) {
    if (doc.value)
      return yield* this.lineEnd(doc);
    switch (this.type) {
      case "doc-start": {
        if (findNonEmptyIndex(doc.start) !== -1) {
          yield* this.pop();
          yield* this.step();
        } else
          doc.start.push(this.sourceToken);
        return;
      }
      case "anchor":
      case "tag":
      case "space":
      case "comment":
      case "newline":
        doc.start.push(this.sourceToken);
        return;
    }
    const bv = this.startBlockValue(doc);
    if (bv)
      this.stack.push(bv);
    else {
      yield {
        type: "error",
        offset: this.offset,
        message: `Unexpected ${this.type} token in YAML document`,
        source: this.source
      };
    }
  }
  *scalar(scalar2) {
    if (this.type === "map-value-ind") {
      const prev = getPrevProps(this.peek(2));
      const start = getFirstKeyStartProps(prev);
      let sep;
      if (scalar2.end) {
        sep = scalar2.end;
        sep.push(this.sourceToken);
        delete scalar2.end;
      } else
        sep = [this.sourceToken];
      const map2 = {
        type: "block-map",
        offset: scalar2.offset,
        indent: scalar2.indent,
        items: [{ start, key: scalar2, sep }]
      };
      this.onKeyLine = true;
      this.stack[this.stack.length - 1] = map2;
    } else
      yield* this.lineEnd(scalar2);
  }
  *blockScalar(scalar2) {
    switch (this.type) {
      case "space":
      case "comment":
      case "newline":
        scalar2.props.push(this.sourceToken);
        return;
      case "scalar":
        scalar2.source = this.source;
        this.atNewLine = true;
        this.indent = 0;
        if (this.onNewLine) {
          let nl = this.source.indexOf("\n") + 1;
          while (nl !== 0) {
            this.onNewLine(this.offset + nl);
            nl = this.source.indexOf("\n", nl) + 1;
          }
        }
        yield* this.pop();
        break;
      /* istanbul ignore next should not happen */
      default:
        yield* this.pop();
        yield* this.step();
    }
  }
  *blockMap(map2) {
    const it = map2.items[map2.items.length - 1];
    switch (this.type) {
      case "newline":
        this.onKeyLine = false;
        if (it.value) {
          const end = "end" in it.value ? it.value.end : void 0;
          const last = Array.isArray(end) ? end[end.length - 1] : void 0;
          if (last?.type === "comment")
            end?.push(this.sourceToken);
          else
            map2.items.push({ start: [this.sourceToken] });
        } else if (it.sep) {
          it.sep.push(this.sourceToken);
        } else {
          it.start.push(this.sourceToken);
        }
        return;
      case "space":
      case "comment":
        if (it.value) {
          map2.items.push({ start: [this.sourceToken] });
        } else if (it.sep) {
          it.sep.push(this.sourceToken);
        } else {
          if (this.atIndentedComment(it.start, map2.indent)) {
            const prev = map2.items[map2.items.length - 2];
            const end = prev?.value?.end;
            if (Array.isArray(end)) {
              arrayPushArray(end, it.start);
              end.push(this.sourceToken);
              map2.items.pop();
              return;
            }
          }
          it.start.push(this.sourceToken);
        }
        return;
    }
    if (this.indent >= map2.indent) {
      const atMapIndent = !this.onKeyLine && this.indent === map2.indent;
      const atNextItem = atMapIndent && (it.sep || it.explicitKey) && this.type !== "seq-item-ind";
      let start = [];
      if (atNextItem && it.sep && !it.value) {
        const nl = [];
        for (let i = 0; i < it.sep.length; ++i) {
          const st = it.sep[i];
          switch (st.type) {
            case "newline":
              nl.push(i);
              break;
            case "space":
              break;
            case "comment":
              if (st.indent > map2.indent)
                nl.length = 0;
              break;
            default:
              nl.length = 0;
          }
        }
        if (nl.length >= 2)
          start = it.sep.splice(nl[1]);
      }
      switch (this.type) {
        case "anchor":
        case "tag":
          if (atNextItem || it.value) {
            start.push(this.sourceToken);
            map2.items.push({ start });
            this.onKeyLine = true;
          } else if (it.sep) {
            it.sep.push(this.sourceToken);
          } else {
            it.start.push(this.sourceToken);
          }
          return;
        case "explicit-key-ind":
          if (!it.sep && !it.explicitKey) {
            it.start.push(this.sourceToken);
            it.explicitKey = true;
          } else if (atNextItem || it.value) {
            start.push(this.sourceToken);
            map2.items.push({ start, explicitKey: true });
          } else {
            this.stack.push({
              type: "block-map",
              offset: this.offset,
              indent: this.indent,
              items: [{ start: [this.sourceToken], explicitKey: true }]
            });
          }
          this.onKeyLine = true;
          return;
        case "map-value-ind":
          if (it.explicitKey) {
            if (!it.sep) {
              if (includesToken(it.start, "newline")) {
                Object.assign(it, { key: null, sep: [this.sourceToken] });
              } else {
                const start2 = getFirstKeyStartProps(it.start);
                this.stack.push({
                  type: "block-map",
                  offset: this.offset,
                  indent: this.indent,
                  items: [{ start: start2, key: null, sep: [this.sourceToken] }]
                });
              }
            } else if (it.value) {
              map2.items.push({ start: [], key: null, sep: [this.sourceToken] });
            } else if (includesToken(it.sep, "map-value-ind")) {
              this.stack.push({
                type: "block-map",
                offset: this.offset,
                indent: this.indent,
                items: [{ start, key: null, sep: [this.sourceToken] }]
              });
            } else if (isFlowToken(it.key) && !includesToken(it.sep, "newline")) {
              const start2 = getFirstKeyStartProps(it.start);
              const key = it.key;
              const sep = it.sep;
              sep.push(this.sourceToken);
              delete it.key;
              delete it.sep;
              this.stack.push({
                type: "block-map",
                offset: this.offset,
                indent: this.indent,
                items: [{ start: start2, key, sep }]
              });
            } else if (start.length > 0) {
              it.sep = it.sep.concat(start, this.sourceToken);
            } else {
              it.sep.push(this.sourceToken);
            }
          } else {
            if (!it.sep) {
              Object.assign(it, { key: null, sep: [this.sourceToken] });
            } else if (it.value || atNextItem) {
              map2.items.push({ start, key: null, sep: [this.sourceToken] });
            } else if (includesToken(it.sep, "map-value-ind")) {
              this.stack.push({
                type: "block-map",
                offset: this.offset,
                indent: this.indent,
                items: [{ start: [], key: null, sep: [this.sourceToken] }]
              });
            } else {
              it.sep.push(this.sourceToken);
            }
          }
          this.onKeyLine = true;
          return;
        case "alias":
        case "scalar":
        case "single-quoted-scalar":
        case "double-quoted-scalar": {
          const fs = this.flowScalar(this.type);
          if (atNextItem || it.value) {
            map2.items.push({ start, key: fs, sep: [] });
            this.onKeyLine = true;
          } else if (it.sep) {
            this.stack.push(fs);
          } else {
            Object.assign(it, { key: fs, sep: [] });
            this.onKeyLine = true;
          }
          return;
        }
        default: {
          const bv = this.startBlockValue(map2);
          if (bv) {
            if (bv.type === "block-seq") {
              if (!it.explicitKey && it.sep && !includesToken(it.sep, "newline")) {
                yield* this.pop({
                  type: "error",
                  offset: this.offset,
                  message: "Unexpected block-seq-ind on same line with key",
                  source: this.source
                });
                return;
              }
            } else if (atMapIndent) {
              map2.items.push({ start });
            }
            this.stack.push(bv);
            return;
          }
        }
      }
    }
    yield* this.pop();
    yield* this.step();
  }
  *blockSequence(seq2) {
    const it = seq2.items[seq2.items.length - 1];
    switch (this.type) {
      case "newline":
        if (it.value) {
          const end = "end" in it.value ? it.value.end : void 0;
          const last = Array.isArray(end) ? end[end.length - 1] : void 0;
          if (last?.type === "comment")
            end?.push(this.sourceToken);
          else
            seq2.items.push({ start: [this.sourceToken] });
        } else
          it.start.push(this.sourceToken);
        return;
      case "space":
      case "comment":
        if (it.value)
          seq2.items.push({ start: [this.sourceToken] });
        else {
          if (this.atIndentedComment(it.start, seq2.indent)) {
            const prev = seq2.items[seq2.items.length - 2];
            const end = prev?.value?.end;
            if (Array.isArray(end)) {
              arrayPushArray(end, it.start);
              end.push(this.sourceToken);
              seq2.items.pop();
              return;
            }
          }
          it.start.push(this.sourceToken);
        }
        return;
      case "anchor":
      case "tag":
        if (it.value || this.indent <= seq2.indent)
          break;
        it.start.push(this.sourceToken);
        return;
      case "seq-item-ind":
        if (this.indent !== seq2.indent)
          break;
        if (it.value || includesToken(it.start, "seq-item-ind"))
          seq2.items.push({ start: [this.sourceToken] });
        else
          it.start.push(this.sourceToken);
        return;
    }
    if (this.indent > seq2.indent) {
      const bv = this.startBlockValue(seq2);
      if (bv) {
        this.stack.push(bv);
        return;
      }
    }
    yield* this.pop();
    yield* this.step();
  }
  *flowCollection(fc) {
    const it = fc.items[fc.items.length - 1];
    if (this.type === "flow-error-end") {
      let top;
      do {
        yield* this.pop();
        top = this.peek(1);
      } while (top?.type === "flow-collection");
    } else if (fc.end.length === 0) {
      switch (this.type) {
        case "comma":
        case "explicit-key-ind":
          if (!it || it.sep)
            fc.items.push({ start: [this.sourceToken] });
          else
            it.start.push(this.sourceToken);
          return;
        case "map-value-ind":
          if (!it || it.value)
            fc.items.push({ start: [], key: null, sep: [this.sourceToken] });
          else if (it.sep)
            it.sep.push(this.sourceToken);
          else
            Object.assign(it, { key: null, sep: [this.sourceToken] });
          return;
        case "space":
        case "comment":
        case "newline":
        case "anchor":
        case "tag":
          if (!it || it.value)
            fc.items.push({ start: [this.sourceToken] });
          else if (it.sep)
            it.sep.push(this.sourceToken);
          else
            it.start.push(this.sourceToken);
          return;
        case "alias":
        case "scalar":
        case "single-quoted-scalar":
        case "double-quoted-scalar": {
          const fs = this.flowScalar(this.type);
          if (!it || it.value)
            fc.items.push({ start: [], key: fs, sep: [] });
          else if (it.sep)
            this.stack.push(fs);
          else
            Object.assign(it, { key: fs, sep: [] });
          return;
        }
        case "flow-map-end":
        case "flow-seq-end":
          fc.end.push(this.sourceToken);
          return;
      }
      const bv = this.startBlockValue(fc);
      if (bv)
        this.stack.push(bv);
      else {
        yield* this.pop();
        yield* this.step();
      }
    } else {
      const parent = this.peek(2);
      if (parent.type === "block-map" && (this.type === "map-value-ind" && parent.indent === fc.indent || this.type === "newline" && !parent.items[parent.items.length - 1].sep)) {
        yield* this.pop();
        yield* this.step();
      } else if (this.type === "map-value-ind" && parent.type !== "flow-collection") {
        const prev = getPrevProps(parent);
        const start = getFirstKeyStartProps(prev);
        fixFlowSeqItems(fc);
        const sep = fc.end.splice(1, fc.end.length);
        sep.push(this.sourceToken);
        const map2 = {
          type: "block-map",
          offset: fc.offset,
          indent: fc.indent,
          items: [{ start, key: fc, sep }]
        };
        this.onKeyLine = true;
        this.stack[this.stack.length - 1] = map2;
      } else {
        yield* this.lineEnd(fc);
      }
    }
  }
  flowScalar(type) {
    if (this.onNewLine) {
      let nl = this.source.indexOf("\n") + 1;
      while (nl !== 0) {
        this.onNewLine(this.offset + nl);
        nl = this.source.indexOf("\n", nl) + 1;
      }
    }
    return {
      type,
      offset: this.offset,
      indent: this.indent,
      source: this.source
    };
  }
  startBlockValue(parent) {
    switch (this.type) {
      case "alias":
      case "scalar":
      case "single-quoted-scalar":
      case "double-quoted-scalar":
        return this.flowScalar(this.type);
      case "block-scalar-header":
        return {
          type: "block-scalar",
          offset: this.offset,
          indent: this.indent,
          props: [this.sourceToken],
          source: ""
        };
      case "flow-map-start":
      case "flow-seq-start":
        return {
          type: "flow-collection",
          offset: this.offset,
          indent: this.indent,
          start: this.sourceToken,
          items: [],
          end: []
        };
      case "seq-item-ind":
        return {
          type: "block-seq",
          offset: this.offset,
          indent: this.indent,
          items: [{ start: [this.sourceToken] }]
        };
      case "explicit-key-ind": {
        this.onKeyLine = true;
        const prev = getPrevProps(parent);
        const start = getFirstKeyStartProps(prev);
        start.push(this.sourceToken);
        return {
          type: "block-map",
          offset: this.offset,
          indent: this.indent,
          items: [{ start, explicitKey: true }]
        };
      }
      case "map-value-ind": {
        this.onKeyLine = true;
        const prev = getPrevProps(parent);
        const start = getFirstKeyStartProps(prev);
        return {
          type: "block-map",
          offset: this.offset,
          indent: this.indent,
          items: [{ start, key: null, sep: [this.sourceToken] }]
        };
      }
    }
    return null;
  }
  atIndentedComment(start, indent) {
    if (this.type !== "comment")
      return false;
    if (this.indent <= indent)
      return false;
    return start.every((st) => st.type === "newline" || st.type === "space");
  }
  *documentEnd(docEnd) {
    if (this.type !== "doc-mode") {
      if (docEnd.end)
        docEnd.end.push(this.sourceToken);
      else
        docEnd.end = [this.sourceToken];
      if (this.type === "newline")
        yield* this.pop();
    }
  }
  *lineEnd(token) {
    switch (this.type) {
      case "comma":
      case "doc-start":
      case "doc-end":
      case "flow-seq-end":
      case "flow-map-end":
      case "map-value-ind":
        yield* this.pop();
        yield* this.step();
        break;
      case "newline":
        this.onKeyLine = false;
      // fallthrough
      case "space":
      case "comment":
      default:
        if (token.end)
          token.end.push(this.sourceToken);
        else
          token.end = [this.sourceToken];
        if (this.type === "newline")
          yield* this.pop();
    }
  }
};

// workflow-core/node_modules/yaml/browser/dist/public-api.js
function parseOptions(options2) {
  const prettyErrors = options2.prettyErrors !== false;
  const lineCounter = options2.lineCounter || prettyErrors && new LineCounter() || null;
  return { lineCounter, prettyErrors };
}
function parseDocument(source, options2 = {}) {
  const { lineCounter, prettyErrors } = parseOptions(options2);
  const parser = new Parser(lineCounter?.addNewLine);
  const composer = new Composer(options2);
  let doc = null;
  for (const _doc of composer.compose(parser.parse(source), true, source.length)) {
    if (!doc)
      doc = _doc;
    else if (doc.options.logLevel !== "silent") {
      doc.errors.push(new YAMLParseError(_doc.range.slice(0, 2), "MULTIPLE_DOCS", "Source contains multiple documents; please use YAML.parseAllDocuments()"));
      break;
    }
  }
  if (prettyErrors && lineCounter) {
    doc.errors.forEach(prettifyError(source, lineCounter));
    doc.warnings.forEach(prettifyError(source, lineCounter));
  }
  return doc;
}

// workflow-core/editor/skill-metadata.mjs
var importLimit = 256 * 1024;
function skillMetadata(text) {
  const front = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^---[ \t]*\r?$/m.exec(text);
  if (!front || front.index !== 0) return null;
  const doc = parseDocument(front[1], { prettyErrors: false, logLevel: "silent" });
  if (doc.errors.length) return null;
  const name2 = doc.get("name"), description = doc.get("description");
  if (!validSkillName(name2) || description != null && typeof description !== "string") return null;
  return { name: name2, description: (description ?? "").trim() };
}
function importSkill(text) {
  if (new TextEncoder().encode(text).length > importLimit) throw Error("Choose text no larger than 256 KB.");
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text)) throw Error("Choose a UTF-8 text file.");
  const skill = skillMetadata(text);
  if (!skill) throw Error("Use a SKILL.md with a valid name in its front matter.");
  return { ...skill, source: "import" };
}

// workflow-core/editor/skill-picker.mjs
function mountSkillPicker(root, { T, state, query, catalog, loading, used, imports, onQuery, onPick, canImport }) {
  const doc = root.ownerDocument;
  const el = (tag, text) => {
    const node = doc.createElement(tag);
    if (text !== void 0) node.textContent = text;
    return node;
  };
  const button2 = (text) => {
    const node = el("button", T(text));
    node.type = "button";
    node.className = "btn s";
    return node;
  };
  const input = el("input");
  input.type = "text";
  input.role = "combobox";
  input.id = "skill";
  input.autocomplete = "off";
  input.placeholder = T("Find or add a skill");
  input.setAttribute("aria-label", input.placeholder);
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", "skill-options");
  input.value = query;
  const list = el("div");
  list.id = "skill-options";
  list.role = "listbox";
  list.setAttribute("aria-label", T("Available skills"));
  const error = el("div", state.error ?? "");
  error.className = "bad";
  error.setAttribute("role", "status");
  const search = el("div");
  search.className = "skill-search";
  search.innerHTML = icon("search");
  search.append(input);
  root.append(search, list, error);
  const sources = { project: "Project", user: "User", plugin: "Plugin", workflow: "Used in a workflow", import: "Imported" };
  let rows = [], index = -1;
  const fail = (msg) => {
    state.error = T(msg);
    error.textContent = state.error;
  };
  function choose(skill) {
    const refusal = onPick(skill);
    if (refusal) {
      fail(refusal);
      return false;
    }
    return true;
  }
  function draw() {
    list.replaceChildren();
    input.setAttribute("aria-expanded", String(!!state.open));
    input.removeAttribute("aria-activedescendant");
    list.hidden = !state.open;
    if (!state.open) return;
    rows = skillRows(catalog(), used(), imports.values(), input.value);
    index = Math.min(index, rows.length - 1);
    if (loading()) {
      const status = el("div", T("Loading skills…"));
      status.role = "status";
      list.append(status);
    }
    if (!rows.length) {
      list.append(el("span", T("Type a skill name to search or add it.")));
      return;
    }
    let group = "";
    for (const [i, skill] of rows.entries()) {
      if (!input.value.trim() && skill.group !== group) {
        group = skill.group;
        const heading = el("div", T(group));
        heading.className = "lab skill-group";
        list.append(heading);
      }
      const option = el("button");
      option.type = "button";
      option.role = "option";
      option.id = "skill-option-" + i;
      option.tabIndex = -1;
      option.setAttribute("aria-selected", String(i === index));
      option.append(el("strong", skill.source === "typed" ? T("Add {0}", skill.name) : skill.name));
      if (skill.source !== "typed") {
        option.append(el("small", T(sources[skill.source])));
        if (skill.description) {
          const detail = el("span", skill.description);
          detail.className = "skill-description";
          option.append(detail);
        }
      }
      option.onmousedown = (e) => e.preventDefault();
      option.onclick = () => choose(skill);
      list.append(option);
      if (i === index) input.setAttribute("aria-activedescendant", option.id);
    }
  }
  input.onfocus = input.onclick = () => {
    state.open = true;
    draw();
  };
  input.oninput = () => {
    state.open = true;
    index = -1;
    state.error = "";
    error.textContent = "";
    onQuery(input.value);
    draw();
  };
  input.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === "Escape" && state.open) {
      e.preventDefault();
      state.open = false;
      draw();
      return;
    }
    if (e.key === "Enter") {
      if (!state.open) return;
      e.preventDefault();
      const match = rows.find((s) => s.name === input.value.trim());
      const choice = rows[index] ?? match ?? rows[0];
      if (choice) choose(choice);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      state.open = true;
      draw();
      index = rows.length ? index < 0 ? e.key === "ArrowDown" ? 0 : rows.length - 1 : (index + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length : -1;
      draw();
      doc.getElementById("skill-option-" + index)?.scrollIntoView({ block: "nearest" });
    }
  };
  root.onfocusout = (e) => {
    if (!root.contains(e.relatedTarget)) {
      state.open = false;
      draw();
    }
  };
  if (canImport) {
    const toggle = button2("Import SKILL.md");
    root.append(toggle);
    const form = el("div");
    form.className = "skill-import";
    form.hidden = !state.importing;
    const note = el("p", T("The file stays in this browser and is never saved."));
    note.className = "dim";
    const label = el("label", T("Paste SKILL.md")), paste = el("textarea");
    label.append(paste);
    paste.rows = 3;
    paste.value = state.paste ?? "";
    const fileLabel = el("label", T("Choose SKILL.md")), file = el("input");
    file.type = "file";
    fileLabel.append(file);
    const use = button2("Use skill");
    const importStatus = el("p", state.importError ?? "");
    importStatus.role = "status";
    importStatus.className = "bad";
    const problem = (message) => {
      state.importError = T(message);
      importStatus.textContent = state.importError;
    };
    paste.oninput = () => {
      state.paste = paste.value;
      state.file = null;
      file.value = "";
      state.importError = "";
      importStatus.textContent = "";
    };
    file.onchange = () => {
      state.file = file.files[0];
      state.importError = "";
      importStatus.textContent = "";
    };
    use.onclick = async () => {
      const chosen = state.file;
      let text = paste.value;
      if (chosen) {
        if (chosen.size > importLimit) {
          problem("Choose text no larger than 256 KB.");
          return;
        }
        try {
          text = new TextDecoder("utf-8", { fatal: true }).decode(await chosen.arrayBuffer());
        } catch {
          problem("Choose a UTF-8 text file.");
          return;
        }
      }
      if (!root.isConnected || root.closest("fieldset")?.disabled) return;
      let skill;
      try {
        skill = importSkill(text);
      } catch (err) {
        problem(err.message);
        return;
      }
      const refusal = onPick(skill);
      if (refusal) {
        problem(refusal);
        return;
      }
      imports.set(skill.name, skill);
    };
    form.append(note, label, fileLabel, use, importStatus);
    root.append(form);
    toggle.setAttribute("aria-expanded", String(!form.hidden));
    toggle.onmousedown = use.onmousedown = (e) => e.preventDefault();
    toggle.onclick = () => {
      state.open = false;
      draw();
      state.importing = !state.importing;
      form.hidden = !state.importing;
      toggle.setAttribute("aria-expanded", String(state.importing));
      if (state.importing) paste.focus();
    };
  }
  draw();
  return draw;
}

// workflow-core/editor/compare.mjs
var stable = (value2) => JSON.stringify(value2, (_, item) => {
  if (typeof item === "bigint") return String(item);
  if (item && typeof item === "object" && !Array.isArray(item))
    return Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]]));
  return item;
});
function parts(path, text) {
  if (text == null) return /* @__PURE__ */ new Map();
  const flow = read({ path, text });
  const rows = text.replaceAll("\r\n", "\n").split("\n");
  const spans = sections2(rows.join("\n"));
  const sectionText = (span) => rows.slice(span.start + 1, span.end).join("\n").trim();
  const heading = spans.find((span) => /^# /.test(rows[span.start]));
  const items = /* @__PURE__ */ new Map([
    ["@start", { from: flow["input-from"], brings: flow["input-carries"], inputs: flow.inputs, on: flow.on }],
    ["@end", { results: flow["output-results"], leaves: flow["output-hands-back"], outputs: flow.outputs, end: flow.end }],
    ["@wf", { title: heading && rows[heading.start].slice(2), purpose: heading && sectionText(heading), description: flow.description, load: flow.load, defaults: flow.defaults }]
  ]);
  for (const stage of flow.stages) {
    const span = spans.find((item) => item.name === stage.name);
    const { name: name2, title, description, skills, gate, calls, wait, with: give, results, "on-result": back, ...rest2 } = stage;
    const routes = flow.lines.filter((line) => line.kind === "transition" && line.from === name2);
    items.set(name2, {
      title,
      what: description,
      how: span && sectionText(span),
      skills,
      ask: gate,
      call: { calls, wait, give },
      results: { results, back, routes },
      ...rest2
    });
  }
  return items;
}
function comparePages(previous, current) {
  const changes = [];
  for (const path of /* @__PURE__ */ new Set([...Object.keys(previous), ...Object.keys(current)])) {
    if (previous[path] === current[path]) continue;
    const before = parts(path, previous[path]), after = parts(path, current[path]);
    const oldOrder = [...before.keys()].filter((key) => !key.startsWith("@") && after.has(key));
    const newOrder = [...after.keys()].filter((key) => !key.startsWith("@") && before.has(key));
    for (const stage of /* @__PURE__ */ new Set([...after.keys(), ...before.keys()])) {
      const was = before.get(stage), now = after.get(stage);
      const row = { path, workflow: path.split("/")[1], stage, title: (now ?? was).title ?? stage };
      if (!was || !now) {
        changes.push({ ...row, kind: now ? "new" : "deleted", parts: [] });
        continue;
      }
      const changed = [.../* @__PURE__ */ new Set([...Object.keys(was), ...Object.keys(now)])].filter((part) => stable(was[part]) !== stable(now[part]));
      if (oldOrder.indexOf(stage) !== newOrder.indexOf(stage)) changed.push("order");
      if (changed.length) changes.push({ ...row, kind: "changed", parts: changed });
    }
  }
  return changes;
}
function compareSnapshots(previous, current) {
  if (!previous) return [];
  const damaged = new Set([...previous.unreadable ?? [], ...current.unreadable ?? []].map((file) => file.path));
  const changes = [];
  for (const path of /* @__PURE__ */ new Set([...Object.keys(previous.pages), ...Object.keys(current.pages)])) {
    if (damaged.has(path) || previous.pages[path] === current.pages[path]) continue;
    try {
      changes.push(...comparePages({ [path]: previous.pages[path] }, { [path]: current.pages[path] }));
    } catch {
    }
  }
  return changes;
}

// workflow-core/editor/workflows.mjs
function freeId(title, taken, fallback = "step") {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const base = /^[a-z][a-z0-9-]*[a-z0-9]$/.test(slug) && !/^(true|false|yes|no|null|nan|inf|on|off)$/.test(slug) ? slug : fallback;
  let id = base, n = 2;
  while (taken.includes(id)) id = base + "-" + n++;
  return id;
}
var visibleSteps = (model) => model.allSteps.filter((s) => !s.terminal || s.calls);
function workflowColumns(models) {
  const names = Object.keys(models).sort();
  const steps = new Map(names.map((f) => [f, visibleSteps(models[f])]));
  const targets = new Map(names.map((f) => [f, steps.get(f).map((s) => s.calls).filter((to) => steps.get(to)?.length)]));
  const incoming = new Map(names.map((f) => [f, 0]));
  for (const list of targets.values()) for (const to of list) incoming.set(to, incoming.get(to) + 1);
  const linked = names.filter((f) => incoming.get(f) || targets.get(f).length);
  const isolated = names.filter((f) => !incoming.get(f) && !targets.get(f).length);
  const order = (a, b) => incoming.get(b) - incoming.get(a) || targets.get(a).length - targets.get(b).length;
  const active = /* @__PURE__ */ new Set(), forward = /* @__PURE__ */ new Map(), sorted = [];
  function visit3(f) {
    if (forward.has(f)) return;
    active.add(f);
    const next = [];
    forward.set(f, next);
    for (const to of targets.get(f)) {
      if (active.has(to)) continue;
      next.push(to);
      visit3(to);
    }
    active.delete(f);
    sorted.push(f);
  }
  linked.sort(order);
  linked.filter((f) => !incoming.get(f)).forEach(visit3);
  linked.forEach(visit3);
  const depth = new Map(linked.map((f) => [f, 0]));
  for (const f of sorted.reverse()) {
    for (const to of forward.get(f)) depth.set(to, Math.max(depth.get(to), depth.get(f) + 1));
  }
  const columns = [[]];
  for (const f of linked) (columns[depth.get(f)] ??= []).push(f);
  columns.at(-1).push(...isolated);
  return columns;
}
function allWorkflows(models, { T, esc: esc2, button: button2, canMake, dirty }) {
  if (!Object.keys(models).length) return `<div class="empty"><h2>${T("No workflows in this project")}</h2><p>${T("A workflow is the steps a card goes through.")}</p>${canMake ? button2("new", T("New workflow"), "", false, "pri") : ""}</div>`;
  const columns = workflowColumns(models);
  const steps = new Map(columns.flat().map((f) => [f, visibleSteps(models[f])]));
  const sources = /* @__PURE__ */ new Map();
  for (const [f, list] of steps) for (const s of list) {
    if (!steps.get(s.calls)?.length) continue;
    if (!sources.has(s.calls)) sources.set(s.calls, []);
    sources.get(s.calls).push(models[f].title.replace(/ workflow$/, "") + " · " + s.title);
  }
  function box(f) {
    const title = esc2(models[f].title), links = [];
    const tag = dirty.has(f) ? `<span class="tags"><span class="tag new">${T("Not saved yet")}</span></span>` : "";
    const rows = steps.get(f).map((s, i) => {
      const id = esc2(f + "/" + s.id), name2 = esc2(s.title);
      let note = "";
      if (s.calls) {
        const first = steps.get(s.calls)?.[0];
        const wait = T(s.wait ? "waits for the result" : "does not wait");
        if (first) {
          const target = models[s.calls].title + " · " + first.title;
          const label = esc2(T("→ {0} ({1})", target, wait));
          links.push(`<button class="hand" data-act="goto" data-arg="${esc2(s.calls + "/" + first.id)}" data-source="${id}" style="--row:${2 * i + 3}" title="${label}" aria-label="${label}"><span class="short">${wait} ↗</span><span class="full">${label}</span></button>`);
        } else {
          const missing = esc2(T("{0} (not included here)", s.calls));
          note = `<div class="missing" title="${missing}">${missing}</div>`;
        }
      }
      if (!i && sources.has(f)) {
        const from = esc2(T("from") + " " + sources.get(f).join(T(", ")));
        note += `<div class="incoming" title="${from}">${from}</div>`;
      }
      return `<div style="grid-row:${2 * i + 2}"><button class="fstep${s.ask ? " asks" : ""}${s.calls ? " call" : ""}" data-act="goto" data-arg="${id}" title="${name2}"><span class="num">${i + 1}</span><span class="fname">${name2}</span>${s.ask ? '<span class="ask">' + T("Gate") + "</span>" : ""}</button>${note}</div>`;
    });
    return `<section class="fbox">${tag}<h2><button class="fcard" data-act="flow" data-arg="${esc2(f)}" title="${title}"><span class="fname">${title}</span><span class="dim" aria-hidden="true">›</span></button></h2>${rows.join("")}${links.join("")}</section>`;
  }
  return `<div class="flows">${columns.map((col) => '<div class="fcol">' + col.map(box).join("") + "</div>").join("")}<svg></svg></div>`;
}
function layoutWorkflows(map2) {
  const columns = [...map2.querySelectorAll(".fcol")];
  const steps = new Map([...map2.querySelectorAll(".fstep")].map((el) => [el.dataset.arg, el]));
  const column = (el) => columns.indexOf(el.closest(".fcol"));
  const svg = map2.querySelector("svg");
  map2.classList.remove("mapped", "tracing");
  svg.replaceChildren();
  for (const el of map2.querySelectorAll(".hot")) el.classList.remove("hot");
  if (map2.parentElement.clientWidth <= 760) return;
  map2.classList.add("mapped");
  const gaps = columns.map(() => ({ left: 0, right: 0, lanes: /* @__PURE__ */ new Set() }));
  const ports = /* @__PURE__ */ new Map();
  let bypass = 0;
  const edges = [...map2.querySelectorAll(".hand")].map((label) => {
    const source = steps.get(label.dataset.source), target = steps.get(label.dataset.arg);
    const a = column(source), b = column(target), right = a <= b;
    const start = gaps[right ? a : a - 1], end = gaps[a < b ? b - 1 : b];
    const side = right ? "left" : "right";
    start[side] = Math.max(start[side], label.offsetWidth);
    start.lanes.add(target);
    end.lanes.add(target);
    ports.set(source, start);
    return { source, target, label, right, start, end, over: start === end ? 0 : ++bypass };
  });
  for (const [i, gap] of gaps.entries()) {
    const width = Math.max(i < columns.length - 1 ? 172 : 0, gap.lanes.size ? gap.left + gap.right + 12 * gap.lanes.size + 8 : 0);
    columns[i].style.setProperty("--gutter", width + "px");
  }
  map2.style.setProperty("--over", bypass * 12 + "px");
  if (map2.offsetWidth + 28 > map2.parentElement.clientWidth) {
    map2.classList.remove("mapped");
    return;
  }
  const origin = map2.getBoundingClientRect();
  for (const [i, gap] of gaps.entries()) {
    const first = columns[i].getBoundingClientRect().right - origin.left + gap.left + 10;
    gap.x = new Map([...gap.lanes].map((key, j) => [key, first + j * 12]));
  }
  const shared = new Set(edges.filter((e) => ports.get(e.target) === e.end).map((e) => e.target));
  const groups = /* @__PURE__ */ new Map();
  for (const { source, target, label, right, start, end, over } of edges) {
    const a = source.getBoundingClientRect(), b = target.getBoundingClientRect();
    const sign = right ? 1 : -1;
    const y = a.top + a.height / 2 - origin.top + (shared.has(source) ? 6 : 0);
    const x = (right ? a.right : a.left) - origin.left + sign * (7 + label.offsetWidth);
    const tx = (column(source) < column(target) ? b.left : b.right) - origin.left;
    const ty = b.top + b.height / 2 - origin.top + (ports.get(target) === end ? -13 : right ? -6 : 7);
    label.classList.toggle("reverse", !right);
    label.style.top = y + origin.top - label.parentElement.getBoundingClientRect().top - 1 + "px";
    const across = over ? `V${over * 12}H${end.x.get(target)}` : "";
    const d = `M${x} ${y}H${start.x.get(target)}${across}V${ty}H${tx}`;
    if (!groups.has(target)) groups.set(target, []);
    groups.get(target).push({ d, source, target, label });
  }
  svg.innerHTML = '<defs><marker id="handoff" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="11" markerHeight="11" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0 8 4 0 8z"/></marker></defs>';
  const routes = [];
  for (const group of groups.values()) {
    const paths = group.map(({ d }) => `<path d="${d}"/>`).join("");
    svg.insertAdjacentHTML("beforeend", `<g class="halo">${paths}</g><g class="routes">${paths}</g><g class="hits">${paths}</g>`);
    const hits = svg.lastElementChild;
    group.forEach((edge, i) => {
      edge.path = hits.previousElementSibling.children[i];
      const hit = edge.hit = hits.children[i];
      hit.setAttribute("tabindex", "0");
      hit.setAttribute("role", "img");
      hit.setAttribute("aria-label", edge.source.title + " " + edge.label.title);
      routes.push(edge);
    });
  }
  traceRoutes(map2, svg, routes, groups);
}
function traceRoutes(map2, svg, routes, groups) {
  const touching = /* @__PURE__ */ new Map();
  for (const edge of routes) {
    for (const el of [edge.source, edge.target, edge.label, edge.hit]) {
      if (!touching.has(el)) touching.set(el, /* @__PURE__ */ new Set());
      touching.get(el).add(edge);
    }
  }
  let active = /* @__PURE__ */ new Set(), focused;
  function show(next = /* @__PURE__ */ new Set()) {
    if (!map2.classList.contains("mapped") || next.size === active.size && [...next].every((e) => active.has(e))) return;
    for (const edge of active) {
      for (const el of [edge.path, edge.label, edge.source, edge.target]) el.classList.remove("hot");
    }
    for (const edge of next) {
      for (const el of [edge.path, edge.label, edge.source, edge.target]) el.classList.add("hot");
    }
    active = next;
    map2.classList.toggle("tracing", active.size > 0);
  }
  for (const [el, edges] of touching) {
    el.onfocus = () => {
      focused = edges;
      show(edges);
    };
    el.onblur = () => {
      focused = void 0;
      show();
    };
    if (el.matches(":focus")) el.onfocus();
  }
  map2.onpointermove = map2.onpointerover = (event) => {
    const el = event.target.closest("button,path");
    const edges = touching.get(el);
    if (!el?.matches(".hits path")) return show(edges ?? focused);
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.getScreenCTM().inverse());
    const group = groups.get([...edges][0].target);
    show(new Set(group.filter((edge) => edge.hit.isPointInStroke(point))));
  };
  map2.onpointerleave = () => show(focused);
}

// workflow-core/editor/editor.css
var editor_default = ':root{--gap:12px;--large:12px;--box:8px;--control:6px;--pill:999px;--heading:60px;--text-width:880px}\n:root{--ok:#155e32;--wire:#777d7b;--highlight:#e4f3e9;--accent:#207549;--surface:#f5f6f5;--shadow:#0003;--veil:#0007;--bg:#f6f6f4;--card:#fff;--ink:#1c1c1a;--dim:#62625d;--line:#d8d8d3;--edge:#8b8b85;--soft:#efefec;--on-accent:#fff;--ask:#924308;--ask-bg:#fdf3ea;--call:#5e32ad;--back:#075e53;--warn:#992e15;--warn-bg:#fdf0ec;--new:#1756c4;--focus:#1756c4;--host:#ebebe8}\n.review{--bg:#fff;--line:#00000014;--edge:#0000002e;--host:#f2f3f6;--accent:#8a5300}\n.dark{--surface:#313534;--ok:#77d39a;--wire:#6d7270;--highlight:#26312c;--bg:#181b1a;--card:#272a29;--ink:#fafafa;--dim:#a1a5a4;--line:#fafafa14;--edge:#fafafa30;--soft:#1e2120;--accent:#207549;--on-accent:#fff;--ask:#f0a35e;--ask-bg:#3a2c1f;--call:#b69af5;--back:#4fc4b2;--warn:#f39a83;--warn-bg:#33201b;--new:#8db6ff;--focus:#35c264;--host:#0e0e0d}\n.review.dark{--bg:#050506;--card:#141519;--line:#2c2f38;--soft:#20222a;--host:#17181c;--accent:#ffd479;--on-accent:#1b1400}\n.review{--surface:#f3f4f8;--highlight:#fff4df;--focus:#8a5300;--ok:#166337;--call:#6940ba}\n.review.dark{--call:#c2a8fc;--surface:#20222a;--soft:#101116;--highlight:#322b1d;--focus:#ffd479;--edge:#575d70;--dim:#b2b7c3;--ask-bg:#35271c;--ok:#7fcf9a}\n*{box-sizing:border-box}html,body{height:100%;margin:0}body{display:flex;flex-direction:column;background:var(--bg);color:var(--ink);font:14px/22px Inter,-apple-system,BlinkMacSystemFont,"PingFang TC",system-ui,sans-serif;-webkit-font-smoothing:antialiased;overflow:hidden}\nh1{font-size:18px;margin:0}h2{font-size:16px;margin:0;overflow-wrap:anywhere}h3{font-size:14px;margin:0}p{margin:6px 0}\n.row{display:flex;gap:8px;align-items:center}.wrap{flex-wrap:wrap}.sp{flex:1}.grow{flex:1;min-width:0;overflow-wrap:anywhere}.dim{color:var(--dim);font-size:12.5px}\n.btn,select{font:inherit;color:var(--ink);background:var(--card);border:1px solid var(--edge);border-radius:var(--control);padding:6px 12px;cursor:pointer;min-height:34px;max-width:100%}.btn.s{padding:3px 9px;font-size:13px;min-height:28px;white-space:nowrap}.btn:hover:not(:disabled),select:hover{background:var(--soft)}\n.btn:disabled{color:var(--dim);border-color:var(--line);background:var(--soft);cursor:not-allowed}.btn.pri:not(:disabled){background:var(--accent);border-color:var(--accent);color:var(--on-accent)}.btn.dang:not(:disabled){color:var(--warn);border-color:var(--warn)}.btn.x{border:0;background:none;padding:2px 7px;min-height:26px;font-size:16px;color:var(--dim)}\nselect.big{font-weight:650;font-size:17px;border-color:transparent;background:none;padding-left:4px}select.unset{color:var(--dim)}\n:focus-visible{outline:2.5px solid var(--focus);outline-offset:2px}\n.sample{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:6px 12px;font-size:12.5px;background:repeating-linear-gradient(135deg,var(--soft) 0 9px,var(--bg) 9px 18px);border-bottom:1px dashed var(--edge);flex:none}\n.app{flex:1;min-height:0;display:flex;flex-direction:column}.host{display:flex;gap:10px;align-items:center;background:var(--host);border-bottom:1px solid var(--line);padding:7px 16px;flex:none}\n.body{flex:1;display:flex;min-height:0}.main{flex:1;min-width:0;display:flex;flex-direction:column}header{padding:12px;flex:none}\nheader>.row{gap:10px}\nheader .btn,.reader .btn{display:inline-flex;align-items:center;gap:6px;border-radius:var(--control);min-height:28px;padding:2px 10px;background:transparent;border-color:var(--line);font-weight:500}\nheader select.big{margin-left:-4px;font-weight:500;font-size:15px;max-width:38%;padding:0;min-height:28px}\n.filename{color:var(--dim);font-size:12px;line-height:16px;margin-left:auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.mid{position:relative;margin:0 var(--gap)}\n.state:not([hidden])+.mid{margin-top:var(--gap)}\n.side,.step-panel{border:1px solid var(--line);border-radius:var(--large)}\n.cv{background:var(--soft);border-radius:var(--large)}\n\n.state{display:flex;gap:10px;align-items:center;padding:7px 16px;background:var(--soft);border-bottom:1px solid var(--line);min-height:40px}.mid{flex:1;display:flex;min-height:0}\n.cv{flex:1;scrollbar-width:none;min-width:0;overflow:auto;position:relative}.draw{position:relative;margin:0}.draw{padding-top:22px}.tracks{position:relative}.tracks>svg{position:absolute;inset:0}\nsvg path{stroke:var(--wire);stroke-width:1.5;fill:none}svg .back{stroke:var(--back);stroke-dasharray:5 5}svg .faint{stroke:var(--line)}marker path{fill:var(--wire);stroke:none}marker.back path{fill:var(--back);stroke:none}marker.faint path{fill:var(--line)}\n.pill,.node,.plus,.fcard,.fstep,.hand,.fb{font:inherit;color:var(--ink);text-align:left;cursor:pointer}.pill,.node,.plus{position:absolute;border:1px solid transparent;background:var(--card);border-radius:var(--box)}\n.pill:not(.end){position:relative;display:block;min-height:56px;overflow-wrap:anywhere}.pill{padding:8px 12px;text-align:center;font-size:13px;line-height:20px;overflow:hidden}\n.pill .dim{display:block;font-size:12px;line-height:16px}\n.pill.end{height:44px;color:var(--dim)}\n.pill.end .dim{position:absolute;clip-path:inset(50%)}\n.node{padding:var(--gap);display:flex;flex-direction:column;justify-content:center;gap:4px}\n.node-head{display:flex;align-items:center;gap:8px;width:100%}\n.node b,.pill b{font-weight:500}\n.node b,.node>.dim{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}\n.node>.dim{width:100%;font-size:12px;line-height:18px}\n.node:hover,.pill:hover{border-color:var(--edge)}\n.node.on,.pill.on{border-color:var(--focus);background:var(--highlight)}\n.de.light :is(.node,.pill).on{border-color:var(--accent)}\n.tags{margin-left:auto;display:flex;gap:4px;max-width:75%;overflow:auto}\n.tag{display:inline-flex;align-items:center;gap:5px;vertical-align:middle;font-size:12px;line-height:22px;border-radius:var(--pill);background:var(--soft);padding:0 9px;white-space:nowrap;color:var(--ink);font-weight:400}\n.tag svg{width:12px;height:12px;color:inherit}\n.tag.ask,.tag.new{color:var(--ask);background:var(--ask-bg)}\n.node .handed{min-width:0}\n.node .handed span{overflow:hidden;text-overflow:ellipsis}\n.tag.handed{color:var(--call);background:color-mix(in srgb,var(--call) 9%,var(--soft))}\n.tag.ver{color:var(--back)}\n.plus{width:24px;height:24px;border-radius:var(--pill);padding:0;text-align:center;font-size:17px;line-height:22px;color:var(--dim)}\n.plus:hover,.plus.on{background:var(--ink);color:var(--card)}\n.lbl{position:absolute;font-size:12px;line-height:16px;max-width:104px;padding:4px 9px;border-radius:var(--pill);color:var(--ink);background:var(--card);overflow-wrap:anywhere}\n.lbl.l,.branch.returning .tag,.inline-result.l{color:var(--back);background:color-mix(in srgb,var(--back) 12%,var(--soft))}\n.lbl.r,.lbl.m,.branch:not(.returning) .tag:not(.ask),.inline-result.m{background:color-mix(in srgb,var(--ok) 12%,var(--soft));color:var(--ok)}\n.lbl.l{text-align:center;transform:translateX(-50%);width:max-content}\n.lbl.r,.lbl.m{width:max-content;transform:translateY(-50%)}\n.node .inline-result{background:transparent;font-size:12px;line-height:18px;overflow-wrap:anywhere;max-width:100%}\n.plus{opacity:0}\n.draw:hover .plus,.plus:focus,.plus.on{opacity:1}\n@media(hover:none){.plus{opacity:1}}\n.lbl.warn{color:var(--warn);font-style:italic}\n.side{width:360px;flex:none;border-left:1px solid var(--line);background:var(--card);overflow:auto;padding:0 16px 20px}.side[hidden]{display:none}.phead{position:sticky;top:0;background:var(--card);padding:12px 0 8px;border-bottom:1px solid var(--line);z-index:2}.phead .wrap{margin-top:4px}\n.sec{border-top:1px solid var(--line);padding:10px 0}.field{display:block;padding:9px 0 4px}.field.gone{display:none}.lab{font-size:12.5px;color:var(--dim);margin-bottom:4px;display:block}.lab.gap{margin-top:12px}\n.bad{color:var(--warn);font-size:12.5px;margin:2px 0}.bad:empty{display:none}.block{display:block}.skill{border:1px solid var(--line);border-radius:var(--control);padding:4px 6px 6px 10px;margin:5px 0}.tag.prob{background:var(--warn);border-color:var(--warn);color:var(--card);font-weight:700}.inside{margin-left:22px}.state:empty{display:none}.dialog ul{margin:0;padding-left:20px}.item .grow{padding:3px 0}\ninput:not([type=checkbox],[type=radio]),textarea{font:inherit;width:100%;color:var(--ink);background:var(--bg);border:1px solid var(--edge);border-radius:var(--control);padding:7px 9px;min-height:34px;resize:vertical}input.mini{flex:1;width:auto;min-width:90px}\n.res{margin:5px 0}.res select{max-width:190px}.warnrow{background:var(--warn-bg);color:var(--ink);border-left:3px solid var(--warn);padding:6px 8px;border-radius:var(--control)}.chip{border:1px solid var(--line);background:var(--soft);border-radius:var(--control);padding-left:9px;font-size:13px}.item{border:1px solid var(--line);border-radius:var(--control);padding:3px 4px 3px 10px;margin:4px 0}\n.radio{display:flex;flex-direction:column;gap:4px;margin:8px 0}.check{display:flex;gap:8px;align-items:center;cursor:pointer}.check.two{align-items:flex-start;margin:8px 0}.check.two .dim{display:block}.said{font-size:13px}.said #said{background:var(--soft);border-left:3px solid var(--call);padding:7px 9px;border-radius:var(--control)}\nfooter{padding:12px;flex:none}\n.comparison{white-space:pre-wrap;overflow-wrap:anywhere}\n.barrow{gap:12px;min-height:34px}\n.barrow .dim,.dot{font-size:14px;color:var(--dim)}\n.barrow [data-act=changes]{background:none;color:var(--ask);border:0;padding:0}\n.barrow .pri,.compose .pri{font-weight:600;border-radius:var(--control);padding:4px 10px}\n.barrow .pri:disabled{border-color:var(--edge);background:var(--card)}footer:empty{display:none}.drawer{max-height:190px;overflow:auto;margin-bottom:8px}.drawer .row{padding:4px 0}.drawer .warnrow{padding:6px 8px}.why{max-width:420px;overflow:hidden;text-overflow:ellipsis}\n.fbcol{width:270px;flex:none;border-left:1px solid var(--line);background:var(--host);padding:12px;overflow:auto}.fbcol:empty{display:none}.fb{display:flex;flex-direction:column;align-items:flex-start;gap:4px;width:100%;background:var(--card);border:1px solid var(--line);border-radius:var(--box);padding:9px;margin-top:8px}.fb[data-act=noop]{cursor:default}.compose{margin-top:16px;display:grid;gap:8px}\n.compose .pri{justify-self:start}\n.step-panel>.compose{margin:20px 20px 0}\n@media(min-width:760px){.fbcol>.compose{margin-inline:8px}}\n.empty{text-align:center;padding-top:150px}.veil{position:fixed;inset:0;background:var(--veil);display:grid;place-items:center;z-index:20;padding:16px}.dialog{background:var(--card);border-radius:var(--large);padding:20px;width:min(640px,100%);max-height:88vh;display:flex;flex-direction:column;gap:8px;align-items:flex-start}.dialog .row{flex-wrap:wrap}pre{margin:0;width:100%;overflow:auto;background:var(--bg);border:1px solid var(--line);border-radius:var(--box);padding:12px;font:12.5px/1.5 ui-monospace,Menlo,monospace;white-space:pre-wrap}\n#toast span{position:fixed;left:50%;bottom:calc(var(--foot,58px) + 14px);transform:translateX(-50%);background:var(--ink);color:var(--card);border-radius:var(--box);padding:9px 16px;z-index:30;max-width:90vw}\n.sheet{position:fixed;inset:0;background:var(--card);z-index:15;padding:16px}.wide{display:flex;width:100%;border:0;border-bottom:1px solid var(--line);border-radius:var(--control);min-height:52px;text-align:left;align-items:center}\n@media(max-width:759px){.btn,.btn.s,select,input:not([type=checkbox],[type=radio]){min-height:44px}.btn.x{min-width:44px;min-height:44px}.check,.radio label{min-height:44px;align-items:center;display:flex;gap:8px}.sample{font-size:11px;flex-wrap:nowrap;overflow-x:auto}.sample .btn{min-height:44px;font-size:12px}.host{display:none}header{padding:7px 10px}header select{flex:1 1 0;min-width:0;padding-left:8px;font-weight:650}.state{padding:7px 12px}.plus{width:44px;height:44px;line-height:40px}header .sp{display:none}\n.mid{position:relative}.fbcol{display:none;position:fixed;inset:0;width:100%;z-index:12}.fbon .fbcol{display:block}.why{flex-basis:100%;order:9}footer{padding:8px 10px}.barrow .btn{padding:6px 9px;font-size:13px}}\n\n.btn{white-space:nowrap}.side fieldset{min-width:0}.sec .row.wrap select{max-width:100%}\n\n.fbcol[hidden]{display:none}.main,.mid{min-width:0}.draw{max-width:none;flex:none}.cv{overflow:auto;overscroll-behavior:contain}.compose label{display:grid;gap:8px;min-width:0;overflow-wrap:anywhere}\n\n.side .field+.sec{margin-top:8px}.side>.field+.btn{margin-top:8px}\n.skill-picker{margin:8px 0}.skill-picker [role=listbox]{max-height:220px;overflow:auto;border:1px solid var(--edge);border-radius:var(--control);background:var(--card);padding:3px}.skill-picker [role=option]{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 8px;align-items:baseline;width:100%;min-height:40px;padding:7px 8px;border:0;border-radius:var(--control);background:var(--card);color:var(--ink);font:inherit;text-align:left;cursor:pointer}.skill-picker [role=option]:hover,.skill-picker [aria-selected=true]{background:var(--soft)}.skill-picker strong{overflow-wrap:anywhere}.skill-picker small,.skill-description{color:var(--dim)}.skill-description{grid-column:1/-1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.skill-picker>.btn,.skill-import label{display:block;margin-top:8px}.skill-note{color:var(--dim);font-size:12.5px}.skill-import{padding:8px 0}.skill-import textarea,.skill-import input{display:block}\n\n.retry-fields{display:flex;flex-wrap:wrap;gap:0 12px;align-items:flex-end}.retry-fields>.field:first-child{flex:1 1 5.5em}.retry-fields>.field:last-child{flex:2 1 11em}.retry-fields select{width:100%}\n\n.skill-picker .skill-group{padding:7px 8px 2px;margin:0}\n\n.cv:has(.flows){padding:0}\n.flows{position:relative;margin:16px 12px}\n.fcol{display:flex;flex-direction:column;gap:16px}\n.flows:not(.mapped) .fcol{margin-bottom:16px}\n.fbox{position:relative;display:grid;grid-template-columns:minmax(0,1fr);border:1px solid var(--line);border-radius:var(--box);background:var(--card);padding:6px}\n.fbox>.tags{position:absolute;top:-14px;right:10px}\n.fbox h2{grid-row:1}\n.fcard,.fstep,.hand{display:flex;align-items:center;gap:8px;width:100%;min-height:44px;border:0;border-radius:var(--control);background:var(--card);line-height:20px}\n.fcard{justify-content:space-between;font-size:14.5px;font-weight:650;padding:7px 8px}\n.fname,.full,.missing{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\n.fstep{padding:7px 10px;margin-top:5px;border:1px solid var(--line)}\n.fstep .num{font-size:12px;color:var(--dim);min-width:12px}\n.fstep.asks{background:var(--ask-bg);border-color:var(--ask)}\n.fstep .ask{color:var(--ask);font-size:12px;margin-left:auto;white-space:nowrap}\n.fstep.call{border-left:4px solid var(--call)}\n.fcard:hover,.fstep:hover,.hand:hover{background:var(--soft)}\n.hand,.incoming,.missing{font-size:12.5px;color:var(--call);padding:4px 10px 4px 32px}\n.incoming,.missing{color:var(--dim);overflow-wrap:anywhere;padding-bottom:6px}\n.flows svg,.short,.mapped .full,.mapped .incoming{display:none}\n.flows.mapped{width:max-content;display:flex;margin:26px auto;padding-top:var(--over)}\n.mapped .fcol{width:236px;gap:32px;margin-right:var(--gutter)}\n.mapped .fcard,.mapped .fstep{min-height:36px}\n.mapped .fcard{min-height:34px}\n.flows:not(.mapped) .hand{grid-row:var(--row)}\n.mapped .hand{position:absolute;left:calc(100% + 1px);width:max-content;min-height:0;transform:translateY(-50%);font-size:11.5px;line-height:18px;padding:2px 6px;border-radius:var(--pill);border:1px solid var(--call);z-index:2;white-space:nowrap}\n.mapped .hand.reverse{left:auto;right:calc(100% + 1px)}\n.mapped .hand::before{content:"";position:absolute;right:100%;width:8px;height:1.6px;background:var(--call)}\n.mapped .hand.reverse::before{right:auto;left:100%}\n.mapped .short{display:block}\n.flows.mapped svg{display:block;position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1}\n.flows marker path{fill:var(--call)}\n.halo path{stroke:var(--bg);stroke-width:9}\n.routes path{stroke:var(--call);stroke-width:1.6;marker-end:url(#handoff)}\n.routes path.hot{stroke-width:3}\n.mapped .fstep{position:relative;z-index:2}\n.hits path{pointer-events:stroke;stroke:transparent;stroke-width:12}\n.hits path:focus{outline:none}\n.tracing .routes path:not(.hot){opacity:.2}\n.tracing :is(.fcard,.fstep,.hand,.tag):not(.hot){color:var(--dim);border-color:var(--line);background:var(--soft)}\n.tracing .fstep:not(.hot) .ask{color:var(--dim)}\n.tracing .hand:not(.hot)::before{opacity:.2}\n.tracing .fstep.hot,.tracing .hand.hot{box-shadow:0 0 0 2px var(--call)}\n.tracing .hand.hot{background:var(--call);color:var(--card)}\n.tracing .hand.hot::before{height:3px}\n@media(prefers-reduced-motion:no-preference){\n  .routes path{transition:opacity .12s,stroke-width .12s}\n}\n\n.tracks svg:has(>path.lit)>path:not(.lit){opacity:.28}\n.draw:has(svg>path.lit) .lbl:not(.lit){opacity:.4}\n.draw .lbl.lit{font-weight:650}\n.draw svg>path.lit{stroke:var(--ink);stroke-width:4;stroke-dasharray:none}\n.draw svg>path.lit.back{stroke:var(--back)}\n\n[hidden],.cv.covered{display:none!important}\n.grip{width:var(--gap);cursor:col-resize;touch-action:none;flex:none;position:relative}\n.grip::before{content:"";position:absolute;top:45%;height:10%;left:5px;width:2px;background:var(--line);border-radius:var(--control)}\n.grip:hover::before,.grip:focus::before{background:var(--focus)}\n.stacked .side,.stacked .reader{position:absolute;inset:0;width:100%!important;z-index:5;margin:0}\n.stacked .reader{z-index:6}\n.stacked .side[inert],.stacked .cv[inert]{visibility:hidden}\n.step-panel{padding:0;overflow-wrap:anywhere;scroll-padding-top:var(--head-height,var(--heading));scrollbar-width:none;container-type:inline-size}\n.step-panel .phead{padding:0 20px;border-bottom:1px solid var(--line)}\n.step-title,.reader-title{height:var(--heading);gap:10px}\n.step-title h2{font-size:18px;line-height:26px;font-weight:600;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}\n.step-title small{flex:none}\n.phead>small,.stage-actions{padding-bottom:var(--gap)}\n.stage-actions{flex-wrap:wrap}\n.step-panel small,.reader small{display:block;color:var(--dim);font-size:12px;line-height:17px;font-weight:400}\n.step-icon{width:15px;height:15px;flex:none;color:var(--dim);vertical-align:-2px}\n.step-icon path{stroke:currentColor;stroke-width:2}\n.icon-hand{color:var(--ask)}\n.part,.text-action{font:inherit;background:transparent;color:inherit;cursor:pointer;border:0;padding:0;text-align:left;border-radius:var(--control);overflow-wrap:anywhere}\n.part[aria-invalid=true]{color:var(--warn)}\n.part:disabled{opacity:.6;cursor:not-allowed}\n.part:enabled:hover:not([aria-expanded=true]),.text-action:enabled:hover{background:var(--soft)}\n.icon-button{width:28px;height:28px;display:grid;place-items:center;flex:none}\n.step-menu,.part-card{background:var(--card);border:1px solid var(--edge);box-shadow:0 10px 30px var(--shadow);padding:var(--gap)}\n.step-menu{display:grid;position:absolute;top:46px;right:32px;border-radius:var(--box);z-index:3}\n.step-menu button{padding:7px 12px}\n.panel-body{padding:20px;--space:26px;--leg:26px;--row:var(--gap)}\n.phase+.phase{padding-top:var(--space);position:relative}\n.branches{display:flex;justify-content:center;gap:10px;flex-wrap:wrap}\n.branch{flex:1 1 80px;min-width:0;max-width:240px;display:flex;align-items:center;flex-direction:column;position:relative;gap:var(--gap);padding-bottom:var(--leg)}\n.exits .branch{padding:var(--leg) 0 0}\n.branch::before,.phase+.phase::before{content:"";position:absolute;left:50%;top:0;height:100%;border-left:1.5px solid var(--wire)}\n.phase+.phase::before{height:var(--space)}\n.branch::after,.phase+.phase::after{content:"";position:absolute;left:calc(50% - 5px);bottom:1px;border:6px solid transparent;border-top:11px solid var(--wire);border-bottom:0}\n.phase+.phase::after{bottom:auto;top:calc(var(--space) - 11px)}\n.exits .branch::after{display:none}\n.returning::before{border-left:2px dashed var(--back)}\n.returning::after{border-top-color:var(--back)}\n.stop{display:flex;align-items:center;gap:6px;justify-content:center;text-align:center;position:relative;width:100%;min-height:44px;padding:11px var(--gap);font-weight:500;background:var(--surface);border:1px solid transparent;border-radius:var(--box);overflow-wrap:anywhere;margin-top:auto}\n.stop.predecessor{flex-direction:column;gap:0}\n.branches:not(.exits) .stop{margin:0 0 auto}\n.exits .stop{margin-top:auto}\n.exits .branch{gap:26px}\n.exits .stop::before{content:"";position:absolute;top:-13px;left:calc(50% - 6px);border:6px solid transparent;border-top:11px solid var(--wire);border-bottom:0}\n.returning .stop::before{border-top-color:var(--back)}\n.branch .tag,.step-title .tag{font-size:12px;line-height:16px;border-radius:var(--pill);padding:4px 9px;white-space:normal;max-width:100%;overflow-wrap:anywhere;position:relative}\n.branch button.tag{border:1px solid transparent;text-align:center}\n.branch button.tag:hover:not([aria-expanded=true]){border-color:currentColor}\n.lbl.wrapped,.tag.wrapped{border-radius:11px}\n.branch .tag .step-icon{color:inherit}\n.branch .icon-undo-2{color:var(--back)}\n.surface,.phase>.step-line{border-radius:var(--box);background:var(--surface)}\n.topic,.hint,.coverage{display:flex;gap:7px;align-items:center;color:var(--dim)}\n.topic{font-size:13px;font-weight:500;line-height:18px}\n.topic svg{width:14px;height:14px}\n.hint{margin-left:auto;font-weight:400;font-size:12px;gap:4px}\n.step-panel .coverage{display:flex;margin-top:18px}\n.step-panel .piece,.step-line{width:100%;padding:var(--row) var(--gap);display:block;border:1px solid transparent;border-radius:var(--box);position:relative}\n.surface>:is(.piece,.step-line)+:is(.piece,.step-line)::before{content:"";position:absolute;top:-2px;left:var(--gap);right:var(--gap);height:1px;background:var(--line)}\n.step-panel :is(.piece,.step-line,.stop):enabled:hover:not([aria-expanded=true]){border-color:var(--edge);background:var(--surface)}\n.step-panel :is(.piece,.step-line)[aria-expanded=true]{border-color:var(--focus);background:var(--highlight)}\n.step-panel [aria-expanded=true]:is(.tag,.add-part){outline:2px solid var(--focus);outline-offset:2px}\n.piece[aria-expanded=true] .topic{color:var(--ink)}\n.excerpt,.handoff{margin-top:6px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}\n.handoff{display:block}\n.step-panel .also{margin-top:6px}\ncode{font:12.5px/18px ui-monospace,Menlo,monospace;background:color-mix(in srgb,var(--ink) 9%,transparent);padding:1px 4px;border-radius:var(--control)}\n.step-line{display:flex;gap:10px;align-items:flex-start}\n.step-line>.step-icon{margin-top:3px}\n.step-line small{margin-top:3px}\n.step-adds{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px;justify-content:center}\n.surface .step-adds{padding:0 var(--gap) var(--gap);margin:0;justify-content:start}\n.add-part,.stage-actions .btn,.btn.remove{display:flex;align-items:center;gap:6px;min-height:28px;border:1px solid var(--line);padding:0 10px;border-radius:var(--control);font-size:14px;font-weight:500;white-space:normal}\n.part-card{position:fixed;z-index:10;width:min(340px,100cqw - 24px);max-height:calc(100vh - 160px);overflow:auto;border-radius:var(--large)}\n.part-card fieldset{min-width:0;margin:0;border:0;padding:0;font-size:14px}\n.part-card fieldset>:is(label,select,.btn,small){margin-top:12px}\n.part-card #result{margin-top:4px}\n.part-card label.row{display:grid;grid-template-columns:88px minmax(0,1fr)}\n.part-card label:has([data-rounds]){grid-template-columns:88px auto 1fr}\n.part-card .row select{flex:1;min-width:0}\n.part-card select,.part-card input:not([type=checkbox],[type=radio]){max-width:100%;min-height:34px;padding:4px 8px;background:var(--bg)}\n.part-card input[data-rounds]:not([type=checkbox]){width:72px}\ninput{accent-color:var(--focus)}\n.text-action{font-size:14px;text-decoration:underline;text-underline-offset:3px;min-height:24px}\n.text-action.remove:not(:disabled){color:var(--ask);text-decoration:none}\n.call-help{color:var(--dim);font-size:12px;line-height:17px}\n.step-undo{margin:0 var(--gap) var(--gap);scroll-margin-block:var(--gap);display:flex;align-items:center;justify-content:space-between;padding:var(--gap);background:var(--soft);border:1px solid var(--edge);border-radius:var(--box)}\n.skill-search{position:relative}\n.skill-search svg{position:absolute;top:50%;left:8px;transform:translateY(-50%);color:var(--dim)}\n.skill-search #skill{padding-left:32px}\n.step-panel .skill-picker{margin-bottom:0}\n.step-panel .skill-group{padding:2px 0;font-size:12px}\n.step-panel .skill-picker [role=option]{gap:0 8px;padding:4px 2px}\n.step-panel .skill-description{font-size:13px}\n.step-panel .skill-picker [role=listbox]{border:0;padding:0}\n.step-panel .skill-picker strong{font-weight:500}\n.reader{display:flex;flex-direction:column;min-width:0;flex:0 0 var(--text-width);margin-left:var(--gap);background:var(--card);border:1px solid var(--focus);border-radius:var(--large);overflow:hidden;container-type:inline-size}\n.covered+.reader{margin:0;flex:1}\n.reader-title{padding:0 20px;flex:none;border-bottom:1px solid var(--line)}\n.reader-title h3{display:flex;gap:8px;align-items:center;font-size:16px;line-height:20px;overflow-wrap:anywhere}\n.reader-title .btn span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}\n.reader-title>.btn{max-width:32%;min-width:0}\n.reader [data-tools]{margin-left:auto}\n.subsections,.neighbours{display:flex;gap:4px;flex-wrap:wrap;padding:10px 16px;border-bottom:1px solid var(--line);flex:none;color:var(--dim)}\n.subsections{max-height:24%;overflow:auto}\n.subsections button{padding:3px 10px}\n.subsections [aria-current=true],.mini-flow [aria-current=true]{background:var(--highlight);color:var(--ink)}\n.neighbours{justify-content:space-between;padding:var(--gap) 20px;border:0;border-top:1px solid var(--line);flex-wrap:nowrap}\n.neighbours b{color:var(--ink);font-weight:500}\n.reading{flex:1;position:relative;overflow:auto;overflow-wrap:anywhere;padding:20px}\n.reader article{max-width:820px;outline:0}\n.reader article>.row{margin:22px 0 8px}\n.reader article h3{font-size:15px}\n.reader .prose,.reader textarea{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;font-size:15px;line-height:26px}\n.prose[data-act]{cursor:text}\n.reader textarea{display:block;min-height:150px;overflow:hidden;resize:none;padding:14px 16px;margin-bottom:8px}\n.reader textarea:focus{border-color:var(--focus);outline:none}\n.connector,.outline{position:fixed;pointer-events:none;z-index:7}\n.connector{background:var(--focus);height:2px}\n.connector::before{content:"";position:absolute;left:-5px;top:-4px;width:10px;height:10px;border-radius:var(--pill);background:var(--focus)}\n.outline{background:var(--highlight);border:1px solid var(--focus);border-radius:var(--large)}\n.mini-flow{display:none}\n@container (max-width:540px){\n  .reader-title{padding:0 var(--gap);gap:6px}\n  .reader-title [data-tools] .btn{padding:0 6px}\n  .reader-title [data-tools] span{display:none}\n  .reader-title .tag{white-space:normal;line-height:16px;padding:4px 9px}\n}\n@media(max-height:1050px) and (min-width:760px){\n  .excerpt{-webkit-line-clamp:1}\n  .panel-body{padding:12px 20px;--row:10px;--space:18px;--leg:19px}\n  .stop{min-height:36px;padding-block:7px}\n  .branch{gap:5px}\n  .exits .branch{gap:19px}\n  .step-panel:has(.stage-actions) .panel-body{--row:9px}\n}\n@media(max-width:759px){\n  header>.row{gap:6px}\n  header #flow{background:transparent;border-color:transparent;padding-inline:2px;font-size:14px;font-weight:500}\n  header [data-act=more]{justify-content:center;padding:0}\n  header .sheet{display:flex;flex-direction:column;gap:var(--gap)}\n  header .btn,.reader .btn,.reader button,.step-menu button,.btn,.barrow .btn,.side .btn,.step-panel .check,.side .part,.side label.check,.side [role=option],.flow-actions button,.step-panel select,.step-panel input:not([type=checkbox],[type=radio]),.node [data-act=cards]{min-height:44px;min-width:44px}\n  .side select{height:44px}\n  .side .icon-button{height:44px;width:44px}\n  .step-panel .phead{padding:0 var(--gap)}\n  .step-title{gap:5px}\n  .panel-body,.fbcol{padding:16px}\n  .fbcol{border-left:0}\n  .barrow,.barrow .dim{font-size:12px;gap:5px}\n  .barrow .btn{white-space:normal}\n  .filename{display:none}\n  .part-card .row{flex-wrap:wrap}\n  .part-card .row select{min-width:0}\n  .step-menu{right:14px}\n  .step-adds{gap:6px}\n  .step-adds .add-part{padding:0 8px}\n  .mini-flow{display:flex;flex:none;padding:8px var(--gap);border-bottom:1px solid var(--line);justify-content:space-between;background:linear-gradient(var(--wire),var(--wire)) center 24px / 80% 1px no-repeat}\n  .mini-flow button{display:grid;place-items:center;text-align:center;width:19%;font-size:11px;line-height:16px;color:var(--dim);background:var(--card)}\n  .mini-flow [aria-current=true]{color:var(--focus);background:var(--highlight)}\n  .neighbours{padding:4px var(--gap)}\n}\n@container (max-width:300px){\n  .step-title{gap:3px}\n  .step-title .tag{padding:2px 4px;flex:none}\n  .step-title small{font-size:11px}\n}\n@media(max-width:759px) and (max-height:500px){\n  .main:has(.reading-text) header{display:none}\n  .mini-flow{padding-block:0}\n  .reading{padding:var(--gap)}\n  .neighbours{padding-block:0}\n}\n';

// workflow-core/editor/canvas.mjs
function canvas({ flow, phone, innerWidth, locked, stepName, T, esc: esc2, S, host, issues, flag, titleOf }) {
  const w = flow(), edit2 = !locked(), n = w.steps.length;
  const compact = phone(), W = compact ? Math.max(96, Math.min(342, innerWidth - 24)) : 288;
  const word = (s, name2) => resultWord(name2, T, s.displayResults ?? s.results);
  const active = S.panel?.t === "step" && S.panel;
  const matches = (s, r) => active?.s === s.id && active.part === "route:" + r.name;
  const resultText = (s, r) => `${word(s, r.name)} → ${stepName(r.to)}`;
  const idx = (id) => id === w.endId ? n : w.steps.findIndex((s) => s.id === id);
  const inside = (s, i) => compact ? s.results.filter((r) => idx(r.to) !== i + 1) : [];
  const heights = w.steps.map((s, i) => 70 + (compact && s.cards ? 22 : 0) + inside(s, i).reduce((h, r) => h + 4 + 18 * Math.ceil(resultText(s, r).length * 12 / (W - 26)), 0));
  const gaps = w.steps.map((s, i) => {
    const forward = s.results.filter((r) => idx(r.to) === i + 1).map((r) => word(s, r.name)).join(", ");
    return Math.max(compact ? 86 : 68, 32 + 16 * Math.ceil(forward.length * 7 / (W / 2 - 32)));
  });
  const positions = [26];
  heights.forEach((h, i) => positions.push(positions[i] + h + gaps[i]));
  const y = (i) => positions[i], end = y(n);
  const jumps = [];
  if (!phone()) w.steps.forEach((s, i) => s.results.forEach((r) => {
    const j = idx(r.to);
    if (j >= 0 && j !== i + 1) jumps.push({ i, j, name: word(s, r.name), lit: matches(s, r), side: j > i ? 1 : -1 });
  }));
  const L = [], lane = (side) => {
    const placed = [];
    jumps.filter((q2) => q2.side === side).sort((a, b) => Math.abs(a.j - a.i) - Math.abs(b.j - b.i)).forEach((q2) => {
      let k = 0;
      while (placed.some((p) => p.k === k && Math.min(p.i, p.j) <= Math.max(q2.i, q2.j) && Math.max(p.i, p.j) >= Math.min(q2.i, q2.j))) k++;
      q2.k = k;
      placed.push(q2);
    });
    return placed.length ? Math.max(...placed.map((p) => p.k)) + 1 : 0;
  };
  const left = lane(-1), right = lane(1), LW = 66;
  const x = left ? 46 + (left - 1) * LW + 64 : 0, cx = x + W / 2;
  const total = x + W + (right ? 156 + (right - 1) * LW : 0);
  const line = (d, c = "", lit = false) => L.push(`<path d="${d}" class="${c}${lit ? " lit" : ""}" marker-end="url(#ar${c})"/>`);
  line(`M${cx} 0V${y(0) - 4}`);
  w.steps.forEach((s, i) => {
    const forward = s.results.filter((r) => idx(r.to) === i + 1);
    const direct = !s.results.length || forward.length;
    const lit = forward.some((r) => matches(s, r)) || !s.results.length && active?.s === s.id && active.part === "done";
    if (direct || edit2) line(`M${cx} ${y(i) + heights[i]}V${y(i + 1) - 4}`, direct ? "" : "faint", lit);
  });
  let out = "";
  jumps.forEach((q2, m) => {
    const a = y(q2.i) + (q2.side < 0 ? 35 : 24 + q2.k * 9 % 18), b = q2.j === n ? end + 22 : y(q2.j) + 42 - q2.k * 16 % 36;
    const px = q2.side < 0 ? x - 46 - q2.k * LW : x + W + 28 + q2.k * LW, ex = q2.side < 0 ? x : x + W;
    line(`M${ex} ${a}H${px}V${b}H${ex + (q2.side < 0 ? -4 : 4)}`, q2.side < 0 ? "back" : "", q2.lit);
    const mid = (a + b) / 2 - 8, to = q2.j === n ? T("End") : w.steps[q2.j].title;
    out += `<div class="lbl ${q2.side < 0 ? "l" : "r"}${q2.lit ? " lit" : ""}" data-dc-id="line-${m}" title="${esc2(q2.name)} → ${esc2(to)}" style="top:${mid}px;${q2.side < 0 ? `left:${px}px` : `left:${px + 6}px`}">${esc2(q2.name)}</div>`;
  });
  const bad = issues;
  const tags = (s) => {
    const t = bad.some((b) => b.s === s.id) ? [`<span class="tag prob" title="${T("Problem")}" aria-label="${T("Problem")}">!</span>`] : [], c = s.feedbackCount, d = s.difference, f = flag(s.id);
    if (host.runs && s.cards) t.push(`<span class="tag" data-act="cards" data-arg="${esc2(s.id)}">${T(s.cards === 1 ? "{0} card" : "{0} cards", s.cards)}</span>`);
    if (s.blocked) t.push(`<span class="tag prob">${T("Blocked")} ${s.blocked}</span>`);
    if (host.feedback && c) t.push(`<span class="tag">${c} comment${c > 1 ? "s" : ""}</span>`);
    if (d && d.kind !== "gone" && !f) t.push(`<span class="tag ver">${d.kind === "new" ? "New" : "Changed"}</span>`);
    if (s.if) t.push('<span class="tag">' + T("Only under a condition") + "</span>");
    if (s.call) {
      const name2 = esc2(titleOf(s.call.to));
      t.push(`<span class="tag handed" title="${name2}">${icon("workflow")}<span>${name2}</span></span>`);
    }
    if (s.ask) t.push(`<span class="tag ask">${icon("hand")}${T("Gate")}</span>`);
    if (f) t.unshift(`<span class="tag new">${T(f)}</span>`);
    return t.length ? `<span class="tags">${t.join("")}</span>` : "";
  };
  const on = (t, s) => S.panel && S.panel.t === t && S.panel.s === s ? " on" : "";
  const sources = esc2(cardSources(w, titleOf, T));
  const start = `<button class="pill${on("start")}" data-dc-id="start" data-act="start" title="${sources}" style="left:${x}px;width:${W}px"><b>${T("Start")}</b> <span class="dim">${sources}</span></button>`;
  w.steps.forEach((s, i) => {
    const H = heights[i];
    const caption = (s.excerpt || (s.filler ? "" : T("Nothing says how it is done."))).replace(/[`*#]/g, "").replace(/\s+/g, " ");
    const labels = inside(s, i).map((r) => `<span class="inline-result ${idx(r.to) <= i ? "l" : "m"}${matches(s, r) ? " lit" : ""}">${esc2(resultText(s, r))}</span>`).join("");
    out += `<button title="${esc2(s.title)}" class="node${on("step", s.id)}${s.call ? " call" : ""}${s.ask ? " asks" : ""}${bad.some((b) => b.s === s.id) ? " flawed" : ""}" data-dc-id="step-${esc2(s.id)}" data-act="step" data-arg="${esc2(s.id)}" style="left:${x}px;top:${y(i)}px;width:${W}px;height:${H}px"><span class="node-head"><b>${esc2(s.title.trim() || T("Unnamed step"))}</b>${tags(s)}</span><span class="dim">${esc2(caption)}</span>${labels}</button>`;
    const here = s.results.filter((r) => idx(r.to) === i + 1), un = i + 1 < n && !w.steps.some((source) => source.results.some((r) => r.to === w.steps[i + 1].id)) && !!s.results.length;
    const G = gaps[i];
    if (edit2) out += `<button class="plus${S.panel && S.panel.t === "add" && S.panel.after === s.id ? " on" : ""}" data-dc-id="plus-${esc2(s.id)}" data-act="plus" data-arg="${esc2(s.id)}" aria-label="${esc2(T("Add a step after {0}", s.title))}" style="left:${compact ? cx - 56 : cx - 12}px;top:${y(i) + H + G / 2 - (compact ? 22 : 12)}px">+</button>`;
    if (here.length || un) {
      const label = un ? T("no result leads here yet") : esc2(here.map((r) => word(s, r.name)).join(", "));
      out += `<div class="lbl m${here.some((r) => matches(s, r)) ? " lit" : ""}${un ? " warn" : ""}" style="left:${cx + 16}px;top:${y(i) + H + G / 2}px;max-width:${W / 2 - 16}px">${label}</div>`;
    }
  });
  const endResults = esc2(w.results.map((name2) => resultWord(name2, T, w.results)).join(", "));
  out += `<button title="${endResults}" class="pill end${on("end")}" data-dc-id="end" data-act="end" style="left:${x}px;top:${end}px;width:${W}px"><b>${T("End")}</b> <span class="dim">${endResults}</span></button>`;
  const mk = (c) => `<marker id="ar${c}" class="${c}" markerUnits="userSpaceOnUse" markerWidth="11" markerHeight="11" viewBox="0 0 8 8" refX="6" refY="4" orient="auto"><path d="M0 0L8 4L0 8z"/></marker>`;
  return `<div class="draw" data-center="${cx}" data-right="${total - cx + (compact || right ? 0 : 16)}" style="width:${total}px">${start}<div class="tracks" style="height:${end + 76}px"><svg width="${total}" height="${end + 70}" aria-hidden="true"><defs>${mk("")}${mk("back")}${mk("faint")}</defs>${L.join("")}</svg>${out}</div></div>`;
}

// workflow-core/editor/screen.mjs
var esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
var options = (items, current) => items.map(([key, label]) => `<option value="${esc(key)}" ${key === current ? "selected" : ""}>${esc(label)}</option>`).join("");
var button = (act, label, arg = "", disabled = false, style = "") => `<button class="btn ${style}" data-act="${act}" data-arg="${esc(arg)}" ${disabled ? "disabled" : ""}>${esc(label)}</button>`;
var changeLabels = {
  title: "Name",
  what: "What it does",
  how: "How it is done",
  ask: "Gate: wait for your decision",
  call: "Hands to another workflow",
  results: "Where results go",
  from: "Who opens a card here",
  skills: "Skills",
  order: "Step order",
  purpose: "What it is for",
  description: "What it does",
  brings: "What a card must bring",
  inputs: "What a card must bring",
  on: "Who opens a card here",
  leaves: "What it leaves",
  outputs: "What it leaves",
  end: "How a card finishes",
  rounds: "Try again up to",
  "feedback-to": "When it goes wrong",
  "on-limit": "When it goes wrong",
  initial: "Start",
  terminal: "End",
  steps: "How it is done",
  defaults: "Workflow defaults",
  load: "Workflow settings"
};
var optionList = (values) => values.map((v) => [v, v]);
var printable2 = (value2) => JSON.stringify(value2, (_, v) => typeof v === "bigint" ? String(v) : v);
var equal = (a, b) => printable2(a) === printable2(b);
function mountWorkflowEditor(element, host) {
  const frame = element.ownerDocument.createElement("iframe");
  frame.title = /^zh/i.test(host.language) && host.kind === "paseo" ? ZH["Workflow editor"] : "Workflow editor";
  frame.setAttribute("sandbox", "allow-same-origin allow-scripts");
  frame.style.cssText = "width:100%;height:100%;border:0;display:block;flex:1";
  element.replaceChildren(frame);
  const doc = frame.contentDocument, win = frame.contentWindow;
  const policy = doc.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content = "script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
  doc.head.prepend(policy);
  const style = doc.createElement("style");
  style.textContent = editor_default;
  doc.head.append(style);
  doc.body.innerHTML = '<div class="app"><div class="body"><main class="main"><header></header><div class="state" role="status"></div><div class="mid"><div class="cv"></div><div class="reader" hidden></div><div class="connector" hidden></div><div class="grip" role="separator" aria-orientation="vertical" tabindex="0"></div><aside class="side"></aside></div><footer></footer></main><aside class="fbcol"></aside></div></div>';
  const $ = (q2) => doc.querySelector(q2);
  const editorWidth = () => frame.clientWidth || element.clientWidth;
  const phone = () => editorWidth() < 760;
  const zh = host.kind === "paseo" && /^zh/i.test(host.language);
  let pages, issues, flow, models, unreadable;
  const versionOf = (snapshot) => snapshot.versionNumber ?? (snapshot.version === host.snapshot.version ? host.versionNumber : void 0) ?? Number(snapshot.version);
  let versionNumber = versionOf(host.snapshot);
  const review = host.kind === "review";
  const T = (key, ...args) => {
    const word = review ? reviewWord(key, versionNumber) : key;
    return (zh ? ZH[word] ?? word : english(word, flow)).replace(/\{(\d+)\}/g, (_, i) => args[i]);
  };
  doc.documentElement.lang = zh ? "zh-Hant" : "en";
  const theme = win.matchMedia("(prefers-color-scheme: dark)");
  const color = () => {
    doc.documentElement.className = (host.kind === "review" ? "review " : "de ") + (theme.matches ? "dark" : "light");
  };
  color();
  theme.addEventListener("change", color);
  const layout = layers(doc);
  const grip = $(".grip"), sidePanel = $(".side");
  grip.setAttribute("aria-label", T("Stage panel width"));
  const storage = () => element.ownerDocument.defaultView.localStorage;
  const widthKey = "workflow.panel.width";
  let width = 460;
  try {
    width = Number(storage().getItem(widthKey)) || width;
  } catch {
  }
  function fitPanel(value2) {
    const max = layout.maxPanelWidth();
    const size = Math.max(320, Math.min(max, value2 ?? width));
    grip.hidden = sidePanel.hidden || phone() || max < 320;
    $(".mid").classList.toggle("stacked", phone() || max < 320);
    if (grip.hidden) {
      layout.fit();
      return;
    }
    sidePanel.style.width = size + "px";
    layout.fit();
    for (const [attr, n] of Object.entries({ min: 320, max, now: size })) grip.setAttribute("aria-value" + attr, n);
    if (value2 !== void 0) {
      width = size;
      try {
        storage().setItem(widthKey, String(size));
      } catch {
      }
    }
  }
  let start;
  grip.onpointerdown = (e) => {
    grip.setPointerCapture(e.pointerId);
    start = e.clientX + sidePanel.offsetWidth;
  };
  grip.onpointermove = (e) => {
    if (grip.hasPointerCapture(e.pointerId)) fitPanel(start - e.clientX);
  };
  grip.onkeydown = (e) => {
    const delta = { ArrowLeft: 16, ArrowRight: -16, Home: -Infinity, End: Infinity }[e.key];
    if (delta) {
      e.preventDefault();
      fitPanel(sidePanel.offsetWidth + delta);
    }
  };
  let removal;
  let confirmDiscard = false, stalePaths = [], saveError, unknownPaths = [];
  let base = host.snapshot, entries = [], workflow = host.initialWorkflow ?? Object.keys(base.pages)[0]?.split("/")[1], panel = null, drawer = "", busy = false, stale, uncertain = false, notice = "", destroyed = false, confirmUndo;
  const draftKey = (host.canEdit || host.onFeedback) && host.draftKey ? "de.workflow.draft.1." + host.kind + "." + host.draftKey : null;
  const placeKey = review && host.draftKey ? "de.workflow.place.1.review." + host.draftKey : null;
  function rememberPlace(version) {
    if (!placeKey) return;
    try {
      const storage2 = element.ownerDocument.defaultView.sessionStorage;
      const place2 = { version, workflow };
      if (panel?.t === "step") Object.assign(place2, { stage: panel.s, section: panel.wide?.key });
      else if (["workflow", "start", "end"].includes(panel?.t)) place2.panel = panel.t;
      storage2.setItem(placeKey, JSON.stringify(place2));
    } catch {
    }
  }
  function savedPlace() {
    if (!placeKey) return;
    try {
      const storage2 = element.ownerDocument.defaultView.sessionStorage;
      const value2 = storage2.getItem(placeKey);
      storage2.removeItem(placeKey);
      const place2 = JSON.parse(value2);
      if (place2?.version !== base.version) return;
      if (place2.workflow === null) return { workflow: null };
      const model = models[place2.workflow];
      if (model && (!place2.stage || model.allSteps.some((s) => s.id === place2.stage))) return place2;
    } catch {
    }
  }
  let offered, storedDraft, storageError = "", formDrafts = {};
  const formKey = (field2) => [workflow, panel?.s, field2].join("/");
  const formValue = (field2) => esc(formDrafts[formKey(field2)] ?? "");
  try {
    if (draftKey) {
      storedDraft = element.ownerDocument.defaultView.localStorage.getItem(draftKey);
      offered = JSON.parse(storedDraft);
    }
  } catch {
    storageError = "The local draft could not be read.";
  }
  const store = () => {
    if (!draftKey || offered) return;
    try {
      const storage2 = element.ownerDocument.defaultView.localStorage;
      if (entries.length || feedbackDraft || Object.keys(formDrafts).length) {
        const draft = JSON.stringify({ base, entries, feedbackDraft, formDrafts, workflow, panel, uncertain });
        storage2.setItem(draftKey, draft);
        storedDraft = draft;
      } else if (storedDraft) {
        if (storage2.getItem(draftKey) === storedDraft) storage2.removeItem(draftKey);
        storedDraft = null;
      }
      storageError = "";
    } catch {
      storageError = zh ? "無法保留本機草稿，請先不要關閉。" : "Local storage is unavailable. Keep this editor open.";
    }
  };
  let composer = false;
  let previous = host.previous, feedbackDraft, sending = false, changes = [], feedbackOpen = false, more = false;
  const comments = [...host.feedback ?? []];
  let catalog = { skills: [], complete: false }, loadingSkills = !!host.loadSkills, refreshPicker;
  const importedSkills = /* @__PURE__ */ new Map(), pickerStates = /* @__PURE__ */ new Map();
  function noteText(name2) {
    const note = skillNote(name2, catalog);
    return note === "Not found on this computer" ? T(note) + " · " + T("Checked this project, your own skills and installed plugins.") : note ? T(note) : "";
  }
  function skillMark(name2) {
    return '<div class="skill-note" data-skill-note="' + esc(name2) + '">' + esc(noteText(name2)) + "</div>";
  }
  const selectPlace = (f, s) => {
    if (!models[f] || s && !["@start", "@end", "@wf"].includes(s) && !models[f].allSteps.some((step) => step.id === s)) return false;
    workflow = f;
    panel = !s ? null : s.startsWith("@") ? { t: { "@wf": "workflow", "@start": "start", "@end": "end" }[s] } : { t: "step", s };
    feedbackOpen = false;
    render();
    return true;
  };
  const locked = () => !!offered || busy || !!stale || uncertain || !host.canEdit;
  const stepName = (id) => {
    if (id === flow?.endId) return T("End");
    const index = flow?.allSteps.findIndex((s) => s.id === id);
    const title = flow?.allSteps[index]?.title || id;
    return title === T("End") ? title + " · " + T("Step {0}", index + 1) : title;
  };
  const targets = (excluded) => [...(flow?.steps ?? []).filter((s) => s.id !== excluded).map((s) => [s.id, stepName(s.id)]), ...flow?.terminal ? [[flow.endId, T("End")]] : []];
  const flag = (id) => entries.some(({ actions }) => actions.some((a) => a.workflow === workflow && a.stage === id)) ? "Not saved yet" : "";
  const canMake = host.kind === "paseo" && host.canEdit;
  const workflowId = (title) => freeId(title, [...Object.keys(models), ...base.skipped ?? [], ...unreadable.map((f) => f.path.split("/")[1])], "workflow");
  function originalPages() {
    const initial = { ...base.pages };
    for (const e of entries) for (const a of e.actions) if (a.kind === "make") initial[pathOf2(a.workflow)] ??= null;
    return initial;
  }
  const draftValue = (key, fallback) => entries.findLast((e) => e.key === workflow + "/" + panel?.s + "/" + key)?.raw ?? fallback;
  const otherOptions = () => Object.entries(models).filter(([f]) => f !== workflow).map(([id, m]) => [id, m.title]);
  const destinations = () => [...otherOptions(), ...canMake ? [["+new", T("New workflow…")]] : []];
  const keptRoutes = /* @__PURE__ */ new Map();
  const returnPart = (step) => step.results.some((r) => r.key?.startsWith("return:")) ? "route:REJECTED" : "return";
  function derive() {
    keptRoutes.clear();
    changes = compareSnapshots(previous, base);
    pages = originalPages();
    for (const e of entries) {
      e.error = "";
      if (e.conflict) continue;
      try {
        Object.assign(pages, batch({ pages, actions: e.actions }, (action2, next) => keptRoutes.set(action2, next)).pages);
      } catch (err) {
        e.error = refusalText(err.kind, e.actions[err.index ?? 0], T);
        e.errorAction = err.index ?? 0;
      }
    }
    models = /* @__PURE__ */ Object.create(null);
    unreadable = [...base.unreadable ?? []];
    for (const [path, text] of Object.entries(pages)) {
      if (text == null) continue;
      const name2 = path.split("/")[1];
      try {
        models[name2] = workflowOf(pages, name2, host.runMarks?.[name2]);
      } catch {
        unreadable.push({ path, reason: "parse" });
      }
    }
    flow = models[workflow];
    issues = flow ? issuesFor(workflow, flow) : Object.entries(models).flatMap(([id, model]) => issuesFor(id, model));
  }
  function issuesFor(workflow2, flow2) {
    const issues2 = problems(pages, workflow2).map((p) => ({
      workflow: workflow2,
      s: p.stage,
      code: p.code,
      value: p.value,
      part: p.result ? "route:" + p.result : p.code === "section" ? "how" : ["rounds", "return-target"].includes(p.code) ? returnPart(flow2.allSteps.find((s) => s.id === p.stage)) : "link",
      field: p.result ? "[data-result]" : p.code === "section" ? "[data-field=how]" : p.code === "rounds" ? "[data-rounds]" : p.code === "return-target" ? "[data-back]" : "#step-link",
      text: T(issueWords(p.code), p.result ?? p.target ?? "")
    }));
    for (const s of flow2?.allSteps ?? []) {
      s.displayResults = [...s.results];
      if (s.wait) for (const name2 of models[s.calls]?.results ?? []) {
        if (!s.displayResults.some((r) => r.name === name2)) s.displayResults.push({ name: name2, answer: true });
      }
      s.roundsProblem = issues2.find((p) => p.s === s.id && p.code === "rounds");
      if (s["feedback-to"] && s.rounds == null && !s.roundsProblem) issues2.push({ workflow: workflow2, s: s.id, part: returnPart(s), field: "[data-rounds]", note: true, text: T("This return has no limit.") });
      for (const r of s.results) if (!r.to) issues2.push({ workflow: workflow2, s: s.id, part: "route:" + r.name, field: "[data-result]", text: T("No line says where “{0}” goes.", r.name) });
      s.difference = changes.find((c) => c.workflow === workflow2 && c.stage === s.id);
      s.feedbackCount = comments.filter((f) => f.workflow === workflow2 && f.version === base.version && f.stage === s.id).length;
    }
    return issues2;
  }
  let recovery;
  function writing(stage) {
    const entry = entries.find((e) => e.key === formKey("how"));
    const source = entry?.source ?? entry?.actions[0].text ?? stage.how;
    return { source, document: splitStandard(source), changes: entry?.edits ?? {} };
  }
  function changeText(key, value2, revert = false, typing = false) {
    const { source, document, changes: changes2 } = writing(flow.allSteps.find((s) => s.id === panel.s));
    const edits = { ...changes2 }, row = document.rows.find((r) => r.key === key);
    if (revert || row.value === value2) delete edits[key];
    else edits[key] = value2;
    const text = joinStandard(document, edits);
    panel.wide.edit = key;
    panel.wide.key = key;
    if (revert) recovery = { key, value: changes2[key], stage: formKey("how") };
    add(T("How"), [action("how", { text })], formKey("how"), typing, { source, edits, last: key }, revert);
  }
  function jumpText(key, origin) {
    const switching = !!panel.wide;
    const open = () => {
      panel.part = "";
      panel.wide = { key, focus: true };
      render();
      if (!origin && !phone()) layout.active()?.scrollIntoView({ block: "nearest" });
      layout.position();
    };
    if (!switching && origin) layout.change(() => $(".reader"), origin, open);
    else {
      open();
      if (switching) layout.swap($(".reading"));
    }
  }
  function backText() {
    const key = sectionFor(panel.wide.key);
    const row = () => $('.side [data-act=read][data-arg="' + key + '"]');
    layout.change(row, $(".reader"), () => {
      delete panel.wide;
      render();
      row()?.focus({ preventScroll: true });
      if (phone()) row()?.scrollIntoView({ block: "nearest" });
    });
  }
  function closeStep() {
    const id = panel.s;
    const node = () => [...doc.querySelectorAll(".node")].find((el) => el.dataset.arg === id);
    layout.change(node, sidePanel, () => {
      panel = null;
      render();
      node()?.focus({ preventScroll: true });
    });
  }
  function visit3(id, origin) {
    const index = (key) => flow.allSteps.findIndex((s) => s.id === key);
    const direction = panel?.t === "step" ? Math.sign(index(id) - index(panel.s)) : 0;
    if (panel?.t === "step" && !direction) {
      closeStep();
      return;
    }
    const open = () => {
      panel = { t: "step", s: id };
      render();
      $(".node.on")?.scrollIntoView({ block: "nearest" });
      $(".step-title [data-act=close]")?.focus({ preventScroll: true });
    };
    if (!direction) layout.change(() => sidePanel, origin, open);
    else {
      open();
      layout.swap($(".panel-body"), direction);
    }
  }
  function add(label, actions, key, typing = false, details = {}, reverting = false) {
    if (locked()) return;
    removal = void 0;
    if (!reverting) recovery = void 0;
    const e = { ...details, label, actions, key, part: panel?.t === "step" ? panel.part : void 0 };
    let i = key ? entries.findLastIndex((item) => item.key === key) : -1;
    if (i >= 0 && actions[0].kind === "link" && entries.slice(i + 1).some((item) => item.actions.some((a) => a.workflow === actions[0].workflow && a.stage === actions[0].stage && (a.kind === "link" || a.kind === "unlink")))) i = -1;
    saveError = null;
    if (key && actions.length === 1) {
      const before = originalPages();
      for (const prior of entries.slice(0, i < 0 ? entries.length : i)) {
        if (!prior.error && !prior.conflict) Object.assign(before, batch({ pages: before, actions: prior.actions }).pages);
      }
      if (sameField(before, actions[0])) {
        if (i >= 0) entries.splice(i, 1);
        notice = "";
        render(typing);
        return;
      }
    }
    if (i >= 0) entries[i] = { ...e, conflict: entries[i].conflict };
    else entries.push(e);
    if (!key && entries.every((x) => !x.conflict && !x.error)) {
      try {
        const baseline = originalPages(), last = entries.length - 1;
        const replay = (lines) => batch({ pages: baseline, actions: lines.flatMap((x) => x.actions) }).pages;
        const result = replay(entries);
        if (!Object.keys(result).length) entries = [];
        else if (equal(replay(entries.slice(0, last)), result)) entries.pop();
        else for (let n = last - 1; n >= 0; n--) {
          if (entries[n].actions[0]?.workflow !== actions[0]?.workflow || entries[n].actions[0]?.stage !== actions[0]?.stage) continue;
          const remaining = entries.filter((_, i2) => i2 !== n && i2 !== last);
          try {
            if (equal(replay(remaining), result)) {
              entries = remaining;
              break;
            }
          } catch {
          }
        }
      } catch {
      }
    }
    notice = "";
    render(typing);
  }
  const field = (kind, label, value2, long = false) => {
    const e = entries.findLast((e2) => e2.key === workflow + "/" + panel?.s + "/" + kind);
    const current = e?.actions[0]?.text ?? value2;
    return `<label class="field"><span class="lab">${esc(T(label))}</span>${long ? `<textarea rows="${kind === "how" ? 5 : 2}" data-field="${kind}" ${kind === "how" ? 'placeholder="' + T("Describe how to do this step.") + '"' : ""}>${esc(current)}</textarea>` : `<input data-field="${kind}" value="${esc(current)}">`}</label>`;
  };
  function panelHtml() {
    if (!panel) return "";
    const s = flow?.allSteps.find((s2) => s2.id === panel.s), head = (title, sub = "") => `<div class="phead"><div class="row"><h2 class="grow">${esc(title)}</h2>${button("close", T("Close"))}</div><span class="dim">${esc(sub)}</span></div>`;
    const section2 = (title, body) => `<div class="sec"><div class="lab">${esc(T(title))}</div>${body}</div>`;
    if (panel.t === "new") return head(T("New workflow")) + `<label class="field"><span class="lab">${T("Workflow name")}</span><input data-new="title" value="${esc(panel.title || "")}"></label><label class="field"><span class="lab">${T("First step")}</span><input data-new="first" value="${esc(panel.first || "")}"></label><p id="new-path" class="dim"></p>` + button("create", T("Create")) + button("close", T("Cancel"));
    if (!flow) return "";
    const input = (id, label, value2) => `<label class="field"><span class="lab">${T(label)}</span><input data-io="${id}" value="${esc(draftValue(id, value2))}"></label>`;
    if (panel.t === "cards" && s) return head(s.title, T("Show the card")) + (host.runMarks?.[workflow]?.[s.id]?.cards ?? []).map((c) => section2(c.title || c.slug, esc(c.slug) + " · " + esc(c.blocked ? T("Blocked") : zh ? "進行中" : "In progress"))).join("");
    if (panel.t === "deleted") return head(panel.title, "Deleted") + section2("How it is done", esc(panel.body));
    if (panel.t === "start") {
      const sources = otherOptions().flatMap(([f]) => models[f].allSteps.filter((s2) => !s2.calls).map((s2) => [f + "/" + s2.id, models[f].title + " · " + s2.title]));
      const openers = cardOpeners(flow);
      const from = openers.map((k) => {
        const [f, id] = k.split("/"), source = models[f]?.allSteps.find((s2) => s2.id === id);
        const label = source ? models[f].title + " · " + source.title : k === "person" ? T("A person") : !flow["input-from"] && k.startsWith("outside:") ? outsideName(flow, k, T) : k;
        const removable = k === "person" || source && (flow["input-from"] || source.calls === workflow);
        return `<div class="row item"><span class="grow">${esc(label)}</span>${!locked() && removable ? button("unsource", "×", k, false, "x") : ""}</div>`;
      }).join("");
      return head(T("Start"), T("Where cards come from")) + section2("Who opens a card here", from + (!locked() ? (!openers.includes("person") ? button("person", T("A person")) : "") + `<label class="field"><span class="lab">${T("Connect a step of another workflow")}</span><select id="source">${options([["", T("Choose")], ...sources], "")}</select></label>` : "")) + (locked() ? section2("What a card must bring", esc(flow["input-carries"]?.join(", "))) : input("carries", "What a card must bring", (flow["input-carries"] ?? []).join(", ")));
    }
    if (panel.t === "end") {
      const last = flow.allSteps.find((step) => step.id === flow.terminal);
      const hand = last?.calls;
      const finish = typeof flow.end === "object" ? [flow.end.good, ...(flow.end.bad ?? []).map((e) => [e.when, e.at, e.resume].join(" → "))].filter(Boolean).join(" · ") : flow.end || flow.terminal;
      return head(T("End")) + section2("How a card finishes", esc(finish)) + (last ? section2(hand ? "The last step hands to" : "Last step", button("step", last.title + (hand ? " → " + (models[hand]?.title ?? hand) : ""), last.id)) : "") + (locked() ? section2("Results it can end with", esc(flow.results.join(", "))) + section2("What it leaves", esc(flow["output-hands-back"])) : input("results", "Results it can end with", flow.results.join(", ")) + input("handsBack", "What it leaves", flow["output-hands-back"] ?? "") + section2("Go on to another workflow", `<select id="end-link">${options([["", T("Choose a workflow")], ...destinations()], "")}</select><p class="dim">${T("Adds one last step before End that opens the new card.")}</p>`));
    }
    if (panel.t === "workflow") return head(flow.title) + (locked() ? section2("What it is for", esc(flow.purpose)) : field("workflow-title", "Workflow name", flow.title) + field("purpose", "What it is for", flow.purpose, true));
    if (!s) return "";
    const i = flow.allSteps.indexOf(s), next = flow.allSteps[i + 1];
    if (panel.t === "add") return head(T("Add a step"), T("Between {0} and {1}", s.title, next?.title ?? T("End"))) + `<label class="field"><span class="lab">${T("Name")}</span><input id="name" value="${formValue("name")}"></label>` + section2("Which results lead to the new step?", s.results.map((r, j) => `<label class="check"><input type="checkbox" data-reach="${j}" ${r.to === (next?.id ?? "end") ? "checked" : ""}>${esc(r.name)}</label>`).join("")) + button("insert", T("Add"));
    if (panel.t === "del") {
      const incoming = flow.steps.flatMap((x) => x.results.filter((r) => !r.implied && r.key && r.to === s.id).map((r) => ({ ...r, source: x.title })));
      const mentions = flow.steps.filter((x) => x.id !== s.id && (x.how.includes(s.id) || x.what.includes(s.id)));
      return head(T("Delete “{0}”?", s.title)) + section2("Choose where each result goes instead.", incoming.map((r) => `<label class="field">${esc(r.source)} · ${esc(r.name)}<select data-route-key="${esc(r.key)}">${options([["", T("Choose a step")], ...targets(s.id)], "")}</select></label>`).join("") || esc(T("Nothing leads here by name. The card goes on to {0}.", next?.title ?? T("End")))) + (s.calls ? section2(T("{0} gets its cards from this step. Who hands to it instead?", s.calls), `<select id="hand">${options([["", T("Choose")], ["-", T("None: it gets no cards from here")], ...flow.steps.filter((x) => x.id !== s.id && !x.calls).map((x) => [x.id, x.title])], "")}</select>`) : "") + (mentions.length ? `<p class="warnrow">${zh ? "這些步驟的文字仍提到它" : "These steps still mention it"} · ${esc(mentions.map((x) => x.title).join(", "))}</p>` : "") + button("delete", T("Delete step"), " ", false, "dang");
    }
    const fb = host.kind === "review" && host.onFeedback ? composer && host.feedbackInRoom && !phone() ? "" : button("compose", "Give feedback on this stage") : "";
    const cards = host.kind === "paseo" && s.cards ? button("cards", T("Show the card"), s.id) : "";
    return stepPanel({
      s,
      flow,
      models,
      panel,
      host,
      ...writing(s),
      extensions: base.extensions?.[workflow] ?? (base.extensions ? [] : void 0),
      locked: locked(),
      feedbackButton: fb,
      cardsButton: cards,
      canUndo: removal?.key === formKey("undo"),
      T,
      esc,
      button,
      field,
      options,
      formValue,
      destinations,
      targets,
      stepName,
      skillMark,
      draft: (key) => entries.findLast((e) => e.key === formKey(key))?.actions[0]
    });
  }
  function togglePart(key, badge = false) {
    const closing = key === panel.part;
    if (!closing) panel.badge = badge;
    panel.part = closing ? "" : key;
    render();
    const trigger = layout.trigger(key, panel.badge);
    const opened = $(".side .part-card");
    const focus = closing ? trigger : key === "menu" ? $(".step-menu button") : opened?.querySelector("input:not([disabled]),textarea,select") ?? opened?.querySelector("button") ?? trigger;
    focus?.focus({ preventScroll: true });
    if (opened) layout.swap(opened);
  }
  const popupSize = new win.ResizeObserver(() => layout.position());
  function revealPart() {
    layout.position(true);
    popupSize.disconnect();
    const card = $(".part-card");
    if (card) popupSize.observe(card);
  }
  function removePart(apply) {
    const before = entries.slice(), part = panel.part;
    apply();
    if (entries.some((e) => e.error && !before.includes(e))) return;
    removal = { key: formKey("undo"), before, part };
    panel.part = void 0;
    render();
    const undo = $(".step-undo");
    undo?.scrollIntoView({ block: "nearest" });
    undo?.querySelector("button").focus({ preventScroll: true });
  }
  function setReturn(to) {
    if (!to) entries = entries.filter((e) => !["rounds", "on-limit"].some((k) => e.key === formKey(k)));
    add(T("Goes back to"), [to ? action("return-to", { to }) : action("no-loop", {})], formKey("back"));
    if (to && !entries.some((e) => e.error)) {
      panel.part = returnPart(flow.allSteps.find((s) => s.id === panel.s));
      panel.back = false;
      render();
    }
  }
  function partFor(a, entry, step) {
    switch (a.kind) {
      case "gate":
        return step.displayResults.length ? "gate" : "done";
      case "link":
      case "unlink":
        return "link";
      case "rounds":
      case "on-limit":
      case "return-to":
      case "no-loop":
        return step["feedback-to"] ? returnPart(step) : "result";
      case "skills":
        return entry?.part?.startsWith("skill:") && step.skills?.[Number(entry.part.slice(6))] ? entry.part : "skill";
      case "result":
        return step.results.some((r) => r.name === a.label) ? "route:" + a.label : "result";
      default:
        return a.kind;
    }
  }
  const layoutMap = () => {
    const map2 = $(".flows");
    if (map2 && map2.dataset.width !== String(map2.parentElement.clientWidth)) {
      layoutWorkflows(map2);
      map2.dataset.width = map2.parentElement.clientWidth;
    }
  };
  let fitReader;
  const observer = new win.ResizeObserver(() => win.requestAnimationFrame(() => {
    if (destroyed) return;
    fitPanel();
    layoutMap();
    fitReader?.();
  }));
  observer.observe($(".cv"));
  observer.observe($(".reader"));
  function render(typing = false) {
    if (destroyed) return;
    derive();
    const selected = flow?.allSteps.find((s) => s.id === panel?.s);
    const errors = entries.filter((e) => e.error).map((e) => ({ entry: e, action: e.actions[e.errorAction ?? 0], message: e.error }));
    if (saveError?.action) errors.push({ ...saveError, entry: entries.find((e) => e.actions.includes(saveError.action)) });
    for (const error of errors) {
      const a = error.action;
      if (selected && panel.t === "step" && a.workflow === workflow && a.stage === selected.id) {
        error.part = partFor(a, error.entry, selected);
        if (panel.part === void 0 && error.part !== "how") panel.part = error.part;
      }
    }
    store();
    $("header").innerHTML = `<div class="row">${button("all", T("All workflows"))}${flow ? `<select class="big" id="flow">${options(Object.entries(models).map(([id, model]) => [id, model.title]), workflow)}</select>${button("workflow", host.canEdit ? T("Edit workflow") : T("Workflow details"))}` : ""}</div>`;
    if (!flow) $("header").innerHTML = '<div class="row"><h1 class="grow">' + T("All workflows") + "</h1>" + (canMake && !locked() && Object.keys(models).length ? button("new", T("New workflow")) : "") + "</div>";
    if (phone() && flow) {
      $("header").innerHTML = `<div class="row">${more ? "" : button("all", T("All workflows"))}<select id="flow">${options(Object.entries(models).map(([id, model]) => [id, model.title]), workflow)}</select><button class="btn" data-act="more" aria-label="${T("More")}">${icon("ellipsis")}</button></div>` + (more ? `<div class="sheet">${button("more", T("Close"))}${button("all", T("All workflows"))}${button("workflow", T("Workflow details"))}${host.kind === "review" ? button("feedback", "Feedback") + button("download", "Download this workflow") : ""}</div>` : "");
    }
    const changed = Object.keys(changedPages(originalPages(), pages));
    $(".state").innerHTML = `<span class="grow">${esc(notice || (host.writerUnavailable ? T("The workflow writer is unavailable. This workflow is read-only.") : stale ? T("Changed since you opened it: {0}. Your edits are kept.", (stalePaths.length ? stalePaths : pathsChanged(base.pages, stale.pages)).join(", ") || T("workflow pages")) : uncertain ? T("Save receipt missing. It is unknown whether these pages were saved: {0}.", (unknownPaths.length ? unknownPaths : changed).join(", ")) : [host.canEdit ? T("Editing") : zh ? "唯讀" : "Read-only", host.kind === "review" ? host.canEdit ? "based on version " + (versionNumber || base.version) + " · everyone with the link sees the version you save" : "version " + (versionNumber || base.version) + " · you do not have edit access" : flow && host.canEdit && T("saves to {0}", changed.join(", ") || flow.path)].filter(Boolean).join(" · ")))}</span>${stale ? button("continue", T("Continue on the new file")) : uncertain ? button("reload", T("Read again")) : ""}`;
    $(".state").hidden = !!(!notice && !host.writerUnavailable && !stale && !uncertain && !offered && !storageError && host.canEdit && host.kind === "paseo");
    if (offered) $(".state").innerHTML = esc(zh ? "這個專案有一份本機草稿。" : "There is a local draft for this project.") + button("restore", zh ? "接續草稿" : "Resume draft") + button("discard-local", T("Drop"));
    if (storageError) $(".state").append(doc.createTextNode(storageError));
    const mapTop = $(".cv").scrollTop;
    const draw = (compact, size) => canvas({ flow: () => flow, phone: () => compact, innerWidth: size, locked, stepName, T, esc, S: { panel }, host: { runs: host.kind === "paseo", feedback: host.kind === "review" }, issues: issues.filter((p) => !p.note), flag, titleOf: (f) => models[f]?.title ?? f });
    layout.setMap(flow ? draw : null);
    $(".cv").innerHTML = flow ? draw(phone(), editorWidth()) : !Object.keys(models).length && unreadable.length ? "" : allWorkflows(models, { T, esc, button, canMake: canMake && !locked(), dirty: new Set(changed.map((p) => p.split("/")[1])) });
    $(".cv").scrollTop = mapTop;
    for (const file of unreadable) {
      const row = doc.createElement("div");
      row.className = "warnrow unreadable";
      row.textContent = file.path + " · " + T({ encoding: "This file is not valid UTF-8.", unreadable: "This file could not be opened.", parse: "The workflow page could not be parsed." }[file.reason]);
      row.insertAdjacentHTML("beforeend", " " + button("reread", T("Read again"), "", busy));
      $(".cv").prepend(row);
    }
    const side = $(".side"), wide = selected && panel.wide;
    const root = $(".reader");
    root.hidden = !wide;
    $(".mid").classList.toggle("reading-text", !!wide);
    if (wide) {
      fitReader = reader({
        root,
        stage: selected,
        wide,
        ...writing(selected),
        restore: recovery?.stage === formKey("how") ? recovery : null,
        editable: host.canEdit,
        locked: locked(),
        T,
        esc,
        typing
      }) ?? fitReader;
    } else {
      fitReader = void 0;
      root.replaceChildren();
    }
    if (flow) {
      const bar = $("header .row");
      bar.querySelector("[data-act=all]")?.insertAdjacentHTML("afterbegin", icon("chevron-left"));
      bar.querySelector("[data-act=workflow]")?.insertAdjacentHTML("afterbegin", icon("pencil"));
      if (host.kind === "paseo") bar.insertAdjacentHTML("beforeend", '<span class="filename">' + esc(T("File: {0}", changed.join(", ") || flow.path)) + "</span>");
    }
    side.classList.toggle("step-panel", panel?.t === "step");
    if (!typing || doc.activeElement?.hasAttribute("data-text")) {
      const place2 = workflow + "/" + panel?.t + "/" + panel?.s;
      const pos = side.dataset.place === place2 ? side.scrollTop : 0;
      side.dataset.place = place2;
      side.innerHTML = panelHtml();
      refreshPicker = null;
      const clear = side.querySelector("[data-act=clear-if]");
      if (clear) clear.hidden = !side.querySelector("[data-field=if]").value.trim();
      const picker = side.querySelector(".skill-picker");
      if (picker) {
        const key = formKey("skill"), state = pickerStates.get(key) ?? {};
        pickerStates.set(key, state);
        refreshPicker = mountSkillPicker(picker, {
          T,
          state,
          query: formDrafts[key] ?? "",
          catalog: () => catalog,
          loading: () => loadingSkills,
          imports: importedSkills,
          used: () => new Set(Object.values(models).flatMap((m) => m.allSteps.flatMap((step) => (step.skills ?? []).map((k) => typeof k === "string" ? k : k.skill)))),
          canImport: host.kind === "review" && host.allowSkillImport === true && !locked(),
          onQuery: (value2) => {
            if (value2) formDrafts[key] = value2;
            else delete formDrafts[key];
            store();
          },
          onPick: (skill) => {
            if (locked()) return "This step cannot be edited now.";
            const selected2 = skillList(), error = skillError(skill.name, selected2.map((s) => s.name));
            if (error) return error;
            selected2.push({ name: skill.name, if: skill.source === "import" ? firstSentence(skill.description) : void 0 });
            delete formDrafts[key];
            pickerStates.delete(key);
            panel.part = void 0;
            setSkills(selected2);
          }
        });
      }
      side.scrollTop = pos;
    }
    for (const node of doc.querySelectorAll(".field-error")) node.remove();
    for (const node of side.querySelectorAll("[aria-invalid]")) node.removeAttribute("aria-invalid");
    for (const { action: a, message, part, entry } of errors) {
      if (a.workflow !== workflow || a.stage && a.stage !== panel?.s) continue;
      if (part === "how") {
        const key = entry?.last ?? "body0";
        const anchor = root.querySelector('[data-section="' + key + '"]') ?? side.querySelector('[data-act=read][data-arg="' + sectionFor(key) + '"]');
        if (anchor) {
          const note = doc.createElement("p");
          note.className = "bad field-error";
          note.role = "status";
          note.textContent = message;
          if (root.contains(anchor)) anchor.append(note);
          else anchor.after(note);
          continue;
        }
      }
      const field2 = part === "result" ? "#result" : part?.startsWith("skill:") ? "[data-when]" : fieldSelector(a);
      const closed = part && part !== panel?.part;
      const metadata = closed && (part === "title" || part === "describe");
      const target2 = part === "gate" ? side.querySelector("[data-gate],[data-act=ask]") : closed ? [...side.querySelectorAll("[data-act=part]")].find((b) => b.dataset.arg === part) : side.querySelector(field2);
      const el = metadata ? side.querySelector(".phead") : target2 ?? side.querySelector(closed ? ".phead" : ".part-card fieldset");
      if (el) {
        const mark = target2 ?? (metadata && side.querySelector("[data-arg=menu]"));
        if (mark) mark.setAttribute("aria-invalid", "true");
        const note = doc.createElement("p");
        note.className = "bad field-error";
        note.role = "status";
        note.textContent = message;
        (el.closest("label") ?? el).after(note);
      }
    }
    side.hidden = !panel || !side.innerHTML;
    fitPanel();
    if (host.kind === "review") {
      $(".app").classList.toggle("fbon", feedbackOpen);
    }
    const failed = entries.some((e) => e.conflict || e.error);
    const rows = drawer === "changes" ? entries.map((e, i) => e.conflict?.parts ? partConflict(e, i) : `<div class="row"><span class="grow">${esc(entryDetails(e, models, T, keptRoutes))} ${esc(e.error || "")}${e.conflict ? "<br>" + esc(e.conflict.reason ? T("This change no longer fits the current page.") : T("You and the other save both changed this. Theirs: “{0}”", printable2(e.conflict.theirs))) + "<br>" + esc(entryDetails(e, models, T, keptRoutes)) : ""}</span>${e.conflict?.choices ? `<select data-repair="${i}">${options([["", T("Choose")], ...optionList(e.conflict.choices)], "")}</select>` : e.conflict && !e.conflict.reason ? button("mine", T("Keep mine"), i, busy) : ""}${button("undo", T(e.conflict ? "Drop" : "Undo"), i, busy)}</div>`).join("") : drawer === "since" ? changes.map((c, i) => button("place", (models[c.workflow]?.title ?? c.workflow) + " · " + c.title + " · " + (c.kind === "changed" ? "Changed: " + [...new Set(c.parts.map((p) => p === "results" && c.stage === "@end" ? "Results it can end with" : changeLabels[p] ?? "Workflow settings"))].join(", ") : c.kind === "new" ? "New step" : "Deleted"), i)).join("") : drawer === "problems" ? issues.map((p, i) => `<div>${button("issue", flow ? stepName(p.s) || workflow : models[p.workflow].title + " · " + (models[p.workflow].allSteps.find((s) => s.id === p.s)?.title ?? p.s), i)} ${esc(p.text)}</div>`).join("") : "";
    const discard = (drawer === "changes" || stale || uncertain || saveError) && entries.length ? confirmDiscard ? '<div role="alertdialog">' + esc(T("Discard all {0} unsaved changes?", entries.length)) + " " + button("confirm-discard", T("Discard all")) + button("cancel-discard", T("Keep them")) + "</div>" : button("discard-all", T("Discard all changes")) : "";
    $("footer").innerHTML = discard + (confirmUndo != null ? `<div role="alertdialog">${T("These go too:")} ${esc(undoGroup(confirmUndo).map((i) => entries[i].label).join(" · "))} ${button("drop", T("Remove them"))}${button("keep", T("Keep them"))}</div>` : "") + (rows ? '<div class="drawer">' + rows + "</div>" : "") + `<div class="row wrap barrow">${issues.length ? button("problems", T("Problems: {0}", issues.length)) : '<span class="dim">' + T("No problems") + "</span>"}<span class="dot">·</span>${entries.length ? button("changes", T("Not saved yet: {0}", entries.length)) : '<span class="dim">' + T("All saved") + "</span>"}<span class="sp"></span>${previous ? button("since", "Changed since version " + previous.version + ": " + changes.length) : ""}${host.canEdit ? button("save", busy ? T("Saving…") : host.kind === "review" ? Number.isFinite(versionNumber) ? "Save as version " + (versionNumber + 1) : "Save as new version" : T("Save to file"), "", !entries.length || locked() || failed || !!feedbackDraft, "pri") : ""}</div>`;
    if (host.kind === "review" && flow && !phone()) $("header .row").insertAdjacentHTML("beforeend", button("download", "Download this workflow"));
    if (host.kind === "review" && !typing) {
      $(".fbcol").replaceChildren();
      const heading = doc.createElement("div");
      heading.className = "row";
      $(".fbcol").append(heading);
      const h = doc.createElement("h3");
      h.textContent = "Feedback on version " + base.version;
      h.className = "grow";
      heading.append(h);
      if (phone()) heading.insertAdjacentHTML("beforeend", button("feedback", "Back"));
      for (const f of comments.filter((f2) => f2.workflow === workflow && f2.version === base.version)) {
        const link = doc.createElement("button");
        link.className = "fb";
        const tag = doc.createElement("span");
        tag.className = "tag";
        tag.textContent = models[f.workflow]?.allSteps.find((s) => s.id === f.stage)?.title ?? f.stage ?? "Whole workflow";
        const body = doc.createElement("span");
        body.textContent = f.text;
        link.append(tag, body);
        if (f.author) {
          const by = doc.createElement("span");
          by.className = "dim";
          by.textContent = f.author;
          link.append(by);
        }
        link.onclick = () => selectPlace(f.workflow, f.stage);
        $(".fbcol").append(link);
      }
      const inPanel = host.feedbackInRoom && !phone();
      $(".fbcol").hidden = inPanel;
      if (host.onFeedback && flow && (!inPanel || composer)) {
        const label = doc.createElement("label"), input = doc.createElement("textarea"), send = doc.createElement("button");
        const address = feedbackDraft ?? { workflow, stage: selected?.id, version: base.version };
        label.textContent = "About " + (models[address.workflow]?.allSteps.find((s) => s.id === address.stage)?.title ?? address.stage ?? "the whole workflow");
        input.value = feedbackDraft?.text ?? "";
        input.disabled = sending;
        input.oninput = () => {
          feedbackDraft = input.value ? { ...address, text: input.value } : void 0;
          render(true);
        };
        label.append(input);
        send.className = "btn pri";
        send.textContent = "Send feedback";
        send.disabled = sending;
        send.onclick = async () => {
          if (!feedbackDraft?.text.trim() || sending) return;
          const entry = feedbackDraft;
          sending = true;
          render();
          try {
            await host.onFeedback(entry);
            comments.push(entry);
            feedbackDraft = void 0;
            composer = false;
          } catch (error) {
            notice = error.message;
          } finally {
            sending = false;
            render();
          }
        };
        const area = doc.createElement("div");
        area.className = "compose";
        area.append(label, send);
        if (inPanel) $(".side .phead")?.after(area);
        else $(".fbcol").append(area);
      }
    }
    fitReader?.();
    layout.fit();
    if (!typing && panel?.t === "step") revealPart();
    if (!typing && side.querySelector(".part-card .field-error")) side.querySelector(".part-card .field-error").scrollIntoView({ block: "nearest" });
    layoutMap();
  }
  const target = (value2) => value2 === flow.endId ? flow.terminal : value2;
  const action = (kind, extra) => ({ kind, workflow, ...kind === "workflow-title" || kind === "purpose" ? {} : { stage: panel.s }, ...extra });
  function linkTo(f, stage, to) {
    const prev = models[f].allSteps.find((s) => s.id === stage)?.calls, actions = [];
    if (prev && prev !== to) actions.push({ kind: "unlink", workflow: f, stage });
    if (to) actions.push({ kind: "link", workflow: f, stage, to, wait: true });
    if (actions.length) add(T("Hands to another workflow"), actions);
  }
  function endLink(f, to) {
    const w = models[f], last = w.steps.at(-1), title = T("Hand to {0}", models[to].title);
    const stage = freeId(title, w.stages.map((s) => s.name), "hand-off");
    const actions = [{ kind: "stage", workflow: f, stage, after: last.id }, { kind: "title", workflow: f, stage, text: title }];
    for (const step of w.steps) for (const r of step.results) if (r.to === w.endId && !r.implied) actions.push({ kind: "result", workflow: f, stage: step.id, label: r.name, to: stage });
    actions.push({ kind: "link", workflow: f, stage, to, wait: false });
    workflow = f;
    panel = { t: "step", s: stage };
    add(title, actions);
  }
  const skillList = () => (flow.allSteps.find((s) => s.id === panel.s)?.skills ?? []).map((k) => typeof k === "string" ? { name: k } : { name: k.skill, if: k.if });
  const setSkills = (skills, typing = false) => add(T("Skills"), [action("skills", { skills: skills.map((k) => k.if ? { name: k.name, if: k.if } : { name: k.name }) })], workflow + "/" + panel.s + "/skills", typing);
  function undoGroup(index) {
    const workflows = /* @__PURE__ */ new Set(), stages = /* @__PURE__ */ new Set(), indices = [];
    for (let i = index; i < entries.length; i++) {
      const actions = entries[i].actions;
      const depends = actions.some((a) => workflows.has(a.workflow) || a.kind === "link" && workflows.has(a.to) || [a.stage, a.after, a.hand, ...Object.values(a.routes ?? {}), ...["result", "back-to", "return-to"].includes(a.kind) ? [a.to] : []].some((id) => stages.has(a.workflow + "/" + id)));
      if (i !== index && !depends) continue;
      indices.push(i);
      for (const a of actions) {
        if (a.kind === "make") workflows.add(a.workflow);
        if (["stage", "insert", "make"].includes(a.kind)) stages.add(a.workflow + "/" + a.stage);
      }
    }
    return indices;
  }
  function partConflict(entry, index) {
    const part = entry.conflict.parts[0], a = entry.actions[0];
    let mine = mineFor(a.text, part), theirs = part.theirs;
    if (part.whole) {
      const left = mine.split("\n"), right = theirs.split("\n");
      let start2 = 0;
      while (start2 < left.length && left[start2] === right[start2]) start2++;
      while (left.length > start2 && right.length > start2 && left.at(-1) === right.at(-1)) {
        left.pop();
        right.pop();
      }
      mine = left.slice(start2).join("\n");
      theirs = right.slice(start2).join("\n");
    }
    const title = [models[a.workflow].title, models[a.workflow].allSteps.find((s) => s.id === a.stage).title, T(part.label || "How")].join(" · ");
    const choices = button("mine", T("Keep mine"), index) + button("theirs", T("Use theirs"), index);
    return `<div>${choices}<div class="comparison">${esc(title)}<br>${esc(T("Theirs: “{0}”", theirs))}<br>${esc(T("Mine: “{0}”", mine))}</div></div>`;
  }
  function resolvePart(index, keepMine) {
    const entry = entries[index], a = entry.actions[0], { parts: parts2, theirs } = entry.conflict;
    const part = parts2.shift();
    if (!keepMine) {
      const text = useTheirs(a.text, part, theirs);
      if (text === null) {
        entry.conflict.parts = wholeStep(a.text, theirs).parts;
        return;
      }
      if (text === theirs && !parts2.length) entries.splice(index, 1);
      else {
        a.text = text;
        entry.source = text;
        entry.edits = {};
      }
    }
    if (!parts2.length) delete entry.conflict;
  }
  function cancelEntry(i) {
    removal = void 0;
    const group = new Set(undoGroup(i));
    entries = entries.filter((_, n) => !group.has(n));
    confirmUndo = null;
    render();
  }
  function snapshotFrom(reply) {
    if (typeof reply?.version !== "string" || !reply.pages || typeof reply.pages !== "object" || Array.isArray(reply.pages) || Object.values(reply.pages).some((text) => text !== null && typeof text !== "string")) throw Error("Incomplete snapshot");
    return reply;
  }
  const readAgain = async () => snapshotFrom(await host.reload());
  function acceptSave(current) {
    if (host.kind === "review" && current.version !== base.version) {
      previous = base;
      versionNumber = current.versionNumber ?? (Number(current.version) || versionNumber + 1);
    }
    rememberPlace(current.version);
    recovery = void 0;
    removal = void 0;
    base = current;
    entries = [];
    saveError = null;
    drawer = "";
  }
  async function save() {
    if (locked() || entries.some((e) => e.error || e.conflict)) return;
    busy = true;
    render();
    const actions = entries.flatMap((e) => e.actions), changed = changedPages(originalPages(), pages);
    try {
      const reply = await host.save({ base: { ...base, pages: originalPages() }, actions, pages: changed });
      if (reply.status === "stale" && reply.current?.pages) {
        stale = snapshotFrom(reply.current);
        stalePaths = reply.changedPaths ?? pathsChanged(base.pages, stale.pages);
        notice = "";
      } else if (reply.status === "saved" && reply.current?.pages) {
        const current = snapshotFrom(reply.current);
        if (!Object.entries(changed).every(([p, text]) => current.pages[p] === text)) throw Error("Unconfirmed pages");
        const paths = Object.keys(changed);
        acceptSave(current);
        notice = T("Saved: {0}", (paths.length ? paths : [...new Set(actions.map((a) => pathOf2(a.workflow)))]).join(", "));
      } else if (reply.status === "refused") {
        const a = actions[reply.actionIndex];
        const message = host.kind === "review" && reply.reason ? reply.reason : refusalText(reply.kind, a, T);
        saveError = { action: a, message };
        notice = [reply.path, message].filter(Boolean).join(" · ");
        drawer = "changes";
        if (a?.stage && models[a.workflow]?.allSteps.some((s) => s.id === a.stage)) {
          workflow = a.workflow;
          panel = { t: "step", s: a.stage };
        }
      } else throw Error();
    } catch {
      uncertain = true;
      unknownPaths = Object.keys(changed);
      notice = "";
    } finally {
      busy = false;
      render();
    }
  }
  doc.addEventListener("input", (e) => {
    if (e.target.dataset.text && !locked()) {
      changeText(e.target.dataset.text, e.target.value, false, true);
      return;
    }
    const kind = e.target.dataset.field;
    if (kind === "if") $("[data-act=clear-if]").hidden = !e.target.value.trim();
    if (removal && e.target.closest(".side")) {
      removal = void 0;
      $(".step-undo")?.remove();
    }
    if (e.target.hasAttribute("data-rounds") && !locked()) {
      add(T("Try again up to"), [action("rounds", { rounds: e.target.value })], workflow + "/" + panel.s + "/rounds", true);
      return;
    }
    if (e.target.hasAttribute("data-give") && !locked()) {
      const step = flow.allSteps.find((s) => s.id === panel.s);
      const values = { ...step.with, [e.target.dataset.give]: e.target.value };
      add(T("Hands to another workflow"), [action("link", { to: step.calls, wait: step.wait, on: step["on-result"], with: values })], workflow + "/" + panel.s + "/with", true);
      return;
    }
    if (["name", "result"].includes(e.target.id)) {
      const key = formKey(e.target.id);
      if (e.target.value) formDrafts[key] = e.target.value;
      else delete formDrafts[key];
      store();
      return;
    }
    if (e.target.hasAttribute("data-when") && !locked()) {
      const skills = skillList();
      skills[Number(e.target.dataset.when)].if = e.target.value;
      setSkills(skills, true);
      return;
    }
    if (e.target.dataset.new) {
      panel[e.target.dataset.new] = e.target.value;
      if (panel.title || panel.first) formDrafts.new = { ...panel };
      else delete formDrafts.new;
      store();
      $("#new-path").textContent = T("Will be saved as {0}", pathOf2(workflowId(panel.title || "")));
      return;
    }
    if (e.target.dataset.io && !locked()) {
      const k = e.target.dataset.io, raw = e.target.value;
      const key = workflow + "/" + panel?.s + "/" + k;
      add(T({ carries: "What a card must bring", results: "Results it can end with", handsBack: "What it leaves" }[k]), [{ kind: "io", workflow, [k]: k === "handsBack" ? raw : raw.split(",").map((x) => x.trim()).filter(Boolean) }], key, true);
      const stored = entries.findLast((e2) => e2.key === key);
      if (stored) stored.raw = raw;
      store();
      return;
    }
    if (kind === "if" && !locked() && !e.target.value.trim() && flow.allSteps.find((s) => s.id === panel.s)?.if) {
      const prior = { key: formKey("undo"), before: entries.slice(), part: "if" };
      add(T("Runs only if"), [action("if", {})], formKey("if"), true);
      removal = prior;
      render();
      $("[data-field=if]")?.focus();
      return;
    }
    if (kind && !locked()) add(T({ describe: "What it does", how: "How it is done", title: "Name", if: "Runs only if", "workflow-title": "Workflow name", purpose: "What it is for" }[kind]), [action(kind, { text: kind === "if" && !e.target.value.trim() ? void 0 : e.target.value })], workflow + "/" + panel.s + "/" + kind, true);
  });
  doc.addEventListener("change", (e) => {
    const el = e.target;
    if (el.hasAttribute("data-repair") && el.value && !locked()) {
      const entry = entries[Number(el.dataset.repair)];
      entry.actions = entry.actions.map((a) => a.kind === "result" && a.label === entry.conflict.label ? { ...a, label: el.value } : a);
      delete entry.conflict;
      render();
      return;
    }
    if (el.id === "jump") {
      jumpText(el.value);
      return;
    }
    if (el.id === "flow") {
      workflow = el.value;
      panel = null;
      render();
      return;
    }
    if (locked() || !panel) return;
    if (el.name === "kind") {
      panel.back = el.value === "back";
      render();
      $(".part-card input:checked")?.focus();
      return;
    }
    if (el.id === "dest") {
      panel.dest = el.value;
      store();
      return;
    }
    if (["source", "end-link", "step-link"].includes(el.id)) {
      const dest = el.value;
      if (dest === "+new") {
        panel = { t: "new", title: "", first: "", attach: { workflow, stage: panel.s, end: el.id === "end-link" } };
        render();
        return;
      }
      if (el.id === "source" && dest) {
        const [f, stage] = dest.split("/");
        add(T("Connect a step of another workflow"), [{ kind: "link", workflow: f, stage, to: workflow, wait: false }]);
      }
      if (el.id === "end-link" && dest) endLink(workflow, dest);
      if (el.id === "step-link") {
        if (dest) linkTo(workflow, panel.s, dest);
        else removePart(() => linkTo(workflow, panel.s, ""));
      }
      return;
    }
    if (el.id === "wait") {
      const step = flow.allSteps.find((s) => s.id === panel.s), wait = el.checked;
      add(T("Hands to another workflow"), [action("link", { to: step.calls, wait, on: wait ? step["on-result"] : void 0 })]);
      return;
    }
    if (el.hasAttribute("data-back")) {
      if (el.value) setReturn(el.value);
      else removePart(() => setReturn(""));
      return;
    }
    if (el.hasAttribute("data-limit") && el.value) add(T("When it goes wrong"), [action("on-limit", { value: el.value })], workflow + "/" + panel.s + "/on-limit");
    if (el.hasAttribute("data-gate")) removePart(() => add(T("Gate: wait for your decision"), [action("gate", { on: el.checked })], workflow + "/" + panel.s + "/gate"));
    if (el.dataset.result && el.value) add(el.dataset.result, [action("result", { label: el.dataset.result, to: target(el.value) })], workflow + "/" + panel.s + "/result/" + el.dataset.result);
  });
  doc.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.isComposing) return;
    if (event.key === "Escape") {
      if (confirmDiscard) confirmDiscard = false;
      else if (confirmUndo != null) confirmUndo = null;
      else if (more) more = false;
      else if (panel?.t === "step" && panel.part && !drawer && !feedbackOpen) {
        event.preventDefault();
        togglePart(panel.part);
        return;
      } else if (drawer) drawer = "";
      else if (feedbackOpen) feedbackOpen = false;
      else if (panel?.wide) {
        event.preventDefault();
        backText();
        return;
      } else if (panel?.t === "step") {
        event.preventDefault();
        closeStep();
        return;
      } else if (panel) panel = null;
      else return;
      event.preventDefault();
      render();
      return;
    }
    if (event.key === "Enter" && event.target.tagName === "INPUT" && !locked()) {
      const act = event.target.id === "name" ? "insert" : event.target.id === "result" ? "route" : event.target.dataset.new ? "create" : null;
      if (act) {
        event.preventDefault();
        doc.querySelector('[data-act="' + act + '"]')?.click();
      } else if (event.target.dataset.field || event.target.dataset.io || event.target.hasAttribute("data-rounds")) {
        event.preventDefault();
        event.target.blur();
      }
    }
  });
  doc.addEventListener("click", async (event) => {
    const b = event.target.closest("[data-act]");
    if (panel?.part && event.target.closest(".mid") && !event.target.closest(".part-card,.step-menu,[data-act=part],[data-act=dismiss],[data-act=badge]")) {
      panel.part = "";
      if (!b) {
        if (event.target.matches("textarea[data-text]")) {
          render(true);
          return;
        }
        render();
        return;
      }
      $(".part-card")?.remove();
      $(".step-menu")?.remove();
    }
    if (!b || b.disabled) return;
    const { act, arg } = b.dataset;
    if (act === "sources") {
      panel = { t: "start" };
      render();
      return;
    }
    if (act === "badge") {
      togglePart(arg, true);
      return;
    }
    if (act === "dismiss") {
      togglePart(panel.part);
      return;
    }
    if (act === "visit" || act === "step") {
      visit3(arg, b);
      return;
    }
    if (act === "close" && panel?.t === "step") {
      closeStep();
      return;
    }
    if (act === "read" && panel.wide && sectionFor(panel.wide.key) === arg) {
      backText();
      return;
    }
    if (act === "read" || act === "jump-text") {
      const key = arg === "how" ? writing(flow.allSteps.find((s) => s.id === panel.s)).document.rows[4].key : arg;
      jumpText(key, act === "read" ? b : null);
      return;
    }
    if (act === "back-text") {
      backText();
      return;
    }
    if ((act === "edit-text" || act === "edit-prose") && !locked()) {
      if (b.classList.contains("prose") && win.getSelection()?.toString()) return;
      Object.assign(panel.wide, { edit: arg, key: arg, focus: true });
      render();
      return;
    }
    if (act === "revert-text" && !locked()) {
      changeText(arg, "", true);
      return;
    }
    if (act === "recover-text" && !locked()) {
      changeText(arg, recovery.value);
      return;
    }
    if (act === "part" && panel?.t === "step") {
      togglePart(arg);
      return;
    }
    if (act === "more") {
      more = !more;
      render();
      return;
    }
    more = false;
    if (act === "download" && flow) {
      const url = URL.createObjectURL(new Blob([pages[flow.path]], { type: "text/markdown" }));
      const link = element.ownerDocument.createElement("a");
      link.href = url;
      link.download = workflow + "-README.md";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1e3);
      return;
    }
    if (act === "issue") {
      const issue = issues[Number(arg)];
      if (issue) {
        selectPlace(issue.workflow, issue.s);
        if (panel?.t === "step") {
          if (issue.part === "how") {
            drawer = "";
            jumpText(writing(flow.allSteps.find((s) => s.id === panel.s)).document.rows[4].key);
            return;
          }
          panel.part = issue.part;
        }
        drawer = "";
        render();
        if (issue.field) $(issue.field)?.focus();
      }
      return;
    }
    if (act === "place") {
      const c = changes[Number(arg)];
      if (c.kind === "deleted") {
        workflow = c.workflow;
        const old = workflowOf(previous.pages, c.workflow);
        panel = { t: "deleted", title: c.title, body: old.allSteps.find((s) => s.id === c.stage)?.how ?? "" };
      } else {
        selectPlace(c.workflow, c.stage);
        return;
      }
    } else if (act === "feedback") {
      feedbackOpen = !feedbackOpen;
      composer = feedbackOpen;
    } else if (act === "changes" || act === "problems" || act === "since") drawer = drawer === act ? "" : act;
    else if (act === "all") {
      workflow = null;
      panel = null;
    } else if (act === "flow") {
      workflow = arg;
      panel = null;
    } else if (act === "goto") {
      const [f, s] = arg.split("/");
      selectPlace(f, s);
      return;
    } else if (act === "cards" || act === "start" || act === "end" || act === "workflow") {
      panel = { t: act, s: arg };
    } else if (act === "close") {
      panel = null;
    } else if (busy) return;
    else if (act === "compose") {
      composer = true;
      feedbackOpen = phone();
      render();
      doc.querySelector(".compose textarea")?.focus();
      return;
    } else if (act === "restore" && offered) {
      const saved = offered;
      offered = null;
      entries = saved.entries;
      formDrafts = saved.formDrafts ?? {};
      feedbackDraft = saved.feedbackDraft;
      composer = !!feedbackDraft;
      workflow = saved.workflow;
      panel = saved.panel;
      if (!equal(saved.base.pages, base.pages) || saved.base.version !== base.version) {
        stale = base;
        base = saved.base;
        versionNumber = versionOf(base);
      }
      uncertain = !stale && saved.uncertain;
      render();
      return;
    } else if (act === "discard-local" && offered) {
      if (!offered.confirm) {
        offered.confirm = true;
        b.textContent = zh ? "確認放棄草稿" : "Confirm discard";
        return;
      }
      offered = null;
      render();
      return;
    } else if (act === "discard-all") {
      confirmDiscard = true;
      render();
      return;
    } else if (act === "cancel-discard") {
      confirmDiscard = false;
      render();
      return;
    } else if (act === "confirm-discard") {
      if (!confirmDiscard) return;
      busy = true;
      render();
      try {
        if (uncertain) base = await readAgain();
        else if (stale) base = stale;
        versionNumber = versionOf(base);
        recovery = void 0;
        removal = void 0;
        entries = [];
        formDrafts = {};
        pickerStates.clear();
        uncertain = false;
        stale = null;
        saveError = null;
        notice = "";
        drawer = "";
        confirmUndo = null;
      } catch {
        notice = T("The pages could not be read. Your edits are kept.");
      } finally {
        confirmDiscard = false;
        busy = false;
        render();
      }
      return;
    } else if (act === "save") {
      await save();
      return;
    } else if (act === "continue" && stale) {
      removal = void 0;
      const pending = entries.map((entry) => ({ ...entry }));
      const rebased = carry(base.pages, stale.pages, pending.flatMap((e) => e.actions));
      let at = 0;
      entries = pending.map((e) => {
        const group = rebased.slice(at, at += e.actions.length);
        const [first] = group;
        if (first.source !== void 0) return { ...e, actions: [first.action], source: first.source, edits: {}, conflict: first.conflict };
        return { ...e, conflict: group.find((r) => r.conflict)?.conflict };
      });
      base = stale;
      versionNumber = versionOf(base);
      stale = null;
      drawer = "changes";
      notice = "";
      if (feedbackDraft && feedbackDraft.version !== base.version) {
        feedbackDraft = { ...feedbackDraft, version: base.version };
        notice = T("Your feedback will go to the new version.");
      }
      render();
      return;
    } else if (act === "reread") {
      busy = true;
      render();
      try {
        const current = await readAgain();
        if (entries.length && pathsChanged(base.pages, current.pages).length) {
          stale = current;
          stalePaths = pathsChanged(base.pages, current.pages);
        } else {
          base = current;
          versionNumber = versionOf(base);
        }
        notice = "";
      } catch {
        notice = T("The pages could not be read. Your edits are kept.");
      } finally {
        busy = false;
        render();
      }
      return;
    } else if (act === "reload") {
      busy = true;
      try {
        const latest = await readAgain(), changed = changedPages(originalPages(), pages);
        const confirmed = Object.entries(changed).every(([p, t]) => latest.pages[p] === t);
        if (confirmed) acceptSave(latest);
        else if (pathsChanged(base.pages, latest.pages).length) {
          stale = latest;
          stalePaths = pathsChanged(base.pages, latest.pages);
        } else {
          base = latest;
          versionNumber = versionOf(base);
        }
        uncertain = false;
        notice = confirmed ? T("Saved: {0}", Object.keys(changed).join(", ") || unknownPaths.join(", ")) : "";
      } catch {
        notice = T("The pages could not be read. Your edits are kept.");
      } finally {
        busy = false;
        render();
      }
      return;
    } else if (locked()) return;
    else if (act === "new" && canMake) {
      panel = { ...formDrafts.new, t: "new", title: formDrafts.new?.title ?? "", first: formDrafts.new?.first ?? "" };
    } else if (act === "create" && canMake) {
      const title = panel.title.trim(), first = panel.first.trim();
      if (!title || !first || /^(?:start|end|done)$/i.test(first) || Object.values(models).some((w) => w.title.toLowerCase() === title.toLowerCase())) {
        $(".state").textContent = T(!title ? "Give the workflow a name." : !first ? "Give the step a name." : /^(?:start|end|done)$/i.test(first) ? "Every workflow already uses this name." : "Another workflow has this name.");
        return;
      }
      delete formDrafts.new;
      const attach = panel.attach, f = workflowId(title), stage = freeId(first, ["done"]);
      workflow = f;
      panel = { t: "step", s: stage };
      add(T("New workflow “{0}”", title), [{ kind: "make", workflow: f, stage, title, firstTitle: first }, { kind: "io", workflow: f, from: ["person"], results: ["done"] }]);
      if (attach) {
        workflow = attach.workflow;
        if (attach.end) endLink(workflow, f);
        else {
          panel = { t: "step", s: attach.stage };
          linkTo(workflow, attach.stage, f);
        }
      }
      return;
    } else if (act === "person" || act === "unsource") {
      if (arg && arg !== "person") {
        const [f, stage] = arg.split("/");
        add(T("Who opens a card here"), [{ kind: "unlink", workflow: f, stage }]);
      } else {
        const from = cardOpeners(flow);
        add(T("Who opens a card here"), [{ kind: "openers", workflow, from: act === "person" ? [...from, "person"] : from.filter((v) => v !== "person") }]);
      }
      return;
    } else if ((act === "mine" || act === "theirs") && entries[Number(arg)].conflict?.parts) resolvePart(Number(arg), act === "mine");
    else if (act === "mine") {
      delete entries[Number(arg)].conflict;
    } else if (act === "undo") {
      confirmUndo = Number(arg);
    } else if (act === "drop") {
      cancelEntry(confirmUndo);
      return;
    } else if (act === "keep") {
      confirmUndo = null;
    } else if (act === "plus" || act === "del") panel = { t: act === "plus" ? "add" : "del", s: arg, after: arg };
    else if (act === "restore-part" && removal?.key === formKey("undo")) {
      entries = removal.before;
      panel.part = removal.part;
      removal = void 0;
      render();
      $(".part-card button")?.focus();
      return;
    } else if (act === "clear-if") {
      removePart(() => add(T("Runs only if"), [action("if", {})], formKey("if")));
      return;
    } else if (act === "no-loop") {
      removePart(() => setReturn(""));
      return;
    } else if (act === "unlink") {
      removePart(() => linkTo(workflow, panel.s, ""));
      return;
    } else if (act === "ask") {
      add(T("Gate: wait for your decision"), [action("gate", { on: true })], formKey("gate"));
      return;
    } else if (act === "unskill") {
      const skills = skillList();
      skills.splice(Number(arg), 1);
      removePart(() => setSkills(skills));
      return;
    } else if (act === "insert") {
      const title = $("#name").value.trim();
      if (!title) {
        notice = T("Give the step a name.");
        $(".state").textContent = notice;
        return;
      }
      const stage = freeId(title, flow.stages.map((s) => s.name));
      const after = panel.s, source = flow.allSteps.find((s) => s.id === after);
      const reach = [...doc.querySelectorAll("[data-reach]:checked")].map((el) => source.results[Number(el.dataset.reach)]);
      if (source.results.length && !reach.length) {
        $(".state").textContent = T("Pick at least one result. Otherwise no card reaches this step.");
        return;
      }
      const actions = [{ kind: "stage", workflow, stage, after }, { kind: "title", workflow, stage, text: title }, ...reach.map((r) => ({ kind: "result", workflow, stage: after, label: r.name, to: stage }))];
      delete formDrafts[formKey("name")];
      panel = { t: "step", s: stage };
      add(T("Added step “{0}”", title), actions);
      return;
    } else if (act === "delete") {
      const i = flow.steps.findIndex((s) => s.id === panel.s);
      const routes = { ["order:" + flow.steps[i - 1].id]: flow.steps[i + 1]?.id ?? flow.terminal };
      for (const el of doc.querySelectorAll("[data-route-key]")) {
        if (!el.value) {
          $(".state").textContent = T("Choose every line first.");
          return;
        }
        routes[el.dataset.routeKey] = target(el.value);
      }
      if ($("#hand") && !$("#hand").value) {
        $(".state").textContent = T("Choose every line first.");
        return;
      }
      const a = action("delete", { routes, hand: $("#hand")?.value === "-" ? null : $("#hand")?.value ?? null });
      panel = null;
      add(T("Deleted step “{0}”", a.stage), [a]);
      return;
    } else if (act === "route" || act === "unroute") {
      const label = act === "route" ? $("#result").value.trim() : arg;
      if (!label) return;
      if (act === "unroute") {
        removePart(() => add(label, [action("result", { label, to: null })]));
        return;
      }
      const to = target($("#dest").value);
      entries = entries.filter((e) => !(e.error && e.part === "result" && e.actions[0].kind === "result" && e.actions[0].workflow === workflow && e.actions[0].stage === panel.s));
      add(label, [action("result", { label, to })]);
      if (!entries.some((e) => e.error)) {
        delete formDrafts[formKey("result")];
        panel.part = void 0;
        delete panel.dest;
        render();
      }
      return;
    }
    render();
  });
  derive();
  const place = savedPlace();
  if (place) {
    workflow = place.workflow;
    panel = place.stage ? { t: "step", s: place.stage } : place.panel ? { t: place.panel } : null;
  } else if (flow && !phone() && flow.steps.length) panel = { t: "step", s: flow.steps[0].id };
  const resize = () => {
    if ($(".flows")) layoutMap();
    else render(doc.activeElement?.matches("input,textarea"));
  };
  win.addEventListener("resize", resize);
  if (place?.section) {
    const stage = models[workflow].allSteps.find((s) => s.id === panel.s);
    const index = writing(stage).document.rows.findIndex((r) => r.key === place.section);
    if (index >= 0) {
      jumpText(place.section);
    } else render();
  } else render();
  if (host.loadSkills) element.ownerDocument.defaultView.requestAnimationFrame(() => setTimeout(async () => {
    if (destroyed) return;
    try {
      const result = await host.loadSkills();
      if (destroyed) return;
      catalog = result;
      doc.querySelectorAll("[data-skill-note]").forEach((node) => {
        node.textContent = noteText(node.dataset.skillNote);
      });
    } catch {
    } finally {
      loadingSkills = false;
      if (!destroyed && refreshPicker) {
        refreshPicker();
        revealPart();
      }
    }
  }, 0));
  return { openStep: selectPlace, pending: () => !!(offered || entries.length || Object.keys(formDrafts).length || [...pickerStates.values()].some((s) => s.paste || s.file) || feedbackDraft || busy || sending), destroy() {
    popupSize.disconnect();
    observer.disconnect();
    store();
    destroyed = true;
    theme.removeEventListener("change", color);
    win.removeEventListener("resize", resize);
    frame.remove();
  } };
}
export {
  mountWorkflowEditor
};
/*! Lucide 1.95.0
ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

---

The following Lucide icons are derived from the Feather project:

airplay, alert-circle, alert-octagon, alert-triangle, aperture, arrow-down-circle, arrow-down-left, arrow-down-right, arrow-down, arrow-left-circle, arrow-left, arrow-right-circle, arrow-right, arrow-up-circle, arrow-up-left, arrow-up-right, arrow-up, at-sign, calendar, cast, check, chevron-down, chevron-left, chevron-right, chevron-up, chevrons-down, chevrons-left, chevrons-right, chevrons-up, circle, clipboard, clock, code, columns, command, compass, corner-down-left, corner-down-right, corner-left-down, corner-left-up, corner-right-down, corner-right-up, corner-up-left, corner-up-right, crosshair, database, divide-circle, divide-square, dollar-sign, download, external-link, feather, frown, hash, headphones, help-circle, info, italic, key, layout, life-buoy, link-2, link, loader, lock, log-in, log-out, maximize, meh, minimize, minimize-2, minus-circle, minus-square, minus, monitor, moon, more-horizontal, more-vertical, move, music, navigation-2, navigation, octagon, pause-circle, percent, plus-circle, plus-square, plus, power, radio, rss, search, server, share, shopping-bag, sidebar, smartphone, smile, square, table-2, tablet, target, terminal, trash-2, trash, triangle, tv, type, upload, x-circle, x-octagon, x-square, x, zoom-in, zoom-out

The MIT License (MIT) (for the icons listed above)

Copyright (c) 2013-present Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
