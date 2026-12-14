"""Task metrics: how often a task asked the Captain after work started, its time without his waits, its tokens.

Everything here is read-only on the records it reads and takes its sources from one `cfg` mapping, so a test can
point it at a disposable HOME. A number that cannot be computed is None, never 0."""
import datetime as dt
import glob
import hashlib
import html
import json
import os
import re
import shutil
import statistics
import subprocess

TOKEN_KEYS = ("input", "output", "cache_read", "cache_creation")
BUILD_RE = re.compile(r"(?:^|[\s:;])([a-z0-9][a-z0-9-]*) entering (build|learn|done)\b")
TICKET_RE = re.compile(r"(?<![A-Za-z0-9])T(\d{1,5})(?![A-Za-z0-9])")
NOT_NEEDED_RE = re.compile(r"(?:無需|无需|無須|不需要|不需|不用|不必|毋需|毋須)(?:要)?\s*(?:你|Kent|Captain)"
                           r"|(?:no need for|not for|without|nothing for)\s+(?:you|Kent|the Captain|Captain)", re.I)
STATUS_WAIT_RE = re.compile(r"(?m)^[\s`]*等待[:：]\s*(.+)$")
HANDOVER_KINDS = ("decision", "action", "review")
# Text a harness or another agent puts in a user row; the Captain's own typing never starts with these.
MACHINE_PREFIXES = ("<task-notification", "<paseo-system", "<system-reminder", "<command-name", "<local-command",
                    "[Request interrupted", "[Image:", "Agent ", "From the ", "Another Claude session",
                    "This session is being continued", "Base directory for this skill", "Caveat:")
MIN_CAPTAIN_MESSAGES = 3
PR_MATCH_MINUTES = 15
WINDOW_LEAD_MIN = 2


def parse_ts(s):
    d = dt.datetime.fromisoformat(str(s).replace("Z", "+00:00"))
    return d if d.tzinfo else d.replace(tzinfo=dt.timezone.utc)


def minutes(a, b):
    return (b - a).total_seconds() / 60.0


def day_of(t, zone):
    return t.astimezone(zone).date().isoformat()


def median(values):
    values = [v for v in values if v is not None]
    return round(statistics.median(values), 1) if values else None


def slug_pattern(slug):
    return re.compile(r"(?<![A-Za-z0-9_-])" + re.escape(slug) + r"(?![A-Za-z0-9_-])")


def run(cmd, cwd=None, timeout=60):
    try:
        p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=timeout)
    except (OSError, subprocess.TimeoutExpired):
        return 1, ""
    return p.returncode, p.stdout


def stream(path):
    """Parsed JSON lines of a file, one at a time; a damaged line is skipped."""
    try:
        with open(path, errors="replace") as f:
            for line in f:
                try:
                    d = json.loads(line)
                except ValueError:
                    continue
                if isinstance(d, dict):
                    yield d
    except OSError:
        return


def state_commits(cfg):
    rc, out = run(["git", "-C", cfg["state_dir"], "log", "--all", "--format=%H%x09%cI%x09%s"], timeout=120)
    found = {}
    for line in out.splitlines():
        sha, _, rest = line.partition("\t")
        when, _, subject = rest.partition("\t")
        m = BUILD_RE.search(subject)
        if m:
            found.setdefault(m.group(1), {}).setdefault(m.group(2), []).append(parse_ts(when))
    return found


def card_head(cfg, slug):
    base = cfg["state_dir"]
    for rel in ("%s.md", "_archive/%s.md", "%s/index.md", "_archive/%s/index.md"):
        path = os.path.join(base, rel % slug)
        if os.path.isfile(path):
            with open(path, errors="replace") as f:
                return f.read(6000)
    return None


def card_pr(cfg, slug):
    head = card_head(cfg, slug)
    m = re.search(r"(?m)^pr:\s*[^\d\n]*(\d+)\s*$", head) if head is not None else None
    return int(m.group(1)) if m else None


def card_tried(cfg, slug):
    """The card's `captain_tried` field: True, False, or None when the card or the field is missing."""
    head = card_head(cfg, slug)
    m = re.search(r"(?m)^captain_tried:(.*)$", head) if head is not None else None
    value = m[1].strip().strip("\"'").strip().lower() if m else None
    return {"yes": True, "no": False}.get(value)


def learning_entries(cfg):
    out = {}
    try:
        with open(os.path.join(cfg["repo_root"], "LEARNING.md"), errors="replace") as f:
            for line in f:
                m = re.match(r"## \S*?/([a-z0-9][a-z0-9-]*) \S+ (.*)$", line)
                if not m:
                    continue
                kv = dict(p.split("=", 1) for p in m.group(2).split() if "=" in p)
                out[m.group(1)] = {"pr": int(kv["pr"]) if kv.get("pr", "").isdigit() else None,
                                   "merge": kv.get("merge") if re.fullmatch(r"[0-9a-f]{7,40}", kv.get("merge", "")) else None}
    except OSError:
        pass
    return out


def commit_time(cfg, sha):
    rc, out = run(["git", "-C", cfg["repo_root"], "log", "-1", "--format=%cI", sha])
    try:
        return parse_ts(out.strip()) if rc == 0 and out.strip() else None
    except ValueError:
        return None


GH_PLACES = ("/opt/homebrew/bin/gh", "/usr/local/bin/gh", "~/.local/bin/gh", "/usr/bin/gh")


def find_gh(env, home=None, places=GH_PLACES):
    """The gh to run: WATCHER_GH, else the first on PATH, else a known place: a service's PATH often has none."""
    if env.get("WATCHER_GH"):
        return env["WATCHER_GH"]
    found = shutil.which("gh", path=env.get("PATH"))
    if found:
        return found
    for place in places:
        place = place.replace("~", home or os.path.expanduser("~"), 1)
        if os.access(place, os.X_OK):
            return place
    return "gh"


def merged_at(cfg, pr, cache):
    key = str(pr)
    if key in cache:
        return parse_ts(cache[key]) if cache[key] else None
    rc, out = run(list(cfg["gh"]) + ["pr", "view", str(pr), "--repo", cfg["repo"], "--json", "mergedAt"])
    if rc != 0:
        cfg.setdefault("pr_unread", set()).add(key)
        return None  # not cached: a failed call is tried again next day
    try:
        value = json.loads(out).get("mergedAt")
    except ValueError:
        return None
    if value:
        cache[key] = value
    return parse_ts(value) if value else None


def task_end(cfg, slug, start, commits, learn, cache):
    """(end time, source) in this order: the pull request's merge time when it matches the merge commit, the merge
    commit's date, the first commit entering learn or done after the start."""
    pr = card_pr(cfg, slug) or (learn.get(slug) or {}).get("pr")
    sha = (learn.get(slug) or {}).get("merge")
    sha_time = commit_time(cfg, sha) if sha else None
    merged = merged_at(cfg, pr, cache) if pr else None
    if merged is not None:
        epoch = cfg.get("repo_epoch")
        if sha_time is not None and abs(minutes(merged, sha_time)) <= PR_MATCH_MINUTES:
            return merged, "pr merge time"
        if sha_time is None and epoch is not None and start >= epoch:
            return merged, "pr merge time"
    if sha_time is not None:
        return sha_time, "merge commit date"
    later = sorted(t for k in ("learn", "done") for t in commits.get(k, []) if t >= start)
    return (later[0], "first commit entering learn (no merge found)") if later else (None, None)


