// workflow-core/writer/frontmatter.mjs
var keyValue = /^([\p{L}\p{N}_-]+):(?: +(.*))?$/u;
var named = /^[a-z0-9][a-z0-9-]*[a-z0-9]$/;
var reserved = /^(?:true|false|yes|no|on|off|null|nan|inf|y|n)$/i;
var io = ["input-carries", "input-from", "output-results", "output-hands-back"];
var blocks = ["description", "load", "on", "inputs", "outputs", "end"];
var maps = ["on", "inputs", "outputs", "end", "with"];
var strings = (value) => Array.isArray(value) && value.every((item) => typeof item === "string");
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
    const value = Number(text);
    return Number.isSafeInteger(value) ? value : BigInt(text);
  }
  if (/^-?(?:0|[1-9][0-9]*)\.[0-9]+$/.test(text)) {
    const value = Number(text);
    requireValue(Number.isFinite(value), text);
    const normalized = value.toLocaleString("en-US", { useGrouping: false, maximumSignificantDigits: 21 });
    const trim = (v) => v.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "").replace(/^-0$/, "0");
    requireValue(trim(text) === trim(normalized), text);
    return value;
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
    const isBlock = !inStages ? blocks.includes(key) : section2 === "states" && (key === "with" || ["steps", "skills"].includes(key) && text === void 0);
    if (isBlock) {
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
var q = (value) => JSON.stringify(value, (_, v) => typeof v === "bigint" ? { integer: String(v) } : v);
function no(message, kind = "other") {
  throw Object.assign(Error(message), { kind });
}
var io2 = ["input-carries", "input-from", "output-results", "output-hands-back"];
var validName = (s) => typeof s === "string" && /^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(s);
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
function visitBody(rows, first, visit) {
  let fence;
  for (let i = first; i < rows.length; i++) {
    const marker = rows[i].match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim())
        fence = void 0;
    } else if (marker) fence = marker[1];
    else visit(rows[i], i);
  }
  return fence;
}
function sections(page) {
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
  const matches = sections(page).filter((s) => s.name === stage);
  if (strict && (matches.length !== 1 || matches[0].openFence))
    no("missing, duplicated or unclosed stage section", matches.length === 0 ? "other" : "clauses");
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
    if (!validName(stage) || /^(?:true|false|yes|no|on|off|null|nan|inf|[0-9].*)$/i.test(stage))
      no("stage name is not unquoted text", "taken");
    if (idx >= 0) no("stage " + stage + " exists in " + path, "taken");
    const p = a.after ? names.indexOf(a.after) + 1 : states.findIndex((s2) => s2.terminal);
    if (a.after && (!p || states[p - 1].terminal)) no("invalid after");
    const pos = p < 0 ? names.length : p;
    const spans = sections(page);
    if (spans.some((item) => item.name === stage)) no("stage " + stage + " exists in " + path, "taken");
    if (a.after) section(page, a.after, true);
    const next = spans.filter((item) => item.name === names[pos] && item.name);
    const prev = spans.filter((item) => item.name === names[pos - 1] && item.name);
    if (next.length > 1 || !next.length && prev.length !== 1) no("expected one neighbouring stage section");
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
    if (items.some((x) => !/^[A-Za-z0-9_][A-Za-z0-9_.:-]*$/.test(x))) no("invalid skill name");
    if (new Set(items).size !== items.length) no("duplicate skill");
    if (a.skills.some((x) => x.if !== void 0))
      patch("skills", [
        "      skills:",
        ...a.skills.flatMap(
          (x) => x.if === void 0 ? ["        - " + q(x.name)] : ["        - skill: " + q(x.name), "          if: " + q(x.if)]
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
    const vals = {
      calls: a.none ? void 0 : a.to,
      wait: a.none ? void 0 : !!a.wait,
      "on-result": a.on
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
      const block = a.with ? ["      with:", ...Object.entries(a.with).map(([k, v]) => "        " + k + ": " + q(v))] : [];
      const i = pos("with");
      if (i < 0) block.forEach((line) => insert(end, line));
      else if (q(s.with) !== q(a.with)) {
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
    const hasSection = sections(page).some((span2) => span2.name === stage);
    const old = section(page, stage, kind !== "no-loop" || hasSection), target = kind === "back-to" ? a.to : s["feedback-to"];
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
        const { index, value } = found[0];
        const lead = value.match(/^`([^`]*)`/);
        const holds = lead ? lead[1] === String(v) : value.split(/[^\w-]+/).includes(String(v));
        if (kind === "tell" || !holds) {
          const lines = old.split("\n");
          lines[index] = line;
          next = lines.join("\n");
        }
      } else {
        const body = old.trimEnd();
        next = body + (body.split("\n").at(-1).startsWith("- ") ? "\n" : "\n\n") + line + (old.slice(body.length) || "\n");
      }
    }
    if (!old || old === next) return src();
    const span = sections(src()).find((item) => item.name === stage);
    rows.splice(span.start, span.end - span.start, ...next.split("\n"));
    return src();
  }
  return src();
}

// workflow-core/editor/compare.mjs
var stable = (value) => JSON.stringify(value, (_, item) => {
  if (typeof item === "bigint") return String(item);
  if (item && typeof item === "object" && !Array.isArray(item))
    return Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]]));
  return item;
});
function parts(path, text) {
  if (text == null) return /* @__PURE__ */ new Map();
  const flow = read({ path, text });
  const rows = text.replaceAll("\r\n", "\n").split("\n");
  const spans = sections(rows.join("\n"));
  const sectionText = (span) => rows.slice(span.start + 1, span.end).join("\n").trim();
  const heading = spans.find((span) => /^# /.test(rows[span.start]));
  const items = /* @__PURE__ */ new Map([
    ["@start", { from: flow["input-from"], brings: flow["input-carries"], inputs: flow.inputs, on: flow.on }],
    ["@end", { results: flow["output-results"], leaves: flow["output-hands-back"], outputs: flow.outputs, end: flow.end }],
    ["@wf", { title: heading && rows[heading.start].slice(2), purpose: heading && sectionText(heading), description: flow.description, load: flow.load, defaults: flow.defaults }]
  ]);
  for (const stage of flow.stages) {
    const span = spans.find((item) => item.name === stage.name);
    const { name: name2, title, description, skills, gate, calls, wait, with: give, results, "on-result": back, ...rest } = stage;
    const routes = flow.lines.filter((line) => line.kind === "transition" && line.from === name2);
    items.set(name2, {
      title,
      what: description,
      how: span && sectionText(span),
      skills,
      ask: gate,
      call: { calls, wait, give },
      results: { results, back, routes },
      ...rest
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

// workflow-core/editor/workflows.mjs
function freeId(title, taken, fallback = "step") {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const base = /^[a-z][a-z0-9-]*[a-z0-9]$/.test(slug) && !/^(true|false|yes|no|null|nan|inf|on|off)$/.test(slug) ? slug : fallback;
  let id = base, n = 2;
  while (taken.includes(id)) id = base + "-" + n++;
  return id;
}
function summary(text) {
  return text.replace(/!?\[([^\]]*)\]\([^)]+\)/g, "$1").replace(/^\s{0,3}#{1,6}\s+|^\s*>\s?/gm, "").replace(/(`+)(.*?)\1/g, "$2").replace(/(\*\*|__|\*)(.*?)\1/g, "$2");
}
function allWorkflows(models, { T, esc: esc2, button: button2, canMake, dirty }) {
  const names = Object.keys(models), links = (f) => models[f].steps.filter((s) => s.calls && models[s.calls]);
  if (!names.length) return `<div class="empty"><h2>${T("No workflows in this project")}</h2><p>${T("A workflow is the steps a card goes through.")}</p>${canMake ? button2("new", T("New workflow"), "", false, "pri") : ""}</div>`;
  const order = [], visit = (f) => {
    if (order.includes(f)) return;
    order.push(f);
    links(f).forEach((s) => visit(s.calls));
  };
  names.filter((f) => !names.some((source) => links(source).some((s) => s.calls === f))).forEach(visit);
  names.forEach(visit);
  return '<div class="flows">' + order.map((f) => `<div class="fcol"><button class="fcard" data-act="flow" data-arg="${esc2(f)}">${dirty.has(f) ? '<span class="tags"><span class="tag new">' + T("Edited, not saved") + "</span></span>" : ""}<b>${esc2(models[f].title)}</b><span class="dim">${esc2(summary(models[f].purpose || models[f].description || ""))}</span><span>${T(models[f].steps.length === 1 ? "{0} step" : "{0} steps", models[f].steps.length)}</span></button>${links(f).map((s) => `<button class="hand" data-act="goto" data-arg="${esc2(f + "/" + s.id)}">${esc2(s.title)} → ${esc2(models[s.calls].title)} <span class="dim">${T(s.wait ? "waits for the result" : "does not wait")}</span></button>`).join("")}</div>`).join("") + "</div>";
}

// workflow-core/editor/editor.css
var editor_default = ':root{--bg:#f6f6f4;--card:#fff;--ink:#1c1c1a;--dim:#62625d;--line:#d8d8d3;--edge:#8b8b85;--soft:#efefec;--accent:#1c1c1a;--on-accent:#fff;--ask:#a6500a;--ask-bg:#fdf3ea;--call:#6a3fc4;--back:#0c7265;--warn:#a3341b;--warn-bg:#fdf0ec;--new:#1756c4;--focus:#1756c4;--host:#ebebe8}\n.review{--bg:#fafafb;--line:#dfe3eb;--host:#f2f3f6;--accent:#8a5a00}\n.dark{--bg:#151514;--card:#1f1f1e;--ink:#f0f0ec;--dim:#a9a9a2;--line:#3a3a37;--edge:#84847d;--soft:#2a2a28;--accent:#f0f0ec;--on-accent:#151514;--ask:#f0a35e;--ask-bg:#2e2319;--call:#b69af5;--back:#4fc4b2;--warn:#f39a83;--warn-bg:#33201b;--new:#8db6ff;--focus:#8db6ff;--host:#0e0e0d}\n.review.dark{--bg:#050506;--card:#141519;--line:#2c2f38;--soft:#20222a;--host:#17181c;--accent:#ffd479;--on-accent:#1b1400}\n*{box-sizing:border-box}html,body{height:100%;margin:0}body{display:flex;flex-direction:column;background:var(--bg);color:var(--ink);font:14px/1.45 -apple-system,BlinkMacSystemFont,"PingFang TC",system-ui,sans-serif;overflow:hidden}\nh1{font-size:18px;margin:0}h2{font-size:16px;margin:0;overflow-wrap:anywhere}h3{font-size:14px;margin:0}p{margin:6px 0}\n.row{display:flex;gap:8px;align-items:center}.wrap{flex-wrap:wrap}.sp{flex:1}.grow{flex:1;min-width:0;overflow-wrap:anywhere}.dim{color:var(--dim);font-size:12.5px}\n.btn,select{font:inherit;color:var(--ink);background:var(--card);border:1px solid var(--edge);border-radius:7px;padding:6px 12px;cursor:pointer;min-height:34px;max-width:100%}.btn.s{padding:3px 9px;font-size:13px;min-height:28px;white-space:nowrap}.btn:hover:not(:disabled),select:hover{background:var(--soft)}\n.btn:disabled{color:var(--dim);border-color:var(--line);background:var(--soft);cursor:not-allowed}.btn.pri:not(:disabled){background:var(--accent);border-color:var(--accent);color:var(--on-accent)}.btn.dang:not(:disabled){color:var(--warn);border-color:var(--warn)}.btn.x{border:0;background:none;padding:2px 7px;min-height:26px;font-size:16px;color:var(--dim)}\nselect.big{font-weight:650;font-size:17px;border-color:transparent;background:none;padding-left:4px}select.unset{color:var(--dim)}\n:focus-visible{outline:2.5px solid var(--focus);outline-offset:2px}\n.sample{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:6px 12px;font-size:12.5px;background:repeating-linear-gradient(135deg,var(--soft) 0 9px,var(--bg) 9px 18px);border-bottom:1px dashed var(--edge);flex:none}\n.app{flex:1;min-height:0;display:flex;flex-direction:column}.host{display:flex;gap:10px;align-items:center;background:var(--host);border-bottom:1px solid var(--line);padding:7px 16px;flex:none}\n.body{flex:1;display:flex;min-height:0}.main{flex:1;min-width:0;display:flex;flex-direction:column}header{padding:8px 16px;border-bottom:1px solid var(--line);background:var(--card)}\n.state{display:flex;gap:10px;align-items:center;padding:7px 16px;background:var(--soft);border-bottom:1px solid var(--line);min-height:40px}.mid{flex:1;display:flex;min-height:0}\n.cv{flex:1;min-width:0;overflow:auto;position:relative}.draw{position:relative;margin:0 auto}.draw svg{position:absolute;inset:0}\nsvg path{stroke:var(--edge);stroke-width:1.4;fill:none}svg .back{stroke:var(--back);stroke-dasharray:5 4}svg .faint{stroke:var(--line)}marker path{fill:var(--edge);stroke:none}marker.back path{fill:var(--back);stroke:none}marker.faint path{fill:var(--line)}\n.pill,.node,.plus,.fcard,.hand,.fb{font:inherit;color:var(--ink);text-align:left;cursor:pointer}.pill{position:absolute;height:44px;border:1px solid var(--edge);border-radius:22px;background:var(--soft);padding:0 18px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.node{position:absolute;border:1px solid var(--edge);border-radius:9px;background:var(--card);padding:9px 12px;display:flex;flex-direction:column;justify-content:center}.node b,.node>.dim{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;width:100%}.node.asks{border-color:var(--ask);background:var(--ask-bg)}.node.call{border-left:4px solid var(--call)}\n.node:hover,.pill:hover{border-color:var(--ink)}.node.on,.pill.on{box-shadow:0 0 0 2px var(--ink);border-color:var(--ink)}\n.tags{position:absolute;right:9px;top:-12px;display:flex;gap:4px}.tag{font-size:11.5px;line-height:18px;border:1px solid var(--edge);border-radius:9px;background:var(--card);padding:0 7px;white-space:nowrap;color:var(--ink)}.tag.ask{color:var(--ask);border-color:var(--ask)}.tag.new{color:var(--new);border-color:var(--new)}.tag.ver{color:var(--back);border-color:var(--back)}\n.plus{position:absolute;width:26px;height:26px;border:1px solid var(--edge);border-radius:50%;background:var(--card);padding:0;text-align:center;font-size:17px;line-height:22px}.plus:hover,.plus.on{background:var(--ink);color:var(--card)}\n.lbl{position:absolute;font-size:12.5px;line-height:16px;width:90px;color:var(--dim);overflow-wrap:anywhere}.lbl.l{text-align:right;color:var(--back)}.lbl.m{width:max-content;transform:translateY(-50%);background:var(--bg);padding:2px 4px}.lbl.warn{color:var(--warn);font-style:italic}\n.side{width:360px;flex:none;border-left:1px solid var(--line);background:var(--card);overflow:auto;padding:0 16px 20px}.side[hidden]{display:none}.phead{position:sticky;top:0;background:var(--card);padding:12px 0 8px;border-bottom:1px solid var(--line);z-index:2}.phead .wrap{margin-top:4px}\n.sec{border-top:1px solid var(--line);padding:10px 0}.field{display:block;padding:9px 0 4px}.field.gone{display:none}.lab{font-size:12.5px;color:var(--dim);margin-bottom:4px;display:block}.lab.gap{margin-top:12px}\n.bad{color:var(--warn);font-size:12.5px;margin:2px 0}.bad:empty{display:none}.block{display:block}.skill{border:1px solid var(--line);border-radius:7px;padding:4px 6px 6px 10px;margin:5px 0}.tag.prob{background:var(--warn);border-color:var(--warn);color:var(--card);font-weight:700}.inside{margin-left:22px}.state:empty{display:none}.dialog ul{margin:0;padding-left:20px}.item .grow{padding:3px 0}\ninput:not([type=checkbox],[type=radio]),textarea{font:inherit;width:100%;color:var(--ink);background:var(--bg);border:1px solid var(--edge);border-radius:7px;padding:7px 9px;min-height:34px;resize:vertical}input.mini{flex:1;width:auto;min-width:90px}\n.res{margin:5px 0}.res select{max-width:190px}.warnrow{background:var(--warn-bg);color:var(--ink);border-left:3px solid var(--warn);padding:6px 8px;border-radius:0 6px 6px 0}.chip{border:1px solid var(--line);background:var(--soft);border-radius:7px;padding-left:9px;font-size:13px}.item{border:1px solid var(--line);border-radius:7px;padding:3px 4px 3px 10px;margin:4px 0}\n.radio{display:flex;flex-direction:column;gap:4px;margin:8px 0}.check{display:flex;gap:8px;align-items:center;cursor:pointer}.check.two{align-items:flex-start;margin:8px 0}.check.two .dim{display:block}.said{font-size:13px}.said #said{background:var(--soft);border-left:3px solid var(--call);padding:7px 9px;border-radius:0 6px 6px 0}\nfooter{border-top:1px solid var(--line);background:var(--card);padding:8px 16px;flex:none}footer:empty{display:none}.drawer{max-height:190px;overflow:auto;margin-bottom:8px}.drawer .row{padding:4px 0}.drawer .warnrow{padding:6px 8px}.why{max-width:420px;overflow:hidden;text-overflow:ellipsis}\n.fbcol{width:270px;flex:none;border-left:1px solid var(--line);background:var(--host);padding:12px;overflow:auto}.fbcol:empty{display:none}.fb{display:flex;flex-direction:column;align-items:flex-start;gap:4px;width:100%;background:var(--card);border:1px solid var(--line);border-radius:8px;padding:9px;margin-top:8px}.fb[data-act=noop]{cursor:default}.compose{margin-top:14px;display:grid;gap:6px}\n.flows{display:flex;gap:14px;padding:40px 28px;align-items:flex-start}.fcol{width:290px;flex:none}.fcard{position:relative;display:flex;flex-direction:column;gap:3px;width:100%;border:1px solid var(--edge);border-radius:10px;background:var(--card);padding:14px}.fcard:hover{border-color:var(--ink)}.hand{display:flex;flex-direction:column;width:calc(100% - 14px);margin:8px 0 0 14px;border:1px solid var(--line);border-left:4px solid var(--call);border-radius:8px;background:var(--card);padding:8px 10px}.farrow{padding-top:30px;color:var(--dim);font-size:18px}\n.empty{text-align:center;padding-top:150px}.veil{position:fixed;inset:0;background:#0007;display:grid;place-items:center;z-index:20;padding:16px}.dialog{background:var(--card);border-radius:12px;padding:20px;width:min(640px,100%);max-height:88vh;display:flex;flex-direction:column;gap:8px;align-items:flex-start}.dialog .row{flex-wrap:wrap}pre{margin:0;width:100%;overflow:auto;background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:12px;font:12.5px/1.5 ui-monospace,Menlo,monospace;white-space:pre-wrap}\n#toast span{position:fixed;left:50%;bottom:calc(var(--foot,58px) + 14px);transform:translateX(-50%);background:var(--ink);color:var(--card);border-radius:9px;padding:9px 16px;z-index:30;max-width:90vw}\n.sheet{position:fixed;inset:0;background:var(--card);z-index:15;padding:16px}.wide{display:flex;width:100%;border:0;border-bottom:1px solid var(--line);border-radius:0;min-height:52px;text-align:left;align-items:center}\n@media(max-width:759px){.btn,.btn.s,select,input:not([type=checkbox],[type=radio]){min-height:44px}.btn.x{min-width:44px;min-height:44px}.check,.radio label{min-height:44px;align-items:center;display:flex;gap:8px}.sample{font-size:11px;flex-wrap:nowrap;overflow-x:auto}.sample .btn{min-height:28px;font-size:12px}.host{display:none}header{padding:7px 10px}header select{flex:1 1 0;min-width:0;padding-left:8px;font-weight:650}.state{padding:7px 12px}.cv{padding:0 14px}.plus{width:44px;height:44px;line-height:40px}header .sp{display:none}\n.side{position:absolute;inset:0;width:100%;z-index:5;border:0}.mid{position:relative}.fbcol{display:none;position:fixed;inset:0;width:100%;z-index:12}.fbon .fbcol{display:block}.flows{flex-direction:column;padding:24px 0}.fcol{width:100%}.farrow{display:none}.why{flex-basis:100%;order:9}footer{padding:8px 10px}.barrow .btn{padding:6px 9px;font-size:13px}}\n\n.btn{white-space:nowrap}.side fieldset{min-width:0}.sec .row.wrap select{max-width:100%}\n\n.fbcol[hidden]{display:none}.main,.mid{min-width:0}.draw{max-width:none;flex:none}.cv{overflow:auto;overscroll-behavior:contain}.compose label{display:block}\n\n.flows{flex-wrap:wrap}.fcol{max-width:100%}.fcard>.dim{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}\n.side>.field+.sec{margin-top:8px}.side>.field+.btn{margin-top:8px}\n';

// workflow-core/editor/canvas.mjs
function canvas({ flow, phone, innerWidth, locked, stepName, T, esc: esc2, S, host, issues, flag, titleOf }) {
  const w = flow(), edit2 = !locked(), n = w.steps.length, H = 64, GAP = 50, W = phone() ? Math.min(300, innerWidth - 56) : 256;
  const under = (s) => s.results.map((r) => `${r.name} → ${stepName(r.to)}`), rowsOf = (s) => under(s).reduce((t, l) => t + Math.ceil(l.length * 6.8 / (W - 56)), 0), gaps = w.steps.map((s) => phone() ? Math.max(70, rowsOf(s) * 16 + 34) : GAP);
  const y = (i) => 24 + 44 + 35 + i * H + gaps.slice(0, i).reduce((a, b) => a + b, 0), end = y(n), idx = (id) => id === "end" ? n : w.steps.findIndex((s) => s.id === id);
  const jumps = [];
  if (!phone()) w.steps.forEach((s, i) => s.results.forEach((r) => {
    const j = idx(r.to);
    if (j >= 0 && j !== i + 1) jumps.push({ i, j, name: r.name, side: j > i ? 1 : -1 });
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
  const left = lane(-1), right = lane(1), LW = 118, x = phone() ? 0 : Math.max(24 + left * LW, 24), cx = x + W / 2, total = x + W + right * LW + 40;
  const line = (d, c = "") => L.push(`<path d="${d}" class="${c}" marker-end="url(#ar${c})"/>`);
  line(`M${cx} 68V${y(0) - 4}`);
  w.steps.forEach((s, i) => {
    const direct = !s.results.length || s.results.some((r) => idx(r.to) === i + 1);
    if (direct || edit2) line(`M${cx} ${y(i) + H}V${(i + 1 < n ? y(i + 1) : end) - 4}`, direct ? "" : "faint");
  });
  let out = "";
  jumps.forEach((q2, m) => {
    const a = y(q2.i) + (q2.side < 0 ? 40 + q2.k * 9 % 18 : 24 + q2.k * 9 % 18), b = q2.j === n ? end + 22 : y(q2.j) + 20 + q2.k * 9 % 24;
    const px = q2.side < 0 ? x - 20 - q2.k * LW : x + W + 22 + q2.k * LW, ex = q2.side < 0 ? x : x + W;
    line(`M${ex} ${a}H${px}V${b}H${ex + (q2.side < 0 ? -4 : 4)}`, q2.side < 0 ? "back" : "");
    const mid = (a + b) / 2 - 16, to = q2.j === n ? T("End") : w.steps[q2.j].title;
    out += `<div class="lbl ${q2.side < 0 ? "l" : "r"}" data-dc-id="line-${m}" title="${esc2(q2.name)} → ${esc2(to)}" style="top:${mid}px;${q2.side < 0 ? `left:${px - LW + 24}px` : `left:${px + 6}px`}">${esc2(q2.name)}</div>`;
  });
  const bad = issues;
  const tags = (s) => {
    const t = bad.some((b) => b.s === s.id) ? [`<span class="tag prob" title="${T("Problem")}" aria-label="${T("Problem")}">!</span>`] : [], c = s.feedbackCount, d = s.difference, f = flag(s.id);
    if (host.runs && s.cards) t.push(`<span class="tag" data-act="cards" data-arg="${esc2(s.id)}">${T(s.cards === 1 ? "{0} card" : "{0} cards", s.cards)}</span>`);
    if (s.blocked) t.push(`<span class="tag prob">${T("Blocked")} ${s.blocked}</span>`);
    if (host.feedback && c) t.push(`<span class="tag">${c} comment${c > 1 ? "s" : ""}</span>`);
    if (d && d.kind !== "gone" && !f) t.push(`<span class="tag ver">${d.kind === "new" ? "New" : "Changed"}</span>`);
    if (s.ask) t.push(`<span class="tag ask">${T("Asks you")}</span>`);
    if (f) t.push(`<span class="tag new">${T(f)}</span>`);
    return t.length ? `<span class="tags">${t.join("")}</span>` : "";
  };
  const on = (t, s) => S.panel && S.panel.t === t && S.panel.s === s ? " on" : "";
  const names = w.from.map((k) => {
    if (k === "person") return T("a person");
    const [f] = k.split("/");
    return titleOf(f);
  });
  out += `<button class="pill${on("start")}" data-dc-id="start" data-act="start" style="left:${x}px;top:24px;width:${W}px"><b>${T("Start")}</b> <span class="dim">${esc2(T("from {0}", [...new Set(names)].join(", ") || T("nobody yet")))}</span></button>`;
  w.steps.forEach((s, i) => {
    const call = s.call && titleOf(s.call.to);
    out += `<button class="node${on("step", s.id)}${s.call ? " call" : ""}${s.ask ? " asks" : ""}${bad.some((b) => b.s === s.id) ? " flawed" : ""}" data-dc-id="step-${esc2(s.id)}" data-act="step" data-arg="${esc2(s.id)}" style="left:${x}px;top:${y(i)}px;width:${W}px;height:${H}px">${tags(s)}<b>${esc2(s.title.trim() || T("Unnamed step"))}</b><span class="dim">${esc2(call ? T("Hands to: {0}", call) + " ↗" : s.excerpt || (s.filler ? "" : T("Nothing says how it is done.")))}</span></button>`;
    const here = s.results.filter((r) => idx(r.to) === i + 1).map((r) => r.name), un = i + 1 < n && !w.steps.some((source) => source.results.some((r) => r.to === w.steps[i + 1].id)) && !!s.results.length;
    const label = phone() ? under(s).map(esc2).join("<br>") : esc2(here.join(", ")), G = gaps[i];
    if (edit2) out += `<button class="plus${S.panel && S.panel.t === "add" && S.panel.after === s.id ? " on" : ""}" data-dc-id="plus-${esc2(s.id)}" data-act="plus" data-arg="${esc2(s.id)}" aria-label="${esc2(T("Add a step after {0}", s.title))}" style="left:${phone() ? 0 : cx - 13}px;top:${y(i) + H + G / 2 - (phone() ? 26 : 15)}px">+</button>`;
    if (label || un) out += `<div class="lbl m${un ? " warn" : ""}" style="left:${phone() ? 52 : cx + 19}px;top:${y(i) + H + G / 2 - (phone() ? 5 : 1)}px;max-width:${phone() ? W - 52 : W / 2 - 1}px">${un ? T("no result leads here yet") : label}</div>`;
  });
  out += `<button class="pill${on("end")}" data-dc-id="end" data-act="end" style="left:${x}px;top:${end}px;width:${W}px"><b>${T("End")}</b> <span class="dim">${esc2(w.results.join(", "))}</span></button>`;
  const mk = (c) => `<marker id="ar${c}" class="${c}" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto"><path d="M0 0L8 4L0 8z"/></marker>`;
  return `<div class="draw" style="width:${phone() ? W : total}px;height:${end + 76}px">${phone() ? "" : `<svg width="${total}" height="${end + 70}" aria-hidden="true"><defs>${mk("")}${mk("back")}${mk("faint")}</defs>${L.join("")}</svg>`}${out}</div>`;
}

// workflow-core/editor/words.mjs
var ZH = {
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
  "new, will be {0}": "新的，會存成 {0}",
  "the file changed on disk. Your changes are kept: {0}.": "檔案在別處被改過。你的修改都還在：{0} 項。",
  "Continue on the new file": "接到新的檔案",
  "Your changes that need a choice: {0}": "要你選的修改：{0} 項",
  "Make the choice first": "先選好才能存",
  "Continue first": "先按上面的接續",
  "Start": "開始",
  "End": "結束",
  "from {0}": "來自：{0}",
  "a person": "人",
  "nobody yet": "還沒有人",
  "Asks you": "問你",
  "New, not saved": "新的，還沒存",
  "Edited, not saved": "改過，還沒存",
  "Needs a choice": "要你選",
  "{0} card": "{0} 張卡",
  "{0} cards": "{0} 張卡",
  "Hands to: {0}": "交給：{0}",
  "no result leads here yet": "還沒有結果走到這裡",
  "Add a step after {0}": "在「{0}」後面加一步",
  "Step {0}": "第 {0} 步",
  "Name": "名稱",
  "What it does": "做什麼",
  "How it is done": "怎麼做",
  "Skills": "要用的 skill",
  "Add": "加入",
  "Skill name": "skill 名稱",
  "When to use it": "什麼時候用",
  "always": "每次都用",
  "when {0}": "{0} 時用",
  "Hands to another workflow": "交給別的流程",
  "Not handed over": "不交給別的流程",
  "Wait, and use its result": "等它的結果",
  "Do not wait": "不等",
  "What the new card gets": "新的卡會拿到",
  "Who does it (set by Spacedock)": "誰做（由 Spacedock 決定）",
  "The worker already on this card": "這張卡原本的工作者",
  "{0}, through its own steps": "「{0}」，照它自己的步驟",
  "Where results go": "結果去哪",
  "No stated results. The card goes to the next step.": "沒有寫明結果，做完就到下一步。",
  "Add a result": "加一個結果",
  "Result name": "結果名稱",
  "Remove result {0}": "拿掉結果「{0}」",
  "Choose a step": "選一個步驟",
  "Ask me before the card goes on": "往下走之前先問我",
  "When it goes wrong": "出問題時",
  "Try again up to": "最多重試",
  "times, then": "次，然後",
  "ask me": "問我",
  "stop the card": "停下這張卡",
  "think again from the start": "回頭重想",
  "Delete step": "刪除步驟",
  "The first step cannot be deleted.": "第一步不能刪除。",
  "A card is at this step. Move it on first.": "有卡停在這一步，先讓它往下走。",
  "Show the card": "看那張卡",
  "The agent reads this line in the step:": "agent 在這一步會讀到：",
  "Add a step": "加一步",
  "Between {0} and {1}": "在「{0}」和「{1}」之間",
  "Which results go on to {0}?": "哪些結果會接到「{0}」？",
  "Which results lead to the new step?": "哪些結果會走到新步驟？",
  "Goes to {0} today.": "現在去「{0}」。",
  "Ends the card today. Tick it and the card goes on instead.": "現在會結束這張卡；勾了就會繼續往下走。",
  "Pick at least one result. Otherwise no card reaches this step.": "至少勾一個，不然沒有卡會走到這一步。",
  "Give the step a name.": "請先取名字。",
  "Delete “{0}”?": "要刪除「{0}」嗎？",
  "Choose where each result goes instead.": "選好這些結果改去哪裡。",
  "Next in order: {0}": "照順序是：{0}",
  "{0} gets its cards from this step. Who hands to it instead?": "「{0}」的卡是這一步交過去的，改由誰交？",
  "Choose a step, or none": "選一個步驟，或都不交",
  "None: it gets no cards from here": "都不交：它不會再從這裡收到卡",
  "Choose every line first.": "每一項都選好才能刪。",
  "Nothing leads here by name. The card goes on to {0}.": "沒有結果指名走到這裡。卡會直接到「{0}」。",
  "Who opens a card here": "誰會開卡到這裡",
  "A person": "人",
  "Remove {0}": "拿掉「{0}」",
  "Connect a step of another workflow": "接上別的流程的某一步",
  "Choose": "請選擇",
  "What a card must bring": "卡要帶什麼來",
  "Where cards come from": "卡片從哪裡來",
  "How a card finishes": "卡片怎麼結束",
  "Results it can end with": "可以用哪些結果結束",
  "What it leaves": "留下什麼",
  "Go on to another workflow": "接著到別的流程",
  "Choose a workflow": "選一個流程",
  "Adds one last step before End that opens the new card.": "會在結束之前加一步，由它開新的卡。",
  "Hand to {0}": "交給「{0}」",
  "New workflow…": "新流程…",
  "What it is for": "用來做什麼",
  "What comes in is set on Start. What goes out is set on End.": "收什麼在「開始」設定，交出什麼在「結束」設定。",
  "Workflow name": "流程名稱",
  "First step": "第一步",
  "Will be saved as {0}": "會存成 {0}",
  "Create": "建立",
  "No workflows in this project": "這個專案還沒有流程",
  "A workflow is the steps a card goes through.": "流程就是一張卡要走過的步驟。",
  "Workflows here: {0}. Open one to edit it.": "這裡有 {0} 個流程，點一個打開。",
  "Describe how to do this step.": "寫下這一步要怎麼做。",
  "{0} step": "{0} 步",
  "{0} steps": "{0} 步",
  "Loading…": "讀取中…",
  "Saving…": "存檔中…",
  "the file could not be written. Your changes are kept: {0}.": "檔案寫不進去。你的修改都還在：{0} 項。",
  "Try again": "再試一次",
  "This page cannot be read": "這一頁讀不出來",
  "Line 14 is not in a form this editor knows. The file was not changed.": "第 14 行的寫法編輯器看不懂。檔案沒有被動過。",
  "Save writes {0}": "存檔會寫入 {0}",
  "The other save changed: {0}": "別人那次存檔改了：{0}",
  "Extensions: {0}": "擴充：{0}",
  "What the new card gets ({0})": "新的卡會拿到（{0}）",
  "You and the other save both changed this. Theirs: “{0}”": "你和別人都改了這裡。對方寫的是「{0}」",
  "Keep mine": "留我的",
  "Use theirs": "用對方的",
  "Make a choice for each marked change": "標紅的修改都要選",
  "Undo, with its edits: {0}": "復原，連同它的修改：{0} 項",
  "Drop, with its edits: {0}": "放棄，連同它的修改：{0} 項",
  "Remove “{0}” and what you wrote in it?": "要拿掉「{0}」和你寫在裡面的內容嗎？",
  "These go too:": "這些會一起不見：",
  "Remove them": "都拿掉",
  "Keep them": "留著",
  "No step can be added before the first step.": "第一步之前不能加步驟。",
  "Every workflow already uses this name.": "每個流程都已經用了這個名字。",
  "Unnamed step": "還沒取名的步驟",
  "It has no name.": "還沒取名。",
  "What you wrote in this step goes too.": "你在這一步寫的內容會一起不見。",
  "Another step has this name.": "已經有一步叫這個名字。",
  "Another workflow has this name.": "已經有流程叫這個名字。",
  "Give the workflow a name.": "請先取流程名稱。",
  "Fix the name first": "先把名稱改好",
  "Results are one English word each; a space becomes -. Not usable: {0}": "每個結果是一個英文字，空格會變成 -。不能用：{0}",
  "The agent reports one of these words.": "agent 會回報其中一個字。",
  "Until your last save it handed to {0}. {0} gets no cards from this step now.": "上次存檔時它會交給「{0}」。現在「{0}」不會再從這一步收到卡。",
  "{0} no longer hands over. The step stays there and needs a way of working.": "「{0}」不再交過來。那一步還在，要補上怎麼做。",
  "Nobody opens a card here.": "沒有人會開卡到這裡。",
  "Nothing says how it is done.": "沒寫怎麼做。",
  "waits for the result": "會等結果",
  "does not wait": "不等結果",
  "Problem": "有問題",
  "result": "結果",
  "Problems: {0}": "問題：{0}",
  "No problems": "沒有問題",
  "Unsaved changes: {0}": "還沒存：{0} 項",
  "No unsaved changes": "沒有還沒存的修改",
  "You can still save. Problems stay listed.": "還是可以存，問題會繼續列著。",
  "Open step": "打開那一步",
  "Open": "打開",
  "No result leads here.": "沒有任何結果走到這裡。",
  "No line says where “{0}” goes.": "沒寫「{0}」要去哪裡。",
  "It hands to {0}, which is not here.": "它要交給 {0}，但找不到這個流程。",
  "Added step “{0}”": "加了步驟「{0}」",
  "Deleted step “{0}”": "刪了步驟「{0}」",
  "{0}: {1}": "{0}：{1}",
  "“{0}” goes to {1}": "「{0}」改去「{1}」",
  "removed result “{0}”": "拿掉結果「{0}」",
  "hands to {0}": "交給「{0}」",
  "no longer hands over": "不再交給別的流程",
  "New workflow “{0}”": "新流程「{0}」",
  "who opens a card": "誰會開卡",
  "Writes {0}": "會寫入 {0}",
  "This step is no longer here.": "這一步已經不在了。",
  "There is no “{0}” any more. Reach the step from": "已經沒有「{0}」了。改由哪個結果走到這一步：",
  "Saved: {0}": "已存：{0}",
  "Extensions": "擴充",
  "name": "名稱",
  "More": "更多"
};

// workflow-core/writer/actions.mjs
var pathOf = (name2) => `docs/${name2}/README.md`;
var namePattern = /^[a-z0-9][a-z0-9-]*[a-z0-9]$/;
var legacy = new Set(
  "add stage io call describe if gate skills branch back-to rounds on-limit tell no-loop".split(" ")
);
function requireEdit(condition, message, kind = "other") {
  if (!condition) throw Object.assign(Error(message), { kind });
}
function name(value) {
  requireEdit(typeof value === "string" && namePattern.test(value), "invalid workflow or stage name");
  return value;
}
function oneLine(value) {
  requireEdit(
    typeof value === "string" && value.trim() && !/[\r\n\v\f\x1c-\x1e\x85\u2028\u2029]/.test(value),
    "expected one line"
  );
  return value.trim();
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
    const spans = sections(rows.join("\n")).filter((s) => s.name === stage);
    requireEdit(spans.length === 1 && (repair || !spans[0].openFence), "missing, duplicated or unclosed stage section", "clauses");
    if (repair && spans[0].openFence) {
      const next = rows.findIndex((line, i) => i > spans[0].start && /^ {0,3}#{1,3}\s/.test(line));
      if (next >= 0) spans[0].end = next;
    }
    if (repair) {
      const all = sections(rows.join("\n"));
      let next = all.find((part) => part.start === spans[0].end);
      while (next?.name && all.some((part) => part.name === next.name && part.start < spans[0].start)) {
        spans[0].end = next.end;
        next = all.find((part) => part.start === next.end);
      }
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
  opener(target, workflow, stage, admit) {
    const key = workflow + "/" + stage;
    const model = this.model(target);
    const listed = model.on?.workflow_call?.from ?? [];
    requireEdit(Array.isArray(listed), "invalid workflow_call.from");
    const keys = listed.map((entry) => typeof entry === "string" ? entry : entry.flow + "/" + entry.step);
    const from = model["input-from"] ?? [
      ...keys,
      ...(model.on?.schedule ?? []).map((entry) => "outside: " + entry.name),
      ...model.on && Object.hasOwn(model.on, "workflow_dispatch") ? ["person"] : []
    ];
    const marker = "# de flow: inferred input-from";
    const original = this.page(target);
    if (from.includes(key) !== admit || !model["input-from"] && admit) {
      const keep = from.filter((entry) => entry !== key);
      this.field({ kind: "io", workflow: target, from: admit ? [...keep, key] : keep });
      if (!model["input-from"]) this.patch(target, /^input-from:/m, () => marker + " " + JSON.stringify(from) + "\ninput-from:");
      if (!admit && original.split(/\r?\n/).includes(marker + " " + JSON.stringify(keep))) {
        const inferred = [...keys.filter((who) => who !== key), ...(model.on?.schedule ?? []).map((entry) => "outside: " + entry.name), ...model.on && "workflow_dispatch" in model.on ? ["person"] : []];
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
    const pair = ["      - flow: " + workflow, "        step: " + stage];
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
      this.opener(to, workflow, stage, true);
    } else if (state.calls) this.opener(state.calls, workflow, stage, false);
    this.field(linking ? { ...action, kind: "call" } : { kind: "call", workflow, stage, none: true });
    this.section(workflow, stage, (_, heading, body) => {
      const rows = body.split("\n");
      for (const { index } of clauses(body).filter((c) => c.key === "hands to").reverse())
        rows.splice(index, rows[index + 1] === "" ? 2 : 1);
      const kept = rows.join("\n");
      if (!linking) return heading + kept;
      const clause = `- **hands to:** Open a card in ${to} (\`${to}\`). ${action.wait ? "Wait for its result." : "Do not wait for it."}

`;
      return heading + kept + (kept && !kept.endsWith("\n") ? "\n" : "") + clause;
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
    const { workflow, stage, to } = action, label = oneLine(action.label);
    requireEdit(to == null || model.stages.some((s) => s.name === to), "choose a surviving step");
    const transitions = model.lines.filter((l) => l.kind === "transition");
    const matches = transitions.filter((l) => l.from === stage && l.label === label);
    requireEdit(matches.length <= 1, "result has more than one line");
    const answer = state["on-result"]?.some((p) => p.split("=")[0] === label);
    if (answer || state.wait && this.model(state.calls)["output-results"]?.includes(label)) {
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
      const rows = ["    - from: " + stage, "      to: " + to, "      label: " + JSON.stringify(label)];
      if (transitions.length) this.item(workflow, "transitions", transitions.length - 1, (last) => [...last, ...rows]);
      else if (/^  transitions: *\[\] *$/m.test(this.page(workflow))) this.patch(workflow, /^  transitions: *\[\] *$/m, () => "  transitions:\n" + rows.join("\n"));
      else this.patch(workflow, /^stages:[ \t]*$/m, () => "stages:\n  transitions:\n" + rows.join("\n"));
    }
    if (state.results) {
      const results = state.results.filter((r) => r !== label);
      if (to != null && state.results.includes(label)) return;
      if (to != null) results.push(label);
      this.item(workflow, "states", model.stages.indexOf(state), (rows) => {
        const i = rows.findIndex((line) => line.slice(6).startsWith("results:"));
        requireEdit(i >= 0 && rows[i].includes("["), "cannot locate inline results");
        rows[i] = rows[i].slice(0, 6) + "results: " + JSON.stringify(results);
        return rows;
      });
    }
  }
  rerouteReturn(workflow, state, to) {
    const stage = state["feedback-to"];
    const body = this.page(workflow).replaceAll("\r\n", "\n").split("\n");
    const span = sections(body.join("\n")).find((part) => part.name === state.name);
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
    this.page(workflow);
    if (legacy.has(kind)) {
      this.field(kind === "io" && action.from?.length === 0 ? { ...action, from: void 0 } : action);
      return;
    }
    if (kind === "openers") {
      const before = this.model(workflow);
      if (before.on) {
        const has = Object.hasOwn(before.on, "workflow_dispatch"), want = action.from.includes("person");
        if (want && !has) this.patch(workflow, /^on:(?: *\{\})? *$/m, () => "on:\n  workflow_dispatch: {}");
        if (has && !want) {
          requireEdit(!Object.keys(before.on.workflow_dispatch ?? {}).length, "this manual opener has additional settings");
          if (Object.keys(before.on).length === 1) this.patch(workflow, /^on: *\n  workflow_dispatch: *\{\} *$/m, () => "on: {}");
          else this.patch(workflow, /^  workflow_dispatch: *\{\} *\n/m, () => "");
        }
      }
      this.field({ ...action, kind: "io" });
      return;
    }
    if (kind === "workflow-title" || kind === "purpose") {
      const text = this.page(workflow), newline = text.includes("\r\n") ? "\r\n" : "\n", rows = text.split(newline);
      const header = rows.findIndex((row, i) => i > 0 && /^---[ \t]*$/.test(row));
      const heading = sections(rows.join("\n")).find((span) => /^# /.test(rows[span.start]));
      requireEdit(header > 0 && heading, "cannot locate workflow heading");
      if (kind === "workflow-title") {
        const title = oneLine(action.text);
        rows[heading.start] = "# " + title;
        const at = rows.findIndex((r, i) => i < header && /^title:/.test(r));
        if (at >= 0) rows[at] = "title: " + JSON.stringify(title);
      } else {
        requireEdit(typeof action.text === "string" && !/^(?: {0,3}#{1,3}\s|---$)/m.test(action.text), "purpose cannot introduce another section");
        const first = heading.start + 1, end = heading.end;
        rows.splice(first, end - first, "", ...action.text.replace(/\r\n?/g, "\n").split("\n"), "");
      }
      this.pages[pathOf(workflow)] = rows.join(newline);
      return;
    }
    name(stage);
    if (kind === "make") {
      const title = oneLine(action.title), first = oneLine(action.firstTitle);
      requireEdit(stage !== "done", "first stage cannot also be done");
      this.field({ kind: "add", workflow });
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
    if (kind === "result") this.result(action, model, state);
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
      const probe = sections("---\n---\n### `probe`\n" + instructions2);
      requireEdit(probe.length === 1 && !probe[0].openFence && !clauses(instructions2).length, "instructions contain a section heading, open fence or working clause", "clauses");
      this.section(workflow, stage, (span, head, body) => {
        const candidates = span.openFence ? body.split("\n").flatMap((row) => clauses(row)) : clauses(body);
        const kept = [];
        for (const clause of candidates) {
          const key = clause.key, value = key === "hands to" ? state.calls : state[key];
          if (value === void 0) continue;
          const peers = candidates.filter((c) => c.key === key);
          if (peers.length > 1 || span.openFence) {
            if (!clause.value.includes("`" + value + "`")) continue;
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
function batch({ pages, actions }) {
  requireEdit(
    pages && typeof pages === "object" && !Array.isArray(pages) && Array.isArray(actions),
    "invalid edit request"
  );
  const docs = new DocumentSet(pages);
  for (const [index, action] of actions.entries()) {
    try {
      docs.apply(action);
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
  const lines = text.replaceAll("\r\n", "\n").split("\n"), spans = sections(lines.join("\n"));
  const terminal = model.stages.find((s) => s.terminal)?.name;
  const steps = model.stages.filter((s) => !s.terminal).map((s) => {
    const span = spans.find((section2) => section2.name === s.name);
    const body = span ? lines.slice(span.start + 1, span.end) : [];
    const working = new Set(clauses(body.join("\n")).map((c) => c.index));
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
    const firstSentence = how.replace(/^#+\s+/, "").split(/(?<=[.!?])\s|(?<=[。！？])|\n/)[0]?.trim();
    return {
      ...s,
      id: s.name,
      title: s.title || s.name,
      what: s.description || "",
      how,
      filler,
      excerpt: s.description || firstSentence,
      ask: s.gate,
      results: routes.map((r) => ({ ...r, to: terminal && r.to === terminal ? "end" : r.to })),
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
  return { ...model, purpose: heading ? lines.slice(heading.start + 1, heading.end).join("\n").trim() : "", title: title || heading && lines[heading.start].slice(2).trim() || workflow, steps, terminal, from: model["input-from"] ?? [], results: model["output-results"] ?? [] };
}
var printable = (v) => JSON.stringify(v, (_, n) => typeof n === "bigint" ? String(n) : n);
var same = (a, b) => printable(a) === printable(b);
function context(pages, a) {
  if (a.kind === "make") return pages[pathOf2(a.workflow)] ?? null;
  const flow = workflowOf(pages, a.workflow), s = flow.steps.find((x) => x.id === a.stage);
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
    try {
      if (action.kind === "make") {
        old[pathOf2(action.workflow)] ??= null;
        live[pathOf2(action.workflow)] ??= null;
      }
      const before = old;
      old = { ...old, ...batch({ pages: old, actions: [action] }).pages };
      const original = context(before, action), theirs = context(live, action), mine = context(old, action);
      if (!same(original, theirs) && !same(mine, theirs)) {
        const choices = action.kind === "result" && original && !theirs ? workflowOf(live, action.workflow).steps.find((s) => s.id === action.stage)?.results.map((r) => r.name) : void 0;
        return { action, conflict: { mine, theirs, choices, label: action.label } };
      }
      live = { ...live, ...batch({ pages: live, actions: [action] }).pages };
      return { action };
    } catch (error) {
      return { action, conflict: { reason: error.message } };
    }
  });
}

// workflow-core/writer/problems.mjs
function problems(pages, workflow) {
  const path = `docs/${workflow}/README.md`;
  const issues = [];
  const report = (code, fields = {}) => issues.push({ path, code, ...fields });
  try {
    const text = pages[path].replaceAll("\r\n", "\n");
    const header = frontmatter(text);
    const headings = sections(text);
    const stages = header.stages.states;
    for (const [i, state] of stages.entries()) {
      const stage = state.name;
      if (headings.filter((h) => h.name === stage).length !== 1) report("section", { stage });
      if ("feedback-to" in state && !stages.slice(0, i).some((s) => s.name === state["feedback-to"]))
        report("return-target", { stage, target: state["feedback-to"] });
      if ("rounds" in state && !((typeof state.rounds === "bigint" || Number.isInteger(state.rounds)) && state.rounds > 0))
        report("rounds", { stage });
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

// workflow-core/editor/screen.mjs
var esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
var options = (items, current) => items.map(([key, label]) => `<option value="${esc(key)}" ${key === current ? "selected" : ""}>${esc(label)}</option>`).join("");
var button = (act, label, arg = "", disabled = false, style = "") => `<button class="btn ${style}" data-act="${act}" data-arg="${esc(arg)}" ${disabled ? "disabled" : ""}>${esc(label)}</button>`;
var changeLabels = {
  title: "Name",
  what: "What it does",
  how: "How it is done",
  ask: "Ask me before the card goes on",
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
var printable2 = (value) => JSON.stringify(value, (_, v) => typeof v === "bigint" ? String(v) : v);
var equal = (a, b) => printable2(a) === printable2(b);
function mountWorkflowEditor(element, host) {
  const frame = element.ownerDocument.createElement("iframe");
  frame.title = "Workflow editor";
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.style.cssText = "width:100%;height:100%;border:0;display:block;flex:1";
  element.replaceChildren(frame);
  const doc = frame.contentDocument, win = frame.contentWindow;
  const style = doc.createElement("style");
  style.textContent = editor_default;
  doc.head.append(style);
  doc.body.innerHTML = '<div class="app"><div class="body"><main class="main"><header></header><div class="state" role="status"></div><div class="mid"><div class="cv"></div><aside class="side"></aside></div><footer></footer></main><aside class="fbcol"></aside></div></div>';
  const $ = (q2) => doc.querySelector(q2);
  const phone = () => win.innerWidth < 760;
  const zh = host.kind === "paseo" && /^zh/i.test(host.language);
  const T = (key, ...args) => (zh ? ZH[key] ?? key : key).replace(/\{(\d+)\}/g, (_, i) => args[i]);
  doc.documentElement.lang = zh ? "zh-Hant" : "en";
  const theme = win.matchMedia("(prefers-color-scheme: dark)");
  const color = () => {
    doc.documentElement.className = (host.kind === "review" ? "review " : "de ") + (theme.matches ? "dark" : "light");
  };
  color();
  theme.addEventListener("change", color);
  let base = host.snapshot, entries = [], workflow = host.initialWorkflow ?? Object.keys(base.pages)[0]?.split("/")[1], panel = null, drawer = "", busy = false, stale, uncertain = false, notice = "", destroyed = false, confirmUndo;
  const draftKey = (host.canEdit || host.onFeedback) && host.draftKey ? "de.workflow.draft.1." + host.kind + "." + host.draftKey : null;
  let offered, storageError = "", formDrafts = {};
  const formKey = (field2) => [workflow, panel?.s, field2].join("/");
  const formValue = (field2) => esc(formDrafts[formKey(field2)] ?? "");
  try {
    if (draftKey) offered = JSON.parse(element.ownerDocument.defaultView.localStorage.getItem(draftKey));
  } catch {
    storageError = "The local draft could not be read.";
  }
  const store = () => {
    if (!draftKey || offered) return;
    try {
      const storage = element.ownerDocument.defaultView.localStorage;
      if (entries.length || feedbackDraft || Object.keys(formDrafts).length) storage.setItem(draftKey, JSON.stringify({ base, entries, feedbackDraft, formDrafts, workflow, panel, uncertain }));
      else storage.removeItem(draftKey);
      storageError = "";
    } catch {
      storageError = zh ? "無法保留本機草稿，請先不要關閉。" : "Local storage is unavailable. Keep this editor open.";
    }
  };
  let versionNumber = host.versionNumber ?? Number(base.version), composer = false;
  let previous = host.previous, feedbackDraft, sending = false, changes = [], feedbackOpen = false, more = false;
  const comments = [...host.feedback ?? []];
  const selectPlace = (f, s) => {
    if (!models[f] || s && !["@start", "@end", "@wf"].includes(s) && !models[f].steps.some((step) => step.id === s)) return false;
    workflow = f;
    panel = !s ? null : s.startsWith("@") ? { t: { "@wf": "workflow", "@start": "start", "@end": "end" }[s] } : { t: "step", s };
    feedbackOpen = false;
    render();
    return true;
  };
  let pages, issues, flow, models, unreadable;
  const locked = () => !!offered || busy || !!stale || uncertain || !host.canEdit;
  const stepName = (id) => id === "end" ? T("End") : flow?.steps.find((s) => s.id === id)?.title || id;
  const targets = (excluded) => [...(flow?.steps ?? []).filter((s) => s.id !== excluded).map((s) => [s.id, s.title]), ...flow?.terminal ? [["end", T("End")]] : []];
  const flag = (id) => entries.some(({ actions }) => actions.some((a) => a.workflow === workflow && a.stage === id)) ? "Edited, not saved" : "";
  const canMake = host.kind === "paseo" && host.canEdit;
  function originalPages() {
    const initial = { ...base.pages };
    for (const e of entries) for (const a of e.actions) if (a.kind === "make") initial[pathOf2(a.workflow)] ??= null;
    return initial;
  }
  const draftValue = (key, fallback) => entries.findLast((e) => e.key === workflow + "/" + panel?.s + "/" + key)?.raw ?? fallback;
  const otherOptions = () => Object.entries(models).filter(([f]) => f !== workflow).map(([id, m]) => [id, m.title]);
  const destinations = () => [...otherOptions(), ...canMake ? [["+new", T("New workflow…")]] : []];
  function derive() {
    changes = previous ? comparePages(previous.pages, base.pages) : [];
    pages = originalPages();
    for (const e of entries) {
      e.error = "";
      if (e.conflict) continue;
      try {
        Object.assign(pages, batch({ pages, actions: e.actions }).pages);
      } catch (err) {
        e.error = err.message;
      }
    }
    models = {};
    unreadable = [];
    for (const [path, text] of Object.entries(pages)) {
      if (text == null) continue;
      const name2 = path.split("/")[1];
      try {
        models[name2] = workflowOf(pages, name2, host.runMarks?.[name2]);
      } catch {
        unreadable.push(path);
      }
    }
    flow = models[workflow];
    issues = flow ? problems(pages, workflow).map((p) => ({ s: p.stage, text: [p.code, p.target, p.result].filter(Boolean).join(" · ") })) : [];
    for (const s of flow?.steps ?? []) {
      for (const r of s.results) if (!r.to) issues.push({ s: s.id, text: T("No line says where “{0}” goes.", r.name) });
      s.difference = changes.find((c) => c.workflow === workflow && c.stage === s.id);
      s.feedbackCount = comments.filter((f) => f.workflow === workflow && f.version === base.version && f.stage === s.id).length;
    }
  }
  function add(label, actions, key, typing = false) {
    if (locked()) return;
    const e = { label, actions, key };
    const i = key ? entries.findIndex((item) => item.key === key) : -1;
    if (i >= 0) entries[i] = { ...e, conflict: entries[i].conflict };
    else entries.push(e);
    notice = "";
    render(typing);
  }
  const field = (kind, label, value, long = false) => {
    const e = entries.findLast((e2) => e2.key === workflow + "/" + panel?.s + "/" + kind);
    const current = e?.actions[0]?.text ?? value;
    return `<label class="field"><span class="lab">${esc(T(label))}</span>${long ? `<textarea rows="${kind === "how" ? 5 : 2}" data-field="${kind}" ${kind === "how" ? 'placeholder="' + T("Describe how to do this step.") + '"' : ""}>${esc(current)}</textarea>` : `<input data-field="${kind}" value="${esc(current)}">`}</label>`;
  };
  function panelHtml() {
    if (!panel) return "";
    const s = flow?.steps.find((s2) => s2.id === panel.s), head = (title, sub = "") => `<div class="phead"><div class="row"><h2 class="grow">${esc(title)}</h2>${button("close", T("Close"))}</div><span class="dim">${esc(sub)}</span></div>`;
    const section2 = (title, body) => `<div class="sec"><div class="lab">${esc(T(title))}</div>${body}</div>`;
    if (panel.t === "new") return head(T("New workflow")) + `<label class="field"><span class="lab">${T("Workflow name")}</span><input data-new="title" value="${esc(panel.title || "")}"></label><label class="field"><span class="lab">${T("First step")}</span><input data-new="first" value="${esc(panel.first || "")}"></label><p id="new-path" class="dim"></p>` + button("create", T("Create")) + button("close", T("Cancel"));
    if (!flow) return "";
    const input = (id, label, value) => `<label class="field"><span class="lab">${T(label)}</span><input data-io="${id}" value="${esc(draftValue(id, value))}"></label>`;
    if (panel.t === "cards" && s) return head(s.title, T("Show the card")) + (host.runMarks?.[workflow]?.[s.id]?.cards ?? []).map((c) => section2(c.title || c.slug, esc(c.slug) + " · " + esc(c.blocked ? zh ? "卡住" : "Blocked" : zh ? "進行中" : "In progress"))).join("");
    if (panel.t === "deleted") return head(panel.title, "Deleted") + section2("How it is done", esc(panel.body));
    if (panel.t === "start") {
      const sources = otherOptions().flatMap(([f]) => models[f].steps.filter((s2) => !s2.calls).map((s2) => [f + "/" + s2.id, models[f].title + " · " + s2.title]));
      const from = flow.from.map((k) => {
        const [f, id] = k.split("/"), source = models[f]?.steps.find((s2) => s2.id === id);
        return `<div class="row item"><span class="grow">${esc(source ? models[f].title + " · " + source.title : k === "person" ? T("A person") : k)}</span>${!locked() && (source || k === "person") ? button("unsource", "×", k, false, "x") : ""}</div>`;
      }).join("");
      return head(T("Start"), T("Where cards come from")) + section2("Who opens a card here", from + (!locked() ? (!flow.from.includes("person") ? button("person", T("A person")) : "") + `<label class="field"><span class="lab">${T("Connect a step of another workflow")}</span><select id="source">${options([["", T("Choose")], ...sources], "")}</select></label>` : "")) + (locked() ? section2("What a card must bring", esc(flow["input-carries"]?.join(", "))) : input("carries", "What a card must bring", (flow["input-carries"] ?? []).join(", ")));
    }
    if (panel.t === "end") return head(T("End"), T("How a card finishes")) + section2("How a card finishes", esc(typeof flow.end === "object" ? [flow.end.good, ...(flow.end.bad ?? []).map((e) => [e.when, e.at, e.resume].join(" → "))].filter(Boolean).join(" · ") : flow.end || flow.terminal)) + (locked() ? section2("Results it can end with", esc(flow.results.join(", "))) + section2("What it leaves", esc(flow["output-hands-back"])) : input("results", "Results it can end with", flow.results.join(", ")) + input("handsBack", "What it leaves", flow["output-hands-back"] ?? "") + section2("Go on to another workflow", `<select id="end-link">${options([["", T("Choose a workflow")], ...destinations()], "")}</select><p class="dim">${T("Adds one last step before End that opens the new card.")}</p>`));
    if (panel.t === "workflow") return head(flow.title) + (locked() ? section2("What it is for", esc(flow.purpose)) : field("workflow-title", "Workflow name", flow.title) + field("purpose", "What it is for", flow.purpose, true));
    if (!s) return "";
    const answers = s.wait && models[s.calls] ? models[s.calls].results.filter((name2) => !s.results.some((r) => r.name === name2)).map((name2) => ({ name: name2, to: "" })) : [];
    const i = flow.steps.indexOf(s), next = flow.steps[i + 1];
    if (panel.t === "add") return head(T("Add a step"), T("Between {0} and {1}", s.title, next?.title ?? T("End"))) + `<label class="field"><span class="lab">${T("Name")}</span><input id="name" value="${formValue("name")}"></label>` + section2("Which results lead to the new step?", s.results.map((r, j) => `<label class="check"><input type="checkbox" data-reach="${j}" ${r.to === (next?.id ?? "end") ? "checked" : ""}>${esc(r.name)}</label>`).join("")) + button("insert", T("Add"));
    if (panel.t === "del") {
      const incoming = flow.steps.flatMap((x) => x.results.filter((r) => !r.implied && r.key && r.to === s.id).map((r) => ({ ...r, source: x.title })));
      const mentions = flow.steps.filter((x) => x.id !== s.id && (x.how.includes(s.id) || x.what.includes(s.id)));
      return head(T("Delete “{0}”?", s.title)) + section2("Choose where each result goes instead.", incoming.map((r) => `<label class="field">${esc(r.source)} · ${esc(r.name)}<select data-route-key="${esc(r.key)}">${options([["", T("Choose a step")], ...targets(s.id)], "")}</select></label>`).join("") || esc(T("Nothing leads here by name. The card goes on to {0}.", next?.title ?? T("End")))) + (s.calls ? section2(T("{0} gets its cards from this step. Who hands to it instead?", s.calls), `<select id="hand">${options([["", T("Choose")], ["-", T("None: it gets no cards from here")], ...flow.steps.filter((x) => x.id !== s.id && !x.calls).map((x) => [x.id, x.title])], "")}</select>`) : "") + (mentions.length ? `<p class="warnrow">${zh ? "這些步驟的文字仍提到它" : "These steps still mention it"} · ${esc(mentions.map((x) => x.title).join(", "))}</p>` : "") + button("delete", T("Delete step"), " ", false, "dang");
    }
    const fb = host.kind === "review" && host.onFeedback ? composer && host.feedbackInRoom && !phone() ? "" : button("compose", "Give feedback on this step") : "";
    if (!host.canEdit) return head(s.title, T("Step {0}", i + 1)) + fb + section2("What it does", esc(s.what || "—")) + section2("How it is done", '<div style="white-space:pre-wrap">' + esc(s.how) + "</div>") + section2("Skills", esc((s.skills ?? []).map((k) => typeof k === "string" ? k : k.skill + " · " + (k.if ?? T("always"))).join(", ") || "—")) + section2("Hands to another workflow", esc(models[s.calls]?.title ?? s.calls ?? T("Not handed over"))) + section2("Who does it (set by Spacedock)", esc(s.calls ?? T("The worker already on this card"))) + section2("Where results go", s.results.map((r) => esc(r.name) + " → " + esc(stepName(r.to))).join("<br>") || T("No stated results. The card goes to the next step.")) + section2("When it goes wrong", esc([s["feedback-to"], s.rounds, s["on-limit"]].filter(Boolean).join(" · ") || "—"));
    return head(s.title, T("Step {0}", i + 1)) + fb + `<fieldset style="border:0;padding:0;margin:0" ${locked() ? "disabled" : ""}>` + (s.cards ? button("cards", T("Show the card"), s.id) : "") + field("title", "Name", s.title) + field("describe", "What it does", s.what, true) + field("how", "How it is done", s.how, true) + section2("Skills", (s.skills ?? []).map((k, i2) => `<div class="skill"><div class="row"><b class="grow">${esc(typeof k === "string" ? k : k.skill)}</b>${button("unskill", "×", i2, false, "x")}</div><label class="field">${T("When to use it")}<input data-when="${i2}" placeholder="${T("always")}" value="${esc(k.if)}"></label></div>`).join("") + `<div class="row"><input class="mini" id="skill" value="${formValue("skill")}" aria-label="${T("Skill name")}" placeholder="${T("Skill name")}">${button("skill", T("Add"))}</div>`) + section2("Hands to another workflow", `<select id="step-link">${options([["", T("Not handed over")], ...destinations()], s.calls ?? "")}</select>` + (s.calls ? `<label class="check"><input id="wait" type="checkbox" ${s.wait ? "checked" : ""}>${T("Wait, and use its result")}</label>` + Object.keys(models[s.calls]?.inputs ?? s.with ?? {}).map((k) => `<label class="field">${esc(T("What the new card gets ({0})", k))}<input data-give="${esc(k)}" value="${esc(s.with?.[k])}"></label>`).join("") : "")) + section2("Who does it (set by Spacedock)", esc(s.calls ? T("{0}, through its own steps", s.calls) : T("The worker already on this card"))) + section2("Where results go", [...s.results, ...answers].map((r) => `<label class="row res"><span class="grow">${esc(r.name)}</span>→<select data-result="${esc(r.name)}">${options([["", T("Choose a step")], ...targets(s.id)], r.to)}</select>${button("unroute", "×", r.name)}</label>`).join("") + `<div class="row wrap"><input class="mini" id="result" value="${formValue("result")}" aria-label="${T("Result name")}" placeholder="${T("Result name")}"><select id="dest" aria-label="${T("Choose a step")}">${options(targets(s.id), next?.id ?? "end")}</select>${button("route", T("Add a result"), "", false, "s")}</div>`) + section2("", `<label class="check"><input type="checkbox" data-gate ${s.gate ? "checked" : ""}>${T("Ask me before the card goes on")}</label>`) + section2("When it goes wrong", `<label>${T("Try again up to")} <input type="number" min="1" data-rounds value="${esc(s.rounds ?? "")}" ${!s["feedback-to"] ? "disabled" : ""}></label> <label>${T("times, then")} <select data-limit ${!s["feedback-to"] ? "disabled" : ""}>${options([["ask", T("ask me")], ["rethink", T("think again from the start")], ["close-rejected", T("stop the card")]], s["on-limit"] || "ask")}</select></label>`) + button("del", T("Delete step"), s.id, !i || !!s.cards, "dang") + "</fieldset>";
  }
  function render(typing = false) {
    if (destroyed) return;
    store();
    derive();
    const selected = flow?.steps.find((s) => s.id === panel?.s);
    $("header").innerHTML = `<div class="row">${button("all", T("All workflows"))}${flow ? `<select class="big" id="flow">${options(Object.entries(models).map(([id, model]) => [id, model.title]), workflow)}</select>${button("workflow", host.canEdit ? T("Edit workflow") : T("Workflow details"))}` : ""}</div>`;
    if (!flow) $("header").innerHTML = '<div class="row"><h1 class="grow">' + T("All workflows") + "</h1>" + (canMake && !locked() && Object.keys(models).length ? button("new", T("New workflow")) : "") + "</div>";
    if (phone() && flow) {
      $("header").innerHTML = `<div class="row"><select id="flow">${options(Object.entries(models).map(([id, model]) => [id, model.title]), workflow)}</select>${button("more", T("More"))}</div>` + (more ? `<div class="sheet">${button("more", T("Close"))}${button("all", T("All workflows"))}${button("workflow", T("Workflow details"))}${host.kind === "review" ? button("feedback", "Feedback") + button("download", "Download this workflow") : ""}</div>` : "");
    }
    const changed = Object.keys(changedPages(originalPages(), pages));
    $(".state").innerHTML = `<span class="grow">${esc(notice || (stale ? T("the file changed on disk. Your changes are kept: {0}.", entries.length) : uncertain ? T("the file could not be written. Your changes are kept: {0}.", entries.length) : [host.canEdit ? T("Editing") : zh ? "唯讀" : "Read-only", host.kind === "review" ? host.canEdit ? "based on version " + (versionNumber || base.version) + " · everyone with the link sees the version you save" : "version " + (versionNumber || base.version) + " · you do not have edit access" : flow && host.canEdit && T("saves to {0}", changed.join(", ") || flow.path)].filter(Boolean).join(" · ")))}</span>${stale ? button("continue", T("Continue on the new file")) : uncertain ? button("reload", T("Try again")) : ""}`;
    if (offered) $(".state").innerHTML = esc(zh ? "這個專案有一份本機草稿。" : "There is a local draft for this project.") + button("restore", zh ? "接續草稿" : "Resume draft") + button("discard-local", T("Drop"));
    if (storageError) $(".state").append(doc.createTextNode(storageError));
    $(".cv").innerHTML = flow ? canvas({ flow: () => flow, phone, innerWidth: win.innerWidth, locked, stepName, T, esc, S: { panel }, host: { runs: host.kind === "paseo", feedback: host.kind === "review" }, issues, flag, titleOf: (f) => models[f]?.title ?? f }) : allWorkflows(models, { T, esc, button, canMake: canMake && !locked(), dirty: new Set(changed.map((p) => p.split("/")[1])) }) + `${unreadable.map((p) => `<p>${T("This page cannot be read")} · ${esc(p)}</p>`).join("")}`;
    const side = $(".side");
    if (!typing) {
      const pos = side.scrollTop;
      side.innerHTML = panelHtml();
      side.scrollTop = pos;
    }
    side.hidden = !panel || !side.innerHTML;
    if (host.kind === "review") {
      $(".app").classList.toggle("fbon", feedbackOpen);
    }
    const failed = entries.some((e) => e.conflict || e.error);
    const rows = drawer === "changes" ? entries.map((e, i) => `<div class="row"><span class="grow">${esc(e.label)} ${esc(e.error || "")}${e.conflict ? "<br>" + esc(e.conflict.reason ?? T("You and the other save both changed this. Theirs: “{0}”", printable2(e.conflict.theirs))) + "<br>" + esc(JSON.stringify(e.actions)) : ""}</span>${e.conflict?.choices ? `<select data-repair="${i}">${options([["", T("Choose")], ...optionList(e.conflict.choices)], "")}</select>` : e.conflict && !e.conflict.reason ? button("mine", T("Keep mine"), i, busy) : ""}${button("undo", T(e.conflict ? "Drop" : "Undo"), i, busy)}</div>`).join("") : drawer === "since" ? changes.map((c, i) => button("place", (models[c.workflow]?.title ?? c.workflow) + " · " + c.title + " · " + (c.kind === "changed" ? "Changed: " + [...new Set(c.parts.map((p) => p === "results" && c.stage === "@end" ? "Results it can end with" : changeLabels[p] ?? "Workflow settings"))].join(", ") : c.kind === "new" ? "New step" : "Deleted"), i)).join("") : drawer === "problems" ? issues.map((p) => `<div>${button("step", stepName(p.s) || workflow, p.s)} ${esc(p.text)}</div>`).join("") : "";
    $("footer").innerHTML = (confirmUndo != null ? `<div role="alertdialog">${T("These go too:")} ${esc(undoGroup(confirmUndo).map((i) => entries[i].label).join(" · "))} ${button("drop", T("Remove them"))}${button("keep", T("Keep them"))}</div>` : "") + (rows ? '<div class="drawer">' + rows + "</div>" : "") + `<div class="row wrap barrow">${issues.length ? button("problems", T("Problems: {0}", issues.length)) : '<span class="dim">' + T("No problems") + "</span>"}${entries.length ? button("changes", T("Unsaved changes: {0}", entries.length)) : '<span class="dim">' + T("No unsaved changes") + "</span>"}<span class="sp"></span>${previous ? button("since", "Changed since version " + previous.version + ": " + changes.length) : ""}${host.canEdit ? button("save", busy ? T("Saving…") : host.kind === "review" ? Number.isFinite(versionNumber) ? "Save as version " + (versionNumber + 1) : "Save as new version" : T("Save to file"), "", !entries.length || locked() || failed || !!feedbackDraft, "pri") : ""}</div>`;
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
        tag.textContent = models[f.workflow]?.steps.find((s) => s.id === f.stage)?.title ?? f.stage ?? "Whole workflow";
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
        label.textContent = "About " + (models[address.workflow]?.steps.find((s) => s.id === address.stage)?.title ?? address.stage ?? "the whole workflow");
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
  }
  const target = (value) => value === "end" ? flow.terminal : value;
  const action = (kind, extra) => ({ kind, workflow, stage: panel.s, ...extra });
  function linkTo(f, stage, to) {
    const prev = models[f].steps.find((s) => s.id === stage)?.calls, actions = [];
    if (prev && prev !== to) actions.push({ kind: "unlink", workflow: f, stage });
    if (to) actions.push({ kind: "link", workflow: f, stage, to, wait: true });
    if (actions.length) add(T("Hands to another workflow"), actions);
  }
  function endLink(f, to) {
    const w = models[f], last = w.steps.at(-1), title = T("Hand to {0}", models[to].title);
    const stage = freeId(title, w.stages.map((s) => s.name), "hand-off");
    const actions = [{ kind: "stage", workflow: f, stage, after: last.id }, { kind: "title", workflow: f, stage, text: title }];
    for (const step of w.steps) for (const r of step.results) if (r.to === "end" && !r.implied) actions.push({ kind: "result", workflow: f, stage: step.id, label: r.name, to: stage });
    actions.push({ kind: "link", workflow: f, stage, to, wait: false });
    workflow = f;
    panel = { t: "step", s: stage };
    add(title, actions);
  }
  const skillList = () => (flow.steps.find((s) => s.id === panel.s)?.skills ?? []).map((k) => typeof k === "string" ? { name: k } : { name: k.skill, if: k.if });
  const setSkills = (skills, typing = false) => add(T("Skills"), [action("skills", { skills: skills.map((k) => k.if ? { name: k.name, if: k.if } : { name: k.name }) })], workflow + "/" + panel.s + "/skills", typing);
  function undoGroup(index) {
    const workflows = /* @__PURE__ */ new Set(), stages = /* @__PURE__ */ new Set(), indices = [];
    for (let i = index; i < entries.length; i++) {
      const actions = entries[i].actions;
      const depends = actions.some((a) => workflows.has(a.workflow) || a.kind === "link" && workflows.has(a.to) || [a.stage, a.after, a.hand, ...Object.values(a.routes ?? {}), ...a.kind === "result" || a.kind === "back-to" ? [a.to] : []].some((id) => stages.has(a.workflow + "/" + id)));
      if (i !== index && !depends) continue;
      indices.push(i);
      for (const a of actions) {
        if (a.kind === "make") workflows.add(a.workflow);
        if (["stage", "insert", "make"].includes(a.kind)) stages.add(a.workflow + "/" + a.stage);
      }
    }
    return indices;
  }
  function cancelEntry(i) {
    const group = new Set(undoGroup(i));
    entries = entries.filter((_, n) => !group.has(n));
    confirmUndo = null;
    render();
  }
  async function save() {
    if (locked() || entries.some((e) => e.error || e.conflict)) return;
    busy = true;
    render();
    const actions = entries.flatMap((e) => e.actions), changed = changedPages(originalPages(), pages);
    try {
      const reply = await host.save({ base: { ...base, pages: originalPages() }, actions, pages: changed });
      if (reply.status === "stale") {
        stale = reply.current;
        notice = "";
      } else if (reply.status === "saved") {
        if (host.kind === "review") {
          previous = base;
          versionNumber = Number(reply.current.version) || versionNumber + 1;
        }
        base = reply.current;
        entries = [];
        drawer = "";
        notice = T("Saved: {0}", Object.keys(changed).join(", "));
      } else notice = reply.kind === "node" && zh ? "寫入流程需要 Node.js 20.19.6 或更新版本。" : reply.reason;
    } catch {
      uncertain = true;
      notice = "";
    } finally {
      busy = false;
      render();
    }
  }
  doc.addEventListener("input", (e) => {
    const kind = e.target.dataset.field;
    if (["name", "result", "skill"].includes(e.target.id)) {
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
      $("#new-path").textContent = T("Will be saved as {0}", pathOf2(freeId(panel.title || "", Object.keys(models), "workflow")));
      return;
    }
    if (e.target.dataset.io && !locked()) {
      const k = e.target.dataset.io, raw = e.target.value;
      const key = workflow + "/" + panel?.s + "/" + k;
      add(T({ carries: "What a card must bring", results: "Results it can end with", handsBack: "What it leaves" }[k]), [{ kind: "io", workflow, [k]: k === "handsBack" ? raw : raw.split(",").map((x) => x.trim()).filter(Boolean) }], key, true);
      entries.findLast((e2) => e2.key === key).raw = raw;
      store();
      return;
    }
    if (kind && !locked()) add((stepName(panel.s) || flow.title) + " · " + T({ describe: "What it does", how: "How it is done", title: "Name", "workflow-title": "Workflow name", purpose: "What it is for" }[kind]), [action(kind, { text: e.target.value })], workflow + "/" + panel.s + "/" + kind, true);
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
    if (el.id === "flow") {
      workflow = el.value;
      panel = null;
      render();
      return;
    }
    if (locked() || !panel) return;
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
      if (el.id === "step-link") linkTo(workflow, panel.s, dest);
      return;
    }
    if (el.id === "wait" || el.hasAttribute("data-give")) {
      const step = flow.steps.find((s) => s.id === panel.s), wait = el.id === "wait" ? el.checked : step.wait;
      const params = el.hasAttribute("data-give") ? { with: { ...step.with, [el.dataset.give]: el.value } } : {};
      add(T("Hands to another workflow"), [action("link", { to: step.calls, wait, on: wait ? step["on-result"] : void 0, ...params })]);
      return;
    }
    if (el.hasAttribute("data-rounds")) add(T("Try again up to"), [action("rounds", { rounds: el.value })], workflow + "/" + panel.s + "/rounds");
    if (el.hasAttribute("data-limit")) add(T("When it goes wrong"), [action("on-limit", { value: el.value })], workflow + "/" + panel.s + "/on-limit");
    if (el.hasAttribute("data-gate")) add(T("Ask me before the card goes on"), [action("gate", { on: el.checked })], workflow + "/" + panel.s + "/gate");
    if (el.hasAttribute("data-skills")) add(T("Skills"), [action("skills", { skills: el.value.split(",").map((s) => s.trim()).filter(Boolean).map((s) => {
      const [name2, ...rest] = s.split("=");
      return rest.length ? { name: name2, if: rest.join("=") } : { name: name2 };
    }) })], workflow + "/" + panel.s + "/skills");
    if (el.dataset.result && el.value) add(el.dataset.result, [action("result", { label: el.dataset.result, to: target(el.value) })]);
  });
  doc.addEventListener("click", async (event) => {
    const b = event.target.closest("[data-act]");
    if (!b || b.disabled || busy) return;
    const { act, arg } = b.dataset;
    if (act === "more") {
      more = !more;
      render();
      return;
    }
    more = false;
    if (act === "compose") {
      composer = true;
      feedbackOpen = phone();
      render();
      doc.querySelector(".compose textarea")?.focus();
      return;
    }
    if (act === "download" && flow) {
      const url = URL.createObjectURL(new Blob([pages[flow.path]], { type: "text/markdown" }));
      const link = element.ownerDocument.createElement("a");
      link.href = url;
      link.download = workflow + "-README.md";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1e3);
      return;
    }
    if (act === "restore" && offered) {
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
      }
      uncertain = !stale && saved.uncertain;
      render();
      return;
    }
    if (act === "discard-local" && offered) {
      if (!offered.confirm) {
        offered.confirm = true;
        b.textContent = zh ? "確認放棄草稿" : "Confirm discard";
        return;
      }
      offered = null;
      render();
      return;
    }
    if (act === "save") {
      await save();
      return;
    }
    if (act === "continue" && stale) {
      const pending = entries.map((entry) => ({ ...entry }));
      const rebased = carry(base.pages, stale.pages, pending.flatMap((e) => e.actions));
      let at = 0;
      entries = pending.map((e) => ({ ...e, conflict: rebased.slice(at, at += e.actions.length).find((r) => r.conflict)?.conflict }));
      base = stale;
      stale = null;
      drawer = "changes";
      notice = "";
      render();
      return;
    }
    if (act === "reload") {
      busy = true;
      try {
        const latest = await host.reload();
        if (Object.entries(changedPages(originalPages(), pages)).every(([p, t]) => latest.pages[p] === t)) {
          entries = [];
          base = latest;
        } else stale = latest;
        uncertain = false;
        notice = "";
      } catch {
        notice = T("Try again");
      } finally {
        busy = false;
        render();
      }
      return;
    }
    if (act === "place") {
      const c = changes[Number(arg)];
      if (c.kind === "deleted") {
        workflow = c.workflow;
        const old = workflowOf(previous.pages, c.workflow);
        panel = { t: "deleted", title: c.title, body: old.steps.find((s) => s.id === c.stage)?.how ?? "" };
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
    } else if (act === "cards" || act === "step" || act === "start" || act === "end" || act === "workflow") {
      panel = { t: act, s: arg };
    } else if (act === "close") {
      panel = null;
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
      const attach = panel.attach, f = freeId(title, Object.keys(models), "workflow"), stage = freeId(first, ["done"]);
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
    } else if (act === "goto") {
      const [f, s] = arg.split("/");
      selectPlace(f, s);
      return;
    } else if (act === "person" || act === "unsource") {
      if (arg && arg !== "person") {
        const [f, stage] = arg.split("/");
        add(T("Who opens a card here"), [{ kind: "unlink", workflow: f, stage }]);
      } else add(T("Who opens a card here"), [{ kind: "openers", workflow, from: act === "person" ? [...flow.from, "person"] : flow.from.filter((v) => v !== "person") }]);
      return;
    } else if (act === "mine") {
      delete entries[Number(arg)].conflict;
    } else if (act === "undo") {
      confirmUndo = Number(arg);
    } else if (act === "drop") {
      cancelEntry(confirmUndo);
      return;
    } else if (act === "keep") {
      confirmUndo = null;
    } else if (act === "plus" || act === "del") panel = { t: act === "plus" ? "add" : "del", s: arg, after: arg };
    else if (act === "skill" || act === "unskill") {
      const skills = skillList();
      if (act === "unskill") skills.splice(Number(arg), 1);
      else {
        const name2 = $("#skill").value.trim();
        if (!name2 || skills.some((k) => k.name === name2)) return;
        skills.push({ name: name2 });
      }
      if (act === "skill") delete formDrafts[formKey("skill")];
      setSkills(skills);
      return;
    } else if (act === "insert") {
      const title = $("#name").value.trim();
      if (!title) {
        notice = T("Give the step a name.");
        $(".state").textContent = notice;
        return;
      }
      const stage = freeId(title, flow.stages.map((s) => s.name));
      const after = panel.s, source = flow.steps.find((s) => s.id === after);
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
      if (act === "route") delete formDrafts[formKey("result")];
      add(label, [action("result", { label, to: act === "route" ? target($("#dest").value) : null })]);
      return;
    }
    render();
  });
  derive();
  if (flow && !phone() && flow.steps.length) panel = { t: "step", s: flow.steps[0].id };
  const resize = () => render();
  win.addEventListener("resize", resize);
  render();
  return { openStep: selectPlace, pending: () => !!(offered || entries.length || Object.keys(formDrafts).length || feedbackDraft || busy || sending), destroy() {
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
