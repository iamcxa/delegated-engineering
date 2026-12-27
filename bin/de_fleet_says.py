"""What a person said about a purpose, which no other record holds: its name in his language and why it exists.

One small file for each purpose, `docs/plan/.spacedock-state/purposes/<slug>.md`. Its header takes `name`, `why`, `said`
(the date), `where`, `serves` (map cards, `<workflow>/<slug>`, files its tickets name, or the whole title of a ticket
that names nothing, with commas between) and `board`
(as `de fleet progress --json` prints it, for a purpose with a Progress board of its own). Lines under `## Names` give a name to anything
else: `<map card, workflow/slug or seat>: <name>`."""
import re
from collections import Counter

from de_fleet_boards import each

FIELDS = ("name", "why", "said", "where", "serves", "board")


def read_says(root, failed):
    says, names = [], {}

    def take(path):
        text = path.read_text(encoding="utf-8")
        found = re.match(r"---\n(.*?)\n---", text, re.S)
        head = dict(re.findall(r"^([\w-]+):[ \t]*(.*?)[ \t]*$", found[1], re.M)) if found else {}
        if any(head.get(field) for field in FIELDS):
            entry = {field: head.get(field) or None for field in FIELDS}
            says.append({**entry, "serves": [thing.strip() for thing in (entry["serves"] or "").split(",") if thing.strip()]})
        for part in re.split(r"^(?=## )", text, flags=re.M):
            if re.match(r"## Names *\n", part):
                names.update(re.findall(r"^([\w./-]+): +(.*\S)", part, re.M))

    each(((path, path) for path in sorted((root / "docs" / "plan" / ".spacedock-state" / "purposes").glob("*.md"))), take, failed)
    names.update({thing: s["name"] for s in says for thing in s["serves"] if s["name"] and not s["board"]})
    return says, names


def words(entry):
    return {"why": entry["why"], "said": entry["said"], "where": entry["where"]} if entry and entry["why"] else None


def tell(data, says, names, place_of):
    """Adds `name` and `why` to every outcome, bet, piece, purpose and ticket; None where nobody wrote them.

    `place_of`: a map card or `<workflow>/<slug>` -> the outcome and bet it serves, for a board that no ticket ties."""
    by_board = {s["board"]: s for s in says if s["board"]}
    by_thing = {thing: s for s in says for thing in s["serves"] if not s["board"]}
    for outcome in data["outcomes"] or []:
        for row in [outcome, *outcome["bets"]]:
            row.update(name=names.get(row["id"]), why=words(by_thing.get(row["id"])))
            for piece in row["pieces"]:
                piece["name"] = names.get(piece["key"])
    for piece in data["loose"] or []:
        piece.update(name=names.get(piece["key"]), why=words(by_thing.get(piece["key"])))
    boards = data["boards"]
    if boards:
        # A purpose with a board of its own also stands on the shared board; there it is the same purpose, not another.
        own = {thing: row["id"] for row in boards["purposes"] if row["id"] in by_board for thing in by_board[row["id"]]["serves"]}
        for row in [*boards["purposes"], *boards["tickets"]]:
            root = row.get("root") or row.get("card") or row.get("source") or row["title"]
            entry = by_board.get(row["id"]) or by_thing.get(root)
            row.update(name=entry["name"] if entry else names.get(root) or names.get(row["bet"]), why=words(entry), same_as=own.get(root) if own.get(root) != row["id"] else None)
            for thing in entry["serves"] if entry else []:
                row.update(place_of(thing) if not row["outcome"] else {})
                if entry["board"] and re.match(r"(dev|review)/", thing) and thing not in row["pieces"]:
                    row["pieces"].append(thing)
        for row in boards["purposes"]:
            # A card's name tells steps apart only where one step stands for it.
            cards = Counter(step["card"] for step in row["steps"])
            for step in row["steps"]:
                step["name"] = names.get(step["card"]) if cards[step["card"]] == 1 else None
        boards["seats"] = {seat: names[seat] for seat in {p["seat"] for p in boards["people"].values()} if seat in names}
    data["names"] = names