def slug_of_path(path):
    if not isinstance(path, str) or not path.endswith(".md"):
        return None
    parts = path[:-3].split("/")
    stem = parts[-1] if parts[-1] != "index" else (parts[-2] if len(parts) > 1 else None)
    return stem if stem and re.fullmatch(r"[a-z0-9][a-z0-9-]*", stem) else None


class Store:
    """One Progress event log: its tickets over time, and its questions with their answers."""

    def __init__(self, path):
        self.name = os.path.basename(os.path.dirname(path))
        self.sources = {}  # ticket id -> [(time, slug or None)]
        self.asks, self.answers, self.removed = [], {}, set()
        for e in stream(path):
            kind, ts = e.get("type"), e.get("ts")
            if not ts:
                continue
            try:
                at = parse_ts(ts)
            except ValueError:
                continue
            if kind in ("ticket.add", "ticket.update") and isinstance(e.get("source"), dict) and "path" in e["source"]:
                self.sources.setdefault(e.get("id"), []).append((at, slug_of_path(e["source"]["path"])))
            elif kind == "question.ask":
                self.asks.append({"id": e.get("id"), "at": at, "ticket": e.get("ticket"), "title": str(e.get("title") or ""),
                                  "text": " ".join(str(e.get(k) or "") for k in ("title", "question", "background"))})
            elif kind == "question.answer":
                self.answers.setdefault(e.get("id"), []).append(at)
            elif kind == "question.remove":
                self.removed.add(e.get("id"))

    def ticket_slug(self, tid, at):
        best = None
        for when, slug in self.sources.get(tid, []):
            if when <= at:
                best = slug
        return best

    def answer_after(self, qid, at):
        later = [a for a in self.answers.get(qid, []) if a > at]
        return min(later) if later else None


def load_stores(cfg):
    stores = []
    for p in sorted(glob.glob(cfg["progress_logs"])):
        if os.path.isfile(p):
            stores.append(Store(p))
    return stores


ASK_LAG = dt.timedelta(minutes=2)


def asking_call_slug(calls, q):
    """The one task the main first officer's turn that made this question names, or None. The call is the one in
    the window whose input holds the question's title; with no such call, the only call in the window. A call
    that names no task or two leaves the question to the shared line."""
    near = [c for c in calls if abs((c["at"] - q["at"]).total_seconds()) <= ASK_LAG.total_seconds()]
    own = [c for c in near if q["title"].strip() and q["title"].strip() in c["text"]]
    chosen = own or (near if len(near) == 1 else [])
    named = set().union(*(c["names"] for c in chosen)) if chosen else set()
    return next(iter(named)) if len(named) == 1 else None


def questions_by_task(stores, slugs, asked=(), shared_stores=()):
    """({slug: [questions]}, [unattributed questions of `shared_stores`]). A question belongs to the task of its own
    ticket or a slug in its text, else to the task the turn that made it names (`asked`: the main-FO calls that asked
    through Progress, with the tasks their turn names); one that no task claims is left for the day's shared wait."""
    patterns = {s: slug_pattern(s) for s in slugs}
    out = {s: [] for s in slugs}
    unclaimed = []
    for st in stores:
        for q in st.asks:
            if q["id"] in st.removed:
                continue
            hit = {st.ticket_slug(q["ticket"], q["at"])} if q["ticket"] else set()
            hit |= {s for s, p in patterns.items() if p.search(q["text"])}
            if not hit & set(slugs) and st in shared_stores:
                hit = {asking_call_slug(asked, q)}
            rec = {"at": q["at"], "answered": st.answer_after(q["id"], q["at"]), "id": q["id"], "store": st.name}
            if not hit & set(slugs) and st in shared_stores:
                unclaimed.append(rec)
            for s in hit & set(slugs):
                out[s].append(rec)
    return out, unclaimed


def merge_intervals(intervals):
    total, cur = 0.0, None
    for a, b in sorted(i for i in intervals if i[1] > i[0]):
        if cur is None or a > cur[1]:
            if cur:
                total += minutes(*cur)
            cur = [a, b]
        else:
            cur[1] = max(cur[1], b)
    return total + (minutes(*cur) if cur else 0.0)


def add_tokens(total, usage):
    for k in TOKEN_KEYS:
        total[k] += usage.get(k, 0) or 0


def claude_usage(cfg, sid):
    files = glob.glob(os.path.join(glob.escape(cfg["claude_projects"]), "*", sid + ".jsonl"))
    if len(files) != 1:
        return None
    # The agent's own subagents (Task tool) write beside the session, in <session>/subagents: they are its spend.
    sub = glob.glob(os.path.join(glob.escape(files[0][:-len(".jsonl")]), "subagents", "*.jsonl"))
    last = {}
    for path in [files[0]] + sorted(sub):
        for d in stream(path):
            m = d.get("message")
            if d.get("type") == "assistant" and isinstance(m, dict) and isinstance(m.get("usage"), dict):
                last[(path != files[0], m.get("id") or d.get("uuid"))] = m["usage"]
    if not last:
        return None
    total = dict.fromkeys(TOKEN_KEYS, 0)
    for u in last.values():
        add_tokens(total, {"input": u.get("input_tokens"), "output": u.get("output_tokens"),
                           "cache_read": u.get("cache_read_input_tokens"), "cache_creation": u.get("cache_creation_input_tokens")})
    return total


def codex_file(cfg, sid):
    for pattern in (os.path.join(glob.escape(cfg["codex_sessions"]), "*", "*", "*", "rollout-*-" + sid + ".jsonl"),
                    os.path.join(glob.escape(cfg["codex_archived"]), "rollout-*-" + sid + ".jsonl")):
        found = glob.glob(pattern)
        if found:
            return found[0]
    return None


def codex_usage(cfg, sid):
    path = codex_file(cfg, sid)
    if not path:
        return None
    last = None
    try:
        with open(path, errors="replace") as f:
            for line in f:
                if '"token_count"' in line:
                    try:
                        info = json.loads(line).get("payload", {}).get("info")
                    except ValueError:
                        continue
                    if isinstance(info, dict) and isinstance(info.get("total_token_usage"), dict):
                        last = info["total_token_usage"]
    except OSError:
        return None
    if not last:
        return None
    cached = last.get("cached_input_tokens") or 0
    return {"input": max((last.get("input_tokens") or 0) - cached, 0), "output": last.get("output_tokens") or 0,
            "cache_read": cached, "cache_creation": last.get("cache_write_input_tokens") or 0}


def antigravity_file(cfg, sid):
    return os.path.join(cfg["antigravity_brain"], sid, ".system_generated", "logs", "transcript_full.jsonl")


