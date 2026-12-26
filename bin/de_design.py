import html
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from pathlib import Path

GUIDE = """Before you draw a screen, write story.md. The first thing you show is one person
finishing one real task, in three to five steps the reader can click through.
Never the whole screen with everything on it.

Write these lines, and nothing else. Answer each from what you were given or can
read; write `unknown` and what you would ask, never an invention.

Settle the Goal first. Find where he said why he wants this screen and copy those
words. The story shows that being met: it is the largest thing in step 1, and the
last step leaves the person with it. What is easy to act out, like answering a
question or pressing a button, is a step on the way unless he said it is why.

Who: <one person and their role>
Goal: <what they want done> | <his words on why he wants this screen> | <where they are recorded>
Problem: <what really happened, with its date and where it is recorded>
Ends when: <what can be seen on the screen when it is done>
Step 1: <what they see> -> <the one thing they press or type> -> <what changes>
Step 2: ...                                              (three to five steps)
Already there: <one thing the screen does today> -> <step n | the place that opens it>
Already there: ...              (one line for each; `none` for a new screen)
Asked before: <what he already said about screens like this> | <where it is recorded> -> <step n | the place that shows it | does not apply: why>
Asked before: ...               (`none | <what you searched>` when there is nothing)

Where he said it before: the card or plan this screen belongs to, and the cards
and plans of screens beside it (docs/*/.spacedock-state, search the screen's name
and its parts); docs/ia/README.md and docs/reference/components/; comments.json
under design/; the project's practice lines; docs/adr/. A rule he gave for one
screen counts for the next one like it. Quote the file you read it in.

Then run: de design story story.md        It says what is missing, or `ok`.

If this session offers you Claude Design (`/design`), draw from this same
story.md there; if it does not, draw the page yourself.

When it says ok, run `de design draw`.
"""

DRAW = """2 of 3, the drawing. Draw story.md as index.html beside it, in one go: one
self-contained file (inline CSS and JS, no network), real size, clickable.
`index.html#2` opens it at step 2, and so for every step.

- The page opens with a short card (who, goal, problem, ends when, the steps),
  then one screen for each step, in order, with Back and Next, and one line
  above each screen that says what happens and why.
- The largest thing in step 1 is the reason in Goal. One group leads, one comes
  second, everything else is quiet.
- The next thing to press has an outline in a colour the design does not use.
  Pressing it goes to the next step.
- The same record is carried through every step, and what the last step changed
  shows in the next one. The last step shows where it can be found again.
- The same thing (a row, a question, a status, a button) is one repeated
  pattern wherever it appears; only its content differs.
- Wherever something opens or can be changed, close, cancel, back and refresh
  are there, and each leaves the person where they were.
- Every `Already there` and `Asked before` line is really on the page where the
  line says, and can be opened.
- One value for each kind of gap; the gap between sections at least twice the
  gap between rows; a label is closest to what it belongs to.
- Leave out what no step needs, or fold it.

Then run `de design look index.html`. Open no picture before it says ok.
"""

LOOK = """3 of 3, the look. Open the pictures all in one go, as the person in the story
who knows nothing. Ask of each: do I see at once why I am here; do I know what
to press; is anything here that I did not need; is what `Already there` and
`Asked before` promise really on the page.
Repair what fails, all in one edit, run this again, open only the pictures you
changed, and stop. End with one sentence: what to look at first.
"""

