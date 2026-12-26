// workflow-core/writer/skill-name.mjs
var validSkillName = (name2) => typeof name2 === "string" && /^[A-Za-z0-9_][A-Za-z0-9_.:-]*$/.test(name2);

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
var q = (value) => JSON.stringify(value, (_, v) => typeof v === "bigint" ? { integer: String(v) } : v);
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
function updateHandOff(value, target, action) {
  const match = /^Open a card in .+? \(`([^`]+)`\)\./.exec(value);
  const lead = match && match[1] === target ? match[0] : "";
  const rest = value.slice(lead.length);
  const [plain2] = rest.split(/[\p{Quotation_Mark}\p{Ps}\p{Pe}\p{Pi}\p{Pf}ʼʻ՚*_~<>＜＞`]/u, 1);
  let found = false;
  const sentence = /(?:^|(?<=[.!?。！？]))([ \t]*)(?:Wait for its result\.|Do not wait for it\.)(?=$|[ \t]|(?!\p{Script=Latin})\p{L})/gu;
  const note = plain2.replace(sentence, (text, gap, start) => {
    if (start + text.length === plain2.length && plain2 !== rest) return text;
    if (action.none || found) return gap.slice(1);
    found = true;
    return gap + waitSentence(action.wait);
  }) + rest.slice(plain2.length);
  if (action.none) return lead ? { note: note.replace(/^ /, ""), detach: true } : { note };
  const opening = !lead || action.to === target ? lead : found ? handOffLead(action.to) : handOffSentence(action.to, action.wait);
  return { note: opening + note };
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
    const spans = sections(page);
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
      const parts = /^([A-Za-z][A-Za-z0-9_-]*)=(.+)$/.exec(answer);
      if (!parts || answers.has(parts[1]) || parts[2] !== "next" && !names.slice(0, idx).includes(parts[2]))
        no("invalid answer");
      answers.add(parts[1]);
    }
    const span = sections(page).find((row) => row.name === s.name);
    if (span) {
      const body = rows.slice(span.start + 1, span.end).join("\n");
      for (const { key, value, index } of clauses(body).reverse()) {
        if (key !== "hands to") continue;
        const { note, detach } = updateHandOff(value, s.calls, a);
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
      const inputs = a.with && Object.fromEntries(Object.entries(a.with).map(([key, value]) => {
        const old = s.with?.[key];
        return [key, old != null && String(old) === value ? old : value];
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
    const current = sections(page).find((span2) => span2.name === stage);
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
        const { index, value } = found[0];
        const lead = value.match(/^`([^`]*)`/);
        const holds = lead ? lead[1] === String(v) : value.split(/[^\w-]+/).includes(String(v));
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
    const span = sections(src()).find((item) => item.name === stage);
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
    const headings = sections(text), lines = text.split("\n");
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
function name(value) {
  requireEdit(typeof value === "string" && namePattern.test(value), "invalid workflow or stage name");
  return value;
}
function singleSection(text) {
  const probe = sections("---\n---\n### `probe`\n" + text);
  return probe.length === 1 && !probe[0].openFence;
}
function checkLineBreaks(value) {
  if (typeof value === "string")
    requireEdit(!/[\r\n\v\f\x1c-\x1e\x85\u2028\u2029]/.test(value), "remove the line break from this one-line field", "line-break");
  else if (value && typeof value === "object") Object.values(value).forEach(checkLineBreaks);
}
function oneLine(value) {
  requireEdit(typeof value === "string" && value.trim(), "expected one line");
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
function freeText(value) {
  requireEdit(!/[\x00-\x08\x0e-\x1f\x7f]/.test(oneLine(value)), "remove the control character");
  return value.trim();
}
var commentAfter = (row) => /(?:^|\s)#/.test(row.replace(/^([^:]*:\s*)(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')/, "$1"));
function textOf(source) {
  try {
    const value = scalar(source, false);
    return typeof value === "string" ? value : void 0;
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
    const spans = sections(rows.join("\n")).filter((s) => s.name === stage);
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
    const block = (key, value, update) => {
      if (value === void 0 || !model[key]) return;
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
      const stated = (key, value) => value !== void 0 && Object.hasOwn(model.outputs, key);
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
      const value = freeText(action[field]);
      const hidden = /^\.[A-Za-z][A-Za-z0-9_./-]*$/.test(value) && !/^\.(?:nan|inf)$/i.test(value);
      const line = key + ": " + (key === "description" ? JSON.stringify(value) : hidden ? value : plain(value));
      const at = rowOf(key);
      if (at < 0) {
        add(key, [line]);
        continue;
      }
      const old = rows[at].slice(key.length + 1).trim();
      if (old === line.slice(key.length + 2) || textOf(old) === value) continue;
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
      const lines = ["load:", ...entries.map(([kind, value]) => "  - " + kind + ": " + plain(value))];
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
    const flag = (key, value) => {
      if (state[key] !== value) write2(key, value === void 0 ? [] : ["      " + key + ": " + value]);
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
    requireEdit(Object.hasOwn(actions_default, kind), "unknown action");
    for (const [key, value] of Object.entries(action)) {
      if (key === "text" && (kind === "purpose" || kind === "how")) continue;
      checkLineBreaks(value);
    }
    this.page(workflow);
    if (legacy.has(kind)) {
      const sent = kind === "io" && action.from?.length === 0 ? { ...action, from: void 0 } : action;
      const described = kind === "io" && action.inputs !== void 0;
      if (!described || [sent.carries, sent.from, sent.results, sent.handsBack].some((value) => value !== void 0)) {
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
      const heading = sections(rows.join("\n")).find((span) => /^# /.test(rows[span.start]));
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
          const key = clause.key, value = key === "hands to" ? fields.calls : fields[key];
          if (key === "hands to" && (!value || clause.value !== handOffSentence(value, fields.wait))) {
            kept.push(clause.row + "\n");
            continue;
          }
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
export {
  batch,
  changedPages,
  problems,
  read
};