def antigravity_usage(cfg, sid):
    total, seen = dict.fromkeys(TOKEN_KEYS, 0), False
    for d in stream(antigravity_file(cfg, sid)):
        if d.get("source") == "MODEL" and any(k in d for k in ("input_tokens", "output_tokens")):
            seen = True
            add_tokens(total, {"input": d.get("input_tokens"), "output": d.get("output_tokens"), "cache_read": d.get("cache_read_tokens")})
    return total if seen else None


def first_prompt(cfg, provider, sid):
    if provider == "claude":
        for f in glob.glob(os.path.join(glob.escape(cfg["claude_projects"]), "*", sid + ".jsonl"))[:1]:
            for d in stream(f):
                if d.get("type") == "user" and not d.get("isMeta"):
                    return message_text(d.get("message") or {})
    elif provider == "codex":
        path = codex_file(cfg, sid)
        for i, d in enumerate(stream(path) if path else ()):
            p = d.get("payload") or {}
            if p.get("type") == "user_message":
                return str(p.get("message") or "")
            if i > 80:
                break
    elif provider == "antigravity":
        for d in stream(antigravity_file(cfg, sid)):
            if d.get("type") == "USER_INPUT":
                return str(d.get("content") or "")
            break
    return ""


def session_of(rec):
    p = rec.get("persistence") if isinstance(rec.get("persistence"), dict) else {}
    sid = p.get("sessionId")
    if rec.get("provider") == "antigravity" and isinstance(sid, str) and sid.startswith("plugin:"):
        try:
            sid = json.loads(sid[7:])["data"]["sessionId"]
        except (ValueError, KeyError, TypeError):
            return None
    return sid if isinstance(sid, str) and re.fullmatch(r"[A-Za-z0-9-]{8,80}", sid) else None


def family(provider):
    if provider == "codex":
        return "codex"
    if provider == "antigravity":
        return "antigravity"
    return "claude" if re.search(r"(^|-)claude($|-)", provider or "") or provider == "claude" else None


def named_agents(cfg, slugs, earliest, skip=()):
    """Agents that name a task slug in their title, else in their first prompt: [{slug, created, provider, usage}]."""
    patterns = {s: slug_pattern(s) for s in slugs}

    def first_hit(text):
        hits = [(m.start(), -len(s), s) for s, p in patterns.items() for m in [p.search(text)] if m]
        return min(hits)[2] if hits else None
    out = []
    for path in glob.glob(os.path.join(glob.escape(cfg["paseo_agents"]), "*", "*.json")):
        try:
            with open(path) as f:
                rec = json.load(f)
            created = parse_ts(rec["createdAt"])
        except (OSError, ValueError, KeyError, TypeError):
            continue
        fam, sid = family(rec.get("provider")), session_of(rec)
        if created < earliest or fam is None or sid is None or sid in skip or cfg["repo_name"] not in str(rec.get("cwd") or ""):
            continue
        slug = first_hit(str(rec.get("title") or "")) or first_hit(first_prompt(cfg, fam, sid))
        if slug:
            reader = {"claude": claude_usage, "codex": codex_usage, "antigravity": antigravity_usage}[fam]
            out.append({"slug": slug, "created": created, "provider": fam, "usage": reader(cfg, sid)})
    return out


def token_sum(agents):
    """Summed usage of agents; None when no agent has a readable record."""
    have = [a for a in agents if a["usage"]]
    if not have:
        return None
    total = dict.fromkeys(TOKEN_KEYS, 0)
    for a in have:
        add_tokens(total, a["usage"])
    total["agents"], total["agents_with_usage"] = len(agents), len(have)
    total["total_without_cache_read"] = total["input"] + total["output"] + total["cache_creation"]
    return total


def is_captain_row(d):
    if d.get("type") != "user" or d.get("isMeta") or d.get("isCompactSummary") or d.get("origin") or d.get("isSidechain"):
        return False
    c = (d.get("message") or {}).get("content")
    if isinstance(c, list):
        if any(isinstance(x, dict) and x.get("type") == "tool_result" for x in c):
            return False
        c = " ".join(x.get("text", "") for x in c if isinstance(x, dict) and x.get("type") == "text")
    return isinstance(c, str) and bool(c.strip()) and not c.lstrip().startswith(MACHINE_PREFIXES)


def is_user_input(d):
    """Any row that starts a main-FO turn: a user row that is not a tool result."""
    if d.get("type") != "user" or d.get("isSidechain"):
        return False
    c = (d.get("message") or {}).get("content")
    return not (isinstance(c, list) and any(isinstance(x, dict) and x.get("type") == "tool_result" for x in c))


def handover_kind(block):
    """'progress' for a Progress question, 'chat' for a needs-you of kind decision, action or review, else None."""
    name, inp = block.get("name") or "", block.get("input") or {}
    if name.endswith("progress_question_ask") or (name == "Bash" and "paseo-progress question ask" in str(inp.get("command", ""))):
        return "progress"
    if name.endswith("follow_needs_you") and inp.get("kind") in HANDOVER_KINDS:
        return "chat"
    return None


def has_marker(path):
    try:
        with open(path, "rb") as f:
            for line in f:
                if b"follow_needs_you" in line or b"progress_question_ask" in line or b"question ask" in line:
                    return True
    except OSError:
        pass
    return False


def read_session(path):
    """One streaming pass: the Captain's message times and, per turn, tokens, text, handover and status block."""
    captain, turns, cur, cwd = [], [], None, None

    def close():
        if cur and cur["end"] is not None:
            turns.append(cur)
    for d in stream(path):
        cwd = cwd or d.get("cwd")
        try:
            at = parse_ts(d["timestamp"])
        except (KeyError, ValueError):
            continue
        if is_user_input(d):
            close()
            cur = {"start": at, "end": None, "usage": {}, "text": [], "handover": set(), "final": "", "progress_ask": False, "ask_times": []}
            if is_captain_row(d):
                captain.append(at)
        elif d.get("type") == "assistant" and cur is not None and not d.get("isSidechain"):
            m = d.get("message") or {}
            cur["end"] = at
            if isinstance(m.get("usage"), dict):
                cur["usage"][m.get("id") or d.get("uuid")] = m["usage"]
            for b in m.get("content") if isinstance(m.get("content"), list) else []:
                if not isinstance(b, dict):
                    continue
                if b.get("type") == "text":
                    cur["text"].append(b.get("text") or "")
                    cur["final"] = b.get("text") or ""
                elif b.get("type") == "tool_use":
                    cur["text"].append(json.dumps(b.get("input") or {}, ensure_ascii=False))
                    kind = handover_kind(b)
                    if kind:
                        cur["handover"].add(kind)
                    if kind == "progress":
                        cur["ask_times"].append((at, json.dumps(b.get("input") or {}, ensure_ascii=False)))
    close()
    return captain, turns, cwd


def names_him(turn):
    """The turn ends by handing him something: a needs-you of kind decision, action or review, or a status block
    that names him under 等待. A turn that also asked through Progress is covered by that question's own record."""
    if "progress" in turn["handover"]:
        return False
    if "chat" in turn["handover"]:
        return True
    for value in STATUS_WAIT_RE.findall(turn["final"]):
        v = value.strip().strip("`")
        if not re.match(r"(無|None|none|N/A|-)", v) and re.search(r"你|Kent|Captain", NOT_NEEDED_RE.sub("", v)):
            return True
    return False