WIDTH, HEIGHT, PHONE = 1440, 1000, (390, 844)
TIMEOUT = 60
NAMES = ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome")
PLACES = (
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    str(Path.home() / "Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/snap/bin/chromium",
    "/opt/google/chrome/chrome",
)
SCRIPT_ERROR = re.compile(r'CONSOLE[^\]]*\]\s*"(Uncaught.*?)", source:', re.DOTALL)

SINGLE = ("Who", "Goal", "Problem", "Ends when")
LINE = re.compile(r"(Who|Goal|Problem|Ends when|Already there|Asked before|Step (\d+)):(.*)")
PLACEHOLDERS = tuple(re.findall(r"<[^<>]*>", GUIDE))


def unanswered(value):
    return not value or bool(re.fullmatch(r"<[^<>]*>", value)) or any(x in value for x in PLACEHOLDERS)


def value_gaps(key, value):
    if unanswered(value):
        return [f"{key}: write an answer"]
    if key == "Goal":
        parts = [part.strip() for part in value.split("|")]
        if len(parts) != 3 or not all(parts):
            return [f"{key}: write <what they want done> | <his words on why he wants this screen> | <where they are recorded>; `unknown | <what you searched>` as the last two when he never said"]
    if key == "Problem" and not value.startswith("unknown") and not re.search(r"(?<!\d)\d{4}-\d\d-\d\d(?!\d)", value):
        return [f"{key}: give the date it happened (yyyy-mm-dd), or `unknown`"]
    if key.startswith("Step "):
        parts = [part.strip() for part in value.split("->")]
        if len(parts) != 3 or not all(parts):
            return [f"{key}: write <what they see> -> <the one thing they press or type> -> <what changes>"]
    if key == "Already there" and value != "none":
        thing, _, place = value.rpartition("->")
        if not thing.strip() or not place.strip():
            return [f"{key}: write <one thing the screen does today> -> <step n | the place that opens it>, or `none`"]
    if key == "Asked before":
        if value == "none" or re.match(r"none\s*\|", value):
            return [] if value.partition("|")[2].strip() else [f"{key}: write none | <what you searched>"]
        said, arrow, place = value.rpartition("->")
        if not arrow:
            said, place = value, ""
        out = []
        wish, _, source = said.partition("|")
        if not wish.strip() or not source.strip():
            out.append(f"{key}: no source; write <what he already said about screens like this> | <where it is recorded>")
        if not place.strip():
            out.append(f"{key}: no place; end with -> <step n | the place that shows it | does not apply: why>")
        return out
    return []


def gaps(text):
    out, seen, steps = [], set(), []
    for number, line in enumerate(text.splitlines(), 1):
        if not line.strip():
            continue
        field = LINE.fullmatch(line)
        if not field:
            out.append(f"line {number}: not a line of a story")
            continue
        key, step, value = field.groups()
        if key in SINGLE and key in seen:
            out.append(f"line {number}: {key}: written twice")
            continue
        seen.add(key)
        if step:
            steps.append((number, int(step)))
        out += [f"line {number}: {gap}" for gap in value_gaps(key, value.strip())]
    out += [f"{key}: missing" for key in (*SINGLE, "Already there", "Asked before") if key not in seen]
    if not 3 <= len(steps) <= 5:
        out.append(f"Step: write three to five; found {len(steps)}")
    else:
        for expected, (number, step) in enumerate(steps, 1):
            if step != expected:
                out.append(f"line {number}: Step {step}: expected Step {expected}")
                break
    return out


def story(plugin_root, args):
    if len(args) > 1 or (args and args[0].startswith("-")):
        print("de: usage: de design story [<file>]", file=sys.stderr)
        return 2
    if not args:
        print(GUIDE, end="")
        return 0
    try:
        text = Path(args[0]).read_text(encoding="utf-8-sig")
    except (OSError, UnicodeDecodeError) as error:
        print(f"de: cannot read {args[0]}: {error}", file=sys.stderr)
        return 2
    found = gaps(text)
    print("\n".join(found) or "ok")
    return int(bool(found))


def draw(plugin_root, args):
    if args:
        print("de: usage: de design draw", file=sys.stderr)
        return 2
    print(DRAW, end="")
    return 0


def find_chrome():
    for name in NAMES:
        if found := shutil.which(name):
            return found
    return next((place for place in PLACES if os.access(place, os.X_OK)), None)


def step_count(story_file):
    try:
        text = story_file.read_text(encoding="utf-8-sig")
    except (OSError, UnicodeDecodeError):
        return None
    return sum(bool(field and field.group(2)) for field in map(LINE.fullmatch, text.splitlines()))


def whole(picture):
    try:
        return picture.read_bytes().endswith(b"IEND\xaeB`\x82")
    except OSError:
        return False


def take(chrome, page, shots, folder, stopped):
    """Runs one Chrome for each (picture, step, width, height) at once; returns their stderr, or why a picture is missing."""
    runs, deadline = [], time.monotonic() + TIMEOUT
    try:
        for number, (picture, step, width, height) in enumerate(shots):
            if stopped:
                break
            own = folder / str(number)
            own.mkdir()
            wrapper = own / "wrapper.html"
            wrapper.write_text(
                "<!doctype html><style>html,body{margin:0;overflow:hidden}"
                f"iframe{{border:0;display:block;width:{width}px;height:{height}px}}</style>"
                f'<iframe src="{html.escape(page.as_uri())}#{step}"></iframe>', encoding="utf-8")
            with (own / "errors").open("wb") as errors:
                runs.append(subprocess.Popen(
                    [chrome, "--headless=new", f"--user-data-dir={own / 'profile'}", "--no-first-run",
                     "--hide-scrollbars", "--enable-logging=stderr", "--force-device-scale-factor=1",
                     f"--window-size={width},{height}", f"--screenshot={picture}", wrapper.as_uri()],
                    stdout=subprocess.DEVNULL, stderr=errors, start_new_session=True))
        # Chrome can stay open for seconds after it has written its picture, so do not wait for it to exit.
        while not stopped and not all(run.poll() is not None or whole(picture) for run, (picture, *_) in zip(runs, shots)):
            if time.monotonic() > deadline:
                return f"a picture did not come within {TIMEOUT} seconds"
            time.sleep(0.05)
    except OSError as error:
        return f"cannot run {chrome}: {error}"
    finally:
        for run in runs:
            try:
                os.killpg(run.pid, signal.SIGKILL)
            except OSError:
                pass
            run.wait()
    if not all(picture.is_file() for picture, *_ in shots):
        return f"{chrome} ended without writing a picture"
    return [(folder / str(number) / "errors").read_text(encoding="utf-8", errors="replace")
            for number in range(len(shots))]


def look(plugin_root, args):
    width = args[1] if len(args) == 2 else str(WIDTH)
    if len(args) not in (1, 2) or args[0].startswith("-") or not re.fullmatch(r"[1-9][0-9]{0,4}", width):
        print("de: usage: de design look <page> [<width>]", file=sys.stderr)
        return 2
    page = Path(args[0]).resolve()
    try:
        with page.open("rb") as handle:
            handle.read(1)
    except OSError as error:
        print(f"de: cannot read {args[0]}: {error}", file=sys.stderr)
        return 2
    steps = step_count(page.parent / "story.md")
    if not steps:
        print(f"broken: {page.parent / 'story.md'}: " + ("no story.md" if steps is None else "no steps in it"))
        return 1
    chrome = find_chrome()
    if not chrome:
        print(f"de: no Chrome found. Take the same pictures with the browser tool this host has: "
              f"`#1` to `#{steps}` at {width} by {HEIGHT}, and `#1` at {PHONE[0]} by {PHONE[1]}. "
              "These pictures stand in for `ok`, so you may open them.\n")
        print(LOOK, end="")
        return 2
    out = page.parent / "look"
    shots = [(out / f"step-{n}.png", n, int(width), HEIGHT) for n in range(1, steps + 1)]
    shots.append((out / "phone.png", 1, *PHONE))
    try:
        out.mkdir(exist_ok=True)
        for old in out.glob("*.png"):
            if re.fullmatch(r"step-[0-9]+\.png|phone\.png", old.name):
                old.unlink()
    except OSError as error:
        print(f"de: cannot write {out}: {error}", file=sys.stderr)
        return 2
    # SIGTERM only sets a flag: an exception could land between starting a Chrome and recording it.
    stopped = []
    before = signal.getsignal(signal.SIGTERM)
    if before != signal.SIG_IGN:
        signal.signal(signal.SIGTERM, lambda number, frame: stopped.append(number))
    try:
        folder = Path(tempfile.mkdtemp(prefix="de-look-"))
        try:
            logs = take(chrome, page, shots, folder, stopped)
        finally:
            shutil.rmtree(folder, ignore_errors=True)
    finally:
        if before != signal.SIG_IGN:
            signal.signal(signal.SIGTERM, signal.SIG_DFL if before is None else before)
        if stopped:
            signal.raise_signal(signal.SIGTERM)
    if stopped:  # the handler from before returned
        print("de: stopped by SIGTERM", file=sys.stderr)
        return 2
    if isinstance(logs, str):
        print(f"de: {logs}", file=sys.stderr)
        return 2
    broken = list(dict.fromkeys(
        " ".join(text.split()) for log in logs for text in SCRIPT_ERROR.findall(log)))
    broken = [f"broken: script error: {text}" for text in broken]
    seen = {}
    for picture, step, *_ in shots[:-1]:
        first = seen.setdefault(picture.read_bytes(), (picture, step))
        if first[0] != picture:
            broken.append(f"broken: {picture.name} is identical to {first[0].name}; "
                          f"the page does not open at #{step}")
    if broken:
        print("\n".join(broken))
        return 1
    print("\n".join(["ok", *(str(picture) for picture, *_ in shots)]))
    print(LOOK, end="")
    return 0
