import re
import sys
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

When it says ok, draw:
- The page opens with a short card (who, goal, problem, ends when, the steps),
  then one screen for each step at real size, in order, with Back and Next, and
  one line above each screen that says what happens and why.
- The next thing to press has an outline in a colour the design does not use.
  Pressing it goes to the next step.
- The same record is carried through every step, and what the last step changed
  shows in the next one. The last step shows where it can be found again.
- Every `Already there` and `Asked before` line is really on the page where the
  line says, and can be opened. In every step the person can cancel or go back.
"""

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