def main_fo_sessions(cfg, since):
    found = []
    for path in glob.glob(os.path.join(glob.escape(cfg["claude_projects"]), "*", "*.jsonl")):
        try:
            if os.path.getmtime(path) < since.timestamp() or os.path.getsize(path) == 0 or not has_marker(path):
                continue
        except OSError:
            continue
        captain, turns, cwd = read_session(path)
        here = cwd == cfg["repo_root"] or str(cwd).startswith(cfg["repo_root"].rstrip("/") + "/")
        if here and len(captain) >= MIN_CAPTAIN_MESSAGES and any(t["handover"] for t in turns):
            found.append({"path": path, "captain": captain, "turns": turns})
    return found


def turn_slugs(turn, patterns, stores, tasks, at):
    text = "\n".join(turn["text"])
    names = {s for s, p in patterns.items() if p.search(text)}
    for tid in set(TICKET_RE.findall(text)):
        for st in stores:
            slug = st.ticket_slug("T" + tid, at)
            if slug in tasks:
                names.add(slug)
    return names


def main_stores(cfg, stores):
    return [s for s in stores if s.name.startswith(cfg["repo_name"] + "-")] or stores


def subagent_usage(path):
    """(first timestamp, first prompt, {message id: usage}) of one subagent transcript."""
    first, prompt, usage = None, "", {}
    for d in stream(path):
        if first is None:
            try:
                first = parse_ts(d["timestamp"])
            except (KeyError, ValueError):
                pass
        m = d.get("message")
        if d.get("type") == "user" and not prompt and isinstance(m, dict):
            prompt = message_text(m)
        if d.get("type") == "assistant" and isinstance(m, dict) and isinstance(m.get("usage"), dict):
            usage[m.get("id") or d.get("uuid")] = m["usage"]
    return first, prompt, usage


def first_officer(cfg, tasks, stores, zone, since):
    """Per-task and shared (per local day) tokens of the main first officer and of its own subagents, his waits in
    chat, and the turns that asked through Progress."""
    patterns = {s: slug_pattern(s) for s in tasks}
    main = main_stores(cfg, stores)
    tok, tok_shared = {}, {}
    waits, waits_shared, asked = {}, [], []
    sessions = main_fo_sessions(cfg, since)

    def count(usage, names, at):
        total = dict.fromkeys(TOKEN_KEYS, 0)
        for u in usage.values():
            add_tokens(total, {"input": u.get("input_tokens"), "output": u.get("output_tokens"),
                               "cache_read": u.get("cache_read_input_tokens"), "cache_creation": u.get("cache_creation_input_tokens")})
        if usage:
            bucket = tok.setdefault(next(iter(names)), dict.fromkeys(TOKEN_KEYS, 0)) if len(names) == 1 else \
                tok_shared.setdefault(day_of(at, zone), dict.fromkeys(TOKEN_KEYS, 0))
            add_tokens(bucket, total)
    for sess in sessions:
        for t in sess["turns"]:
            names = turn_slugs(t, patterns, main, tasks, t["end"])
            count(t["usage"], names, t["end"])
            asked.extend({"at": at, "text": text, "names": set(names)} for at, text in t["ask_times"])
            if names_him(t):
                later = [c for c in sess["captain"] if c > t["end"]]
                if later:
                    iv = (t["end"], min(later))
                    if len(names) == 1:
                        waits.setdefault(next(iter(names)), []).append(iv)
                    else:
                        waits_shared.append(iv)
        for sub in sorted(glob.glob(os.path.join(glob.escape(sess["path"][:-len(".jsonl")]), "subagents", "*.jsonl"))):
            first, prompt, usage = subagent_usage(sub)
            if first is not None:
                count(usage, {s for s, p in patterns.items() if p.search(prompt)}, first)
    ids = {os.path.basename(s["path"])[:-len(".jsonl")] for s in sessions}
    return {"sessions": len(sessions), "session_ids": ids, "tokens": tok, "tokens_shared": tok_shared, "waits": waits,
            "waits_shared": waits_shared, "asked": asked}


def split_by_day(intervals, zone):
    """{local day: [intervals]}: each interval cut at local midnight so a day never holds more than 24 hours."""
    out = {}
    for a, b in intervals:
        while a < b:
            local = a.astimezone(zone)
            midnight = (local + dt.timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0).astimezone(dt.timezone.utc)
            piece_end = min(b, midnight)
            out.setdefault(local.date().isoformat(), []).append((a, piece_end))
            a = piece_end
    return out

STAGE_WORDS = ("build", "verify", "review", "walk", "try", "learn", "screenshot", "plan", "shape", "triage", "council")
SKILL_STAGES = {"build": "build", "verify": "verify", "review": "review", "review-diff": "review", "try": "try",
                "learn": "learn", "plan": "plan", "shape": "shape", "triage": "triage", "council": "council",
                "council-member": "council"}
SKILL_RE = re.compile(r"delegated-engineering:([a-z][a-z-]*)")
PR_RE = re.compile(r"(?i)(?:\bPR\s*#?|pull request\s*#?|/pull/)(\d+)\b")


def card_slugs(cfg):
    """{slug: pr number or None} of every card in the state checkout, open or archived."""
    base, found = cfg["state_dir"], {}
    for pattern in ("*.md", "*/index.md", "_archive/*.md", "_archive/*/index.md"):
        for path in sorted(glob.glob(os.path.join(glob.escape(base), pattern))):
            slug = slug_of_path(os.path.relpath(path, base).replace(os.sep, "/"))
            if slug and slug not in found:
                found[slug] = card_pr(cfg, slug)
    return found


def stage_of(label, prompt):
    word = re.match(r"\s*([A-Za-z]+)(?![A-Za-z0-9_-])", label or "")
    if word and word.group(1).lower() in STAGE_WORDS:
        return word.group(1).lower()
    for skill in SKILL_RE.findall(prompt or ""):
        if skill in SKILL_STAGES:
            return SKILL_STAGES[skill]
    return None


def slug_for(label, prompt, cards):
    """The card a dispatch is about, first hit of: a slug in its description, a `PR <n>` in it that a card's `pr:`
    names, a card path in its prompt, a slug in it, a `PR <n>` in it; else None."""
    def first(patterns, text):
        hits = [(m.start(), -len(s), s) for s, p in patterns.items() for m in [p.search(text)] if m]
        return min(hits)[2] if hits else None
    plain = {s: slug_pattern(s) for s in cards}
    paths = {s: re.compile(r"/" + re.escape(s) + r"(?:\.md|/index\.md)(?![A-Za-z0-9_-])") for s in cards}
    by_pr = {pr: s for s, pr in cards.items() if pr}

    def by_number(text):
        return next((by_pr[int(n)] for n in PR_RE.findall(text) if int(n) in by_pr), None)
    return (first(plain, label or "") or by_number(label or "") or first(paths, prompt or "")
            or first(plain, prompt or "") or by_number(prompt or ""))


def labels_of(labels, cards):
    """(slug, stage) a Paseo agent's `task` and `stage` labels name, each None unless it is a non-empty string that
    names a card (task) or a word in STAGE_WORDS (stage); the caller falls back to the title and work order."""
    if not isinstance(labels, dict):
        return None, None
    task, stage = labels.get("task"), labels.get("stage")
    task = task if isinstance(task, str) and task in cards else None
    stage = stage if isinstance(stage, str) and stage in STAGE_WORDS else None
    return task, stage


def dispatch_id(provider, native):
    return "%s-%s" % (provider, hashlib.sha256(native.encode()).hexdigest()[:12])


def message_text(m):
    c = m.get("content") if isinstance(m, dict) else None
    return c if isinstance(c, str) else " ".join(str(x.get("text") or "") for x in c if isinstance(x, dict)) if isinstance(c, list) else ""


def scan_claude(path):
    """One pass over a Claude transcript: first time, cwd, work order, and usage once per message id with its model."""
    first, cwd, prompt, usage = None, None, "", {}
    for d in stream(path):
        cwd = cwd or d.get("cwd")
        if first is None:
            try:
                first = parse_ts(d["timestamp"])
            except (KeyError, ValueError):
                pass
        m = d.get("message")
        if d.get("type") == "user" and not d.get("isMeta") and not prompt and isinstance(m, dict):
            prompt = message_text(m)
        if d.get("type") == "assistant" and isinstance(m, dict) and isinstance(m.get("usage"), dict):
            usage[m.get("id") or d.get("uuid")] = (m.get("model"), m["usage"])
    return {"first": first, "cwd": cwd, "prompt": prompt, "usage": usage}


def claude_split(pairs):
    """(four-way tokens with `spent`, {model: spent}) of (model, usage) pairs; synthetic rows are not spend."""
    total, models = dict.fromkeys(TOKEN_KEYS, 0), {}
    for model, u in pairs:
        if model == "<synthetic>":
            continue
        one = dict.fromkeys(TOKEN_KEYS, 0)
        add_tokens(one, {"input": u.get("input_tokens"), "output": u.get("output_tokens"),
                         "cache_read": u.get("cache_read_input_tokens"), "cache_creation": u.get("cache_creation_input_tokens")})
        add_tokens(total, one)
        models[model or "unknown"] = models.get(model or "unknown", 0) + one["input"] + one["output"] + one["cache_creation"]
    total["spent"] = total["input"] + total["output"] + total["cache_creation"]
    return (total, models) if models else (None, {})


def codex_scan(cfg, sid):
    """(tokens or None, {model: spent}, effort) of a Codex rollout; the last token_count is credited to the last
    model its turns name."""
    usage, path = codex_usage(cfg, sid), codex_file(cfg, sid)
    model, effort = None, None
    for d in stream(path) if path else ():
        p = d.get("payload")
        if d.get("type") == "turn_context" and isinstance(p, dict):
            model, effort = p.get("model") or model, p.get("effort") or effort
    if usage is None:
        return None, {}, effort
    usage["spent"] = usage["input"] + usage["output"] + usage["cache_creation"]
    return usage, {model or "unknown": usage["spent"]}, effort


def work_order(cfg, fam, sid):
    """The prompt a Paseo agent was given. A Codex rollout that has no `user_message` event keeps it in its first
    user `response_item` that is not injected instructions."""
    text = first_prompt(cfg, fam, sid)
    path = codex_file(cfg, sid) if fam == "codex" and not text else None
    for i, d in enumerate(stream(path) if path else ()):
        p = d.get("payload") or {}
        if d.get("type") == "response_item" and p.get("type") == "message" and p.get("role") == "user":
            text = " ".join(x.get("text", "") for x in p.get("content") or [] if isinstance(x, dict))
            if not text.startswith(("# AGENTS.md", "<environment_context", "<user_instructions")):
                return text
        if i > 80:
            break
    return text


def dominant(models):
    return max(models.items(), key=lambda kv: (kv[1], kv[0]))[0] if models else None


LINE_KEYS = ("id", "at", "slug", "stage", "provider", "model", "effort", "order_path", "tokens", "tokens_by_model")


def kept_line(d):
    """True for a line that has every key and readable shapes; the ledger is the one place a damaged line could
    otherwise stop every project's run."""
    try:
        parse_ts(d["at"])
        return (all(k in d for k in LINE_KEYS) and isinstance(d["id"], str)
                and (d["tokens_by_model"] is None or (isinstance(d["tokens_by_model"], dict)
                     and all(isinstance(n, (int, float)) for n in d["tokens_by_model"].values()))))
    except (KeyError, ValueError, TypeError, AttributeError):
        return False


def previous_ledger(cfg):
    """{id: line} of dispatches.jsonl as an earlier run wrote it; a line that is damaged or incomplete is dropped."""
    return {d["id"]: d for d in stream(os.path.join(cfg.get("ledger_dir") or "", "dispatches.jsonl")) if kept_line(d)}


def merge_ledger(cfg, found):
    """Lines of earlier runs whose logs the host has since deleted stay; a dispatch seen again replaces its old line,
    except that what its logs no longer give (tokens with their model, work order, effort, slug, stage) keeps the
    earlier value. A kept line is not re-judged once its source is gone."""
    kept = previous_ledger(cfg)
    merged = {i: d for i, d in kept.items() if parse_ts(d["at"]) >= cfg["since"]}
    for d in found:
        old = kept.get(d["id"])
        if old:
            if d["tokens"] is None and old["tokens"] is not None:
                d["tokens"], d["tokens_by_model"], d["model"] = old["tokens"], old["tokens_by_model"], old["model"]
            for key in ("order_path", "effort", "slug", "stage"):
                if d[key] is None:
                    d[key] = old[key]
        merged[d["id"]] = d
    return sorted(merged.values(), key=lambda e: (e["at"], e["id"]))


def dispatches(cfg, skip=()):
    """One entry per dispatched worker that began since cfg['since'], from logs the hosts keep: Claude subagents
    (`<session>/subagents`) and Paseo agents of any provider, except sessions in `skip` (the main first officers).
    {id, at, slug, stage, provider, model, effort, order_path, tokens, tokens_by_model, order}."""
    cards, out = card_slugs(cfg), []
    root = cfg["repo_root"].rstrip("/")

    def entry(native, provider, at, label, order, model, effort, tokens, models, labels=None):
        did = dispatch_id(provider, native)
        task, stage = labels_of(labels, cards)
        slug = task or slug_for(label, order, cards)
        out.append({"id": did, "at": at.isoformat(), "slug": slug, "stage": stage or stage_of(label, order),
                    "provider": provider, "model": dominant(models) or model, "effort": effort,
                    "order_path": "work-orders/%s.txt" % did if order else None, "tokens": tokens,
                    "tokens_by_model": models or None, "order": order})
    for meta in sorted(glob.glob(os.path.join(glob.escape(cfg["claude_projects"]), "*", "*", "subagents", "*.meta.json"))):
        try:
            with open(meta) as f:
                info = json.load(f)
        except (OSError, ValueError):
            continue
        scan = scan_claude(meta[:-len(".meta.json")] + ".jsonl")
        cwd = str(scan["cwd"] or "")
        if not isinstance(info, dict) or scan["first"] is None or scan["first"] < cfg["since"] or not (cwd == root or cwd.startswith(root + "/")):
            continue
        tokens, models = claude_split(scan["usage"].values())
        entry(os.path.relpath(meta, cfg["claude_projects"]), "claude", scan["first"], str(info.get("description") or ""), scan["prompt"],
              info.get("model") or info.get("pickedEffortModel"), info.get("effort"), tokens, models)
    for path in sorted(glob.glob(os.path.join(glob.escape(cfg["paseo_agents"]), "*", "*.json"))):
        try:
            with open(path) as f:
                rec = json.load(f)
            created = parse_ts(rec["createdAt"])
        except (OSError, ValueError, KeyError, TypeError):
            continue
        fam, sid = family(rec.get("provider")), session_of(rec)
        if created < cfg["since"] or fam is None or sid is None or sid in skip or cfg["repo_name"] not in str(rec.get("cwd") or ""):
            continue
        conf = rec.get("config") if isinstance(rec.get("config"), dict) else {}
        persisted = rec.get("persistence") if isinstance(rec.get("persistence"), dict) else {}
        meta = persisted.get("metadata") if isinstance(persisted.get("metadata"), dict) else {}
        model, effort = conf.get("model") or meta.get("model"), conf.get("thinkingOptionId") or meta.get("thinkingOptionId")
        tokens, models = None, {}
        if fam == "claude":
            files = glob.glob(os.path.join(glob.escape(cfg["claude_projects"]), "*", sid + ".jsonl"))
            tokens, models = claude_split(scan_claude(files[0])["usage"].values()) if len(files) == 1 else (None, {})
        elif fam == "codex":
            tokens, models, seen = codex_scan(cfg, sid)
            effort = effort or seen
        else:
            tokens = antigravity_usage(cfg, sid)
            if tokens:
                tokens["spent"] = tokens["input"] + tokens["output"] + tokens["cache_creation"]
                models = {model or "unknown": tokens["spent"]}
        entry(sid, fam, created, str(rec.get("title") or ""), work_order(cfg, fam, sid), model, effort, tokens, models,
              labels=rec.get("labels"))
    out.sort(key=lambda e: (e["at"], e["id"]))
    return out


PRICE_KEYS = ("input", "output", "cache_read", "cache_write_5m")


def load_prices(path):
    """{model: {input, output, cache_read, cache_write_5m}} in USD per million tokens; an entry missing a number, or a
    file that cannot be read, prices nothing."""
    try:
        with open(path) as f:
            table = json.load(f).get("prices")
    except (OSError, ValueError, AttributeError):
        return {}
    if not isinstance(table, dict):
        return {}
    return {m: p for m, p in table.items()
            if isinstance(p, dict) and all(isinstance(p.get(k), (int, float)) for k in PRICE_KEYS)}


def task_name(text):
    """The slug a review card's `task:` names: its first word without quotes or a leading folder (`docs/dev/<slug> (note)`)."""
    words = text.strip("\"' ").split()
    return os.path.basename(words[0]) if words else ""


def review_rounds(cfg):
    """{pr number: [(task, round)]} of the review cards, open and archived, that have a `pr:` and a numeric `round:`."""
    base, found = cfg.get("review_dir"), {}
    for pattern in ("*.md", "_archive/*.md"):
        for path in sorted(glob.glob(os.path.join(glob.escape(base or "/nonexistent"), pattern))):
            try:
                with open(path, errors="replace") as f:
                    head = f.read(3000)
            except OSError:
                continue
            fields = dict(re.findall(r"(?m)^(task|pr|round):[ \t]*(.*?)[ \t]*$", head.split("\n---", 1)[0]))
            if re.fullmatch(r"[0-9]+", fields.get("pr", "")) and re.fullmatch(r"[0-9]+", fields.get("round", "")):
                found.setdefault(int(fields["pr"]), []).append((task_name(fields.get("task", "")), int(fields["round"])))
    return found


def review_round(cards, pr, slug):
    """Highest `round:` among the cards of pull request `pr`. Review cards of two numberings share a number, so a card
    that names the task wins, else one that names no task; a card naming another task is not this task's."""
    mine = cards.get(pr, [])
    for wanted in (slug, ""):
        rounds = [n for task, n in mine if task == wanted]
        if rounds:
            return max(rounds)
    return None


def task_cost(mine, prices):
    """USD of a task's dispatches that have tokens, or None when one of them spans several models (the ledger keeps the
    four token kinds per dispatch, not per model), names a model without a price, or has an unreadable token split."""
    total, seen = 0.0, False
    for d in mine:
        models = d["tokens_by_model"]
        if not models:
            continue
        price = prices.get(next(iter(models))) if len(models) == 1 else None
        try:
            t = d["tokens"]
            total += (t["input"] * price["input"] + t["output"] * price["output"] + t["cache_creation"] * price["cache_write_5m"]
                      + t["cache_read"] * price["cache_read"]) / 1e6
        except (KeyError, TypeError):
            return None
        seen = True
    return round(total, 4) if seen else None


def use_rate(mine):
    """Share of a task's dispatched tokens on dispatches whose stage had not been seen earlier for the task; None when
    no dispatch has tokens or one that has them has no stage."""
    first, kept, seen = 0, 0, set()
    for d in sorted(mine, key=lambda d: d["at"]):
        n = sum((d["tokens_by_model"] or {}).values())
        if not n:
            continue
        if not isinstance(d["stage"], str):
            return None
        kept += n
        if d["stage"] not in seen:
            first += n
        seen.add(d["stage"])
    return round(first / kept, 3) if kept else None


def share(hits, of):
    return round(hits / of, 3) if of else None


def spent(usage):
    return None if usage is None else usage["input"] + usage["output"] + usage["cache_creation"]


def coverage(rows, dispatched):
    """Shares of `rows` with a token figure in the ledger and with each outcome field non-null, and of `dispatched`
    carrying a task slug; None when there is nothing to share over."""
    out = {"tasks_with_tokens": share(sum(1 for r in rows if r["tokens_by_model"]), len(rows))}
    for key in ("review_round", "cost_usd", "use_rate"):
        out[key] = share(sum(1 for r in rows if r.get(key) is not None), len(rows))
    out["dispatches_with_slug"] = share(sum(1 for d in dispatched if d["slug"]), len(dispatched))
    return out


def compute(cfg):
    zone, since = cfg["zone"], cfg["since"]
    commits = state_commits(cfg)
    starts = {s: min(c["build"]) for s, c in commits.items() if "build" in c}
    starts = {s: t for s, t in starts.items() if t >= since}
    learn = learning_entries(cfg)
    cache = {}
    try:
        with open(cfg["pr_cache"]) as f:
            cache = json.load(f)
    except (OSError, ValueError):
        pass
    stores = load_stores(cfg)
    slugs = sorted(starts)
    fo = first_officer(cfg, set(slugs), stores, zone, since) if slugs else \
        {"sessions": 0, "session_ids": set(), "tokens": {}, "tokens_shared": {}, "waits": {}, "waits_shared": [], "asked": []}
    qs, unclaimed = questions_by_task(stores, slugs, fo["asked"], main_stores(cfg, stores))
    agents = named_agents(cfg, slugs, min(starts.values()) - dt.timedelta(days=1), fo["session_ids"]) if slugs else []
    unclaimed_waits = [(q["at"], q["answered"]) for q in unclaimed if q["answered"] and q["at"] >= since]
    skip = fo["session_ids"] if slugs else {os.path.basename(x["path"])[:-len(".jsonl")] for x in main_fo_sessions(cfg, since)}
    ledger = merge_ledger(cfg, dispatches(cfg, skip))
    cards, prices = review_rounds(cfg), load_prices(cfg.get("price_table") or "")
    rows = []
    for slug in slugs:
        start = starts[slug]
        end, source = task_end(cfg, slug, start, commits[slug], learn, cache)
        row = {"slug": slug, "day": day_of(start, zone), "build_start": start.isoformat(), "end": end.isoformat() if end else None,
               "end_source": source, "total_min": None, "wait_min": None, "wait_chat_min": None, "active_min": None,
               "q_before": sum(1 for q in qs[slug] if q["at"] < start), "q_after": None,
               "tokens_agents": None, "tokens_fo": spent(fo["tokens"].get(slug)), "tokens_by_model": None,
               "captain_tried": card_tried(cfg, slug), "notes": []}
        for d in ledger:
            for model, n in (d["tokens_by_model"] or {}).items():
                if d["slug"] == slug:
                    row["tokens_by_model"] = row["tokens_by_model"] or {}
                    row["tokens_by_model"][model] = row["tokens_by_model"].get(model, 0) + n
        sent = [d for d in ledger if d["slug"] == slug]
        pr = card_pr(cfg, slug)
        row.update(review_round=review_round(cards, pr, slug) if pr else None, cost_usd=task_cost(sent, prices), use_rate=use_rate(sent))
        mine = [a for a in agents if a["slug"] == slug]
        window = [a for a in mine if a["created"] >= start - dt.timedelta(minutes=WINDOW_LEAD_MIN) and (end is None or a["created"] <= end)]
        row["tokens_agents"] = spent(token_sum(window))
        row["agents_in_window"], row["agents_with_usage"] = len(window), sum(1 for a in window if a["usage"])
        if end is not None and end >= start:
            after = [q for q in qs[slug] if start <= q["at"] <= end]
            row["q_after"] = len(after)
            log_iv = [(q["at"], min(q["answered"] or end, end)) for q in after]
            chat_iv = [(max(a, start), min(b, end)) for a, b in fo["waits"].get(slug, [])]
            row["total_min"] = round(minutes(start, end), 1)
            row["wait_min"] = round(merge_intervals(log_iv + chat_iv), 1)
            row["wait_chat_min"] = round(merge_intervals(chat_iv), 1)
            row["active_min"] = round(row["total_min"] - row["wait_min"], 1)
        if end is None:
            row["notes"].append("沒有結束時間")
        elif source and source.startswith("first commit"):
            row["notes"].append("結束時間是退而求其次（進入學習階段的提交）")
        rows.append(row)
    shared_waits = split_by_day(fo["waits_shared"] + unclaimed_waits, zone)
    days = {}
    for r in rows:
        days.setdefault(r["day"], []).append(r)
    daily = []
    first_day = day_of(since, zone)
    for day in sorted(d for d in set(days) | set(fo["tokens_shared"]) | set(shared_waits) if d >= first_day):
        rs = days.get(day, [])
        done = [r for r in rs if r["total_min"] is not None]
        shared_wait = merge_intervals(shared_waits.get(day, []))
        daily.append({
            "day": day, "tasks": len(rs), "with_end": len(done),
            "q_after": median([r["q_after"] for r in done]), "total_min": median([r["total_min"] for r in done]),
            "wait_min": median([r["wait_min"] for r in done]), "active_min": median([r["active_min"] for r in done]),
            "tokens_agents": median([r["tokens_agents"] for r in done]),
            "tokens_covered": sum(1 for r in done if r["tokens_agents"] is not None),
            "shared_fo_tokens": spent(fo["tokens_shared"].get(day)) if day in fo["tokens_shared"] else None,
            "shared_wait_min": round(shared_wait, 1) if day in shared_waits else None,
            "coverage": coverage(rs, [d for d in ledger if day_of(parse_ts(d["at"]), zone) == day])})
    every = [r for r in rows if r["total_min"] is not None]
    total = {"day": "all", "tasks": len(rows), "with_end": len(every),
             "q_after": median([r["q_after"] for r in every]), "total_min": median([r["total_min"] for r in every]),
             "wait_min": median([r["wait_min"] for r in every]), "active_min": median([r["active_min"] for r in every]),
             "tokens_agents": median([r["tokens_agents"] for r in every]),
             "tokens_covered": sum(1 for r in every if r["tokens_agents"] is not None),
             "shared_fo_tokens": None, "shared_wait_min": None, "coverage": coverage(rows, ledger)}
    try:
        os.makedirs(os.path.dirname(cfg["pr_cache"]), exist_ok=True)
        with open(cfg["pr_cache"], "w") as f:
            json.dump(cache, f)
    except OSError:
        pass
    return {"generated": dt.datetime.now(dt.timezone.utc).isoformat(), "since": since.isoformat(), "zone": str(zone),
            "main_fo_sessions": fo["sessions"], "pr_unread": len(cfg.get("pr_unread", ())), "dispatches": ledger, "tasks": rows, "days": daily, "all": total}


def activity_line(result, day):
    """The one Progress Activity line of a day: the medians of the tasks that started building on `day` (YYYY-MM-DD)."""
    label = "%s/%s" % (day[5:7], day[8:10])
    row = next((d for d in result["days"] if d["day"] == day), None)
    if not row or not row["tasks"]:
        return "任務指標 %s：當天沒有開工的任務" % label

    def fmt(v, shape):
        return "缺" if v is None else shape % v
    return "任務指標 %s（%d 件）：開工後問我 %s 次｜總耗時 %s 分｜等我 %s 分｜工作 %s 分" % (
        label, row["tasks"], fmt(row["q_after"], "%g"), fmt(row["total_min"], "%.1f"), fmt(row["wait_min"], "%.1f"),
        fmt(row["active_min"], "%.1f"))


def cell(v, fmt="%s"):
    return '<td class="n missing">缺</td>' if v is None else '<td class="n">%s</td>' % html.escape(fmt % v)


def tokens_cell(v):
    return cell(v, "%s") if v is None else '<td class="n">%s</td>' % ("{:,}".format(int(v)))


def render_html(result):
    day_rows = []
    for d in result["days"] + [result["all"]]:
        day_rows.append("<tr><td>%s</td><td class='n'>%d</td><td class='n'>%d</td>%s%s%s%s%s<td class='n'>%d / %d</td></tr>" % (
            html.escape("全部" if d["day"] == "all" else d["day"]), d["tasks"], d["with_end"], cell(d["q_after"]),
            cell(d["total_min"]), cell(d["wait_min"]), cell(d["active_min"]), tokens_cell(d["tokens_agents"]),
            d["tokens_covered"], d["with_end"]))
    shared = ["<tr><td>%s</td>%s%s</tr>" % (html.escape(d["day"]), tokens_cell(d["shared_fo_tokens"]), cell(d["shared_wait_min"]))
              for d in result["days"]]
    task_rows = []
    for r in sorted(result["tasks"], key=lambda r: r["build_start"]):
        task_rows.append("<tr><td>%s</td><td>%s</td><td>%s</td>%s%s%s%s%s%s<td>%s</td></tr>" % (
            html.escape(r["slug"]), r["day"], html.escape(r["end_source"] or "缺"), cell(r["q_after"]), cell(r["total_min"]),
            cell(r["wait_min"]), cell(r["active_min"]), tokens_cell(r["tokens_agents"]), tokens_cell(r["tokens_fo"]),
            html.escape("；".join(r["notes"]))))
    return """<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><title>任務指標</title><style>
body{font:14px/1.5 -apple-system,"PingFang TC","Noto Sans TC",sans-serif;margin:24px;color:#1b1f24;background:#fff}
h1{font-size:20px}h2{font-size:16px;margin-top:28px}p.note{color:#57606a;max-width:70em}
table{border-collapse:collapse;margin:8px 0}th,td{border:1px solid #d0d7de;padding:4px 10px;text-align:left}
th{background:#f6f8fa}td.n{text-align:right;font-variant-numeric:tabular-nums}td.missing{color:#8c959f}
</style></head><body><h1>任務指標（每天由看守自己算）</h1>
<p class="note">產生時間 %(generated)s；統計從 %(since)s 起開工的任務；主 FO 工作階段 %(sessions)d 個。「缺」表示算不出來，不是 0。
分鐘為中位數；token 不含快取讀取。「開工」指卡片第一次進入建置階段。</p>
<h2>每日中位數（依開工日）</h2>
<table><tr><th>開工日</th><th>任務數</th><th>有結束時間</th><th>開工後問我次數</th><th>總耗時（分）</th><th>等我（分）</th><th>工作時間（分）</th><th>代理 token</th><th>token 有數字的任務</th></tr>
%(days)s</table>
<h2>共用（無法歸到單一任務）的主 FO</h2>
<table><tr><th>日</th><th>主 FO token</th><th>等我（分）</th></tr>%(shared)s</table>
<h2>每個任務</h2>
<table><tr><th>任務</th><th>開工日</th><th>結束時間來源</th><th>開工後問我次數</th><th>總耗時（分）</th><th>等我（分）</th><th>工作時間（分）</th><th>代理 token</th><th>主 FO token</th><th>備註</th></tr>
%(tasks)s</table></body></html>
""" % {"generated": html.escape(result["generated"]), "since": html.escape(result["since"][:10]),
       "sessions": result["main_fo_sessions"], "days": "".join(day_rows), "shared": "".join(shared), "tasks": "".join(task_rows)}


def build_cfg(repo_root, state_dir, out_dir, env=None, home=None):
    """Sources for one project. Each can be moved with the same WATCHER_* variables the watcher already reads."""
    env = os.environ if env is None else env
    home = home or os.path.expanduser("~")
    since = parse_ts(env.get("WATCHER_METRICS_SINCE", "2026-12-07T00:00:00+08:00"))
    rc, remote = run(["git", "-C", repo_root, "remote", "get-url", "origin"])
    m = re.search(r"github\.com[:/]([^/]+/[^/]+?)(?:\.git)?\s*$", remote)
    epoch = env.get("WATCHER_METRICS_REPO_EPOCH", "2026-12-08T11:04:00+08:00")
    return {
        "repo_root": repo_root, "state_dir": state_dir, "ledger_dir": out_dir, "repo_name": os.path.basename(repo_root.rstrip("/")),
        "repo": m.group(1) if m else "", "gh": [find_gh(env, home)],
        "review_dir": env.get("WATCHER_METRICS_REVIEW_DIR", os.path.join(os.path.dirname(os.path.dirname(state_dir.rstrip("/"))), "review", ".spacedock-state")),
        "price_table": env.get("WATCHER_METRICS_PRICES", os.path.join(os.path.dirname(os.path.abspath(__file__)), "model-prices.json")),
        "repo_epoch": parse_ts(epoch) if epoch else None, "since": since,
        "zone": dt.datetime.now().astimezone().tzinfo, "pr_cache": os.path.join(out_dir, "pr-merge-cache.json"),
        "progress_logs": env.get("WATCHER_METRICS_PROGRESS_LOGS", os.path.join(home, ".local", "state", "paseo-progress", "*", "progress.jsonl")),
        "paseo_agents": env.get("WATCHER_PASEO_RECORDS", os.path.join(home, ".paseo", "agents")),
        "claude_projects": env.get("WATCHER_CLAUDE_PROJECTS", os.path.join(home, ".claude", "projects")),
        "codex_sessions": env.get("WATCHER_CODEX_SESSIONS", os.path.join(home, ".codex", "sessions")),
        "codex_archived": env.get("WATCHER_CODEX_ARCHIVED", os.path.join(home, ".codex", "archived_sessions")),
        "antigravity_brain": env.get("WATCHER_ANTIGRAVITY_BRAIN", os.path.join(home, ".gemini", "antigravity-cli", "brain"))}


def write_dispatches(out_dir, entries):
    """dispatches.jsonl (one line per dispatch, oldest first) and work-orders/<id>.txt; the order text stays out of the
    line. Returns the entries as written."""
    os.makedirs(os.path.join(out_dir, "work-orders"), exist_ok=True)
    lines = []
    for e in entries:
        order = e.pop("order", None)
        if e["order_path"] and order:
            with open(os.path.join(out_dir, e["order_path"]), "w", errors="backslashreplace") as f:
                f.write(order)
        lines.append(json.dumps(e, ensure_ascii=False))
    tmp = os.path.join(out_dir, "dispatches.jsonl.tmp")
    with open(tmp, "w") as f:
        f.write("".join(line + "\n" for line in lines))
    os.replace(tmp, os.path.join(out_dir, "dispatches.jsonl"))
    return entries


def write_outputs(cfg, out_dir):
    """Compute and write metrics.json (dated copy kept), report.html and the dispatch ledger into out_dir; returns the
    result (its `dispatches` are in dispatches.jsonl, not in metrics.json)."""
    result = compute(cfg)
    os.makedirs(out_dir, exist_ok=True)
    ledger = write_dispatches(out_dir, result.pop("dispatches"))
    day = day_of(parse_ts(result["generated"]), cfg["zone"])
    for name, text in (("metrics-%s.json" % day, json.dumps(result, ensure_ascii=False, indent=1)),
                       ("metrics-latest.json", json.dumps(result, ensure_ascii=False, indent=1)),
                       ("report.html", render_html(result))):
        tmp = os.path.join(out_dir, name + ".tmp")
        with open(tmp, "w") as f:
            f.write(text)
        os.replace(tmp, os.path.join(out_dir, name))
    result["dispatches"] = ledger
    return result
