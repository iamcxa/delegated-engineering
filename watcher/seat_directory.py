"""Resolve and update the watcher’s private Spacedock seat and intake records."""

from contextlib import contextmanager
from datetime import datetime, timedelta
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile
from urllib.parse import urlsplit


ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}\Z")


HOUR_24 = re.compile(r"[T ]24:")


def timestamp(value):
    if not isinstance(value, str):
        return None
    if HOUR_24.search(value):
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else None


def json_object(path):
    with path.open(encoding="utf-8") as stream:
        record = json.load(stream)
    if not isinstance(record, dict):
        raise ValueError(f"{path.name} must contain an object")
    return record


def durable_write(path, record):
    fd, name = tempfile.mkstemp(dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            json.dump(record, stream, indent=2, sort_keys=True)
            stream.write("\n")
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(name, path)
        dir_fd = os.open(path.parent, os.O_RDONLY)
        try:
            os.fsync(dir_fd)
        finally:
            os.close(dir_fd)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def identity(entry):
    if not isinstance(entry, dict):
        raise ValueError("missing Paseo identity")
    agent, server = entry.get("agent_id"), entry.get("server_id")
    if not all(isinstance(value, str) and ID.fullmatch(value) for value in (agent, server)):
        raise ValueError("invalid Paseo identity")
    return server, agent


def holder(entry):
    identity(entry)
    if "parent" not in entry or not isinstance(entry.get("workspace"), str) or not entry["workspace"]:
        raise ValueError("missing workspace or parent")
    if entry["parent"] is not None:
        identity(entry["parent"])
    host = entry.get("host", "local")
    if not isinstance(host, str) or not host or host.startswith("-"):
        raise ValueError("invalid Paseo destination")
    return entry


RETIRED_ROLE_PREFIXES = ("domain-deputy:",)
FIRST_OFFICER_PREFIX = "first-officer:"


def retired(name):
    """A role the package removed (docs/adr/0139). Its row stays readable; nothing new may act through it."""
    return isinstance(name, str) and name.startswith(RETIRED_ROLE_PREFIXES)


def role_record(record, name):
    role = record["roles"][name]
    if (not isinstance(role, dict) or type(role.get("generation")) is not int
            or role["generation"] < 1):
        raise ValueError("invalid seat generation")
    holder(role.get("holder"))
    if role.get("successor") is not None:
        holder(role["successor"])
    for field in ("grant", "checkpoint", "conversation_url"):
        if not isinstance(role.get(field), str) or not role[field].strip():
            raise ValueError(f"missing seat {field}")
    link = urlsplit(role["conversation_url"])
    if link.scheme not in ("https", "paseo") or not link.netloc:
        raise ValueError("invalid conversation link")
    return role


class Directory:
    def __init__(self, folder):
        self.folder = Path(folder)
        self.intake_path = self.folder / "intake.json"

    @contextmanager
    def locked(self, *, write=False):
        fd = os.open(self.folder / ".watcher.lock", os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
        with os.fdopen(fd, "a+") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX if write else fcntl.LOCK_SH)
            yield

    def resolve(self, name):
        return role_record(self.intake(), name)

    def active(self, name):
        """The role's record, refused when the role is retired."""
        if retired(name):
            raise ValueError("retired role")
        return self.resolve(name)

    @staticmethod
    def retired_parent(records, role):
        """True when the role still answers to a retired role: by `parent_role`, or by a literal `parent` that
        holds a retired row and no live one. An identity that also holds a live role is a live parent."""
        if retired(role.get("parent_role")):
            return True
        parent = role["holder"].get("parent")
        if role.get("parent_role") or not parent:
            return False
        held = {name for name, row in records["roles"].items()
                if isinstance(row, dict) and isinstance(row.get("holder"), dict)
                and (row["holder"].get("server_id"), row["holder"].get("agent_id")) == identity(parent)}
        return bool(held) and all(retired(name) for name in held)

    def owes_chief(self, records, name, role, first_officer=False):
        """True when the role must be put under the Chief: it answers to a retired role, or it is a first
        officer (named `first-officer:NAME`, or said to be one) whose recorded parent is not the Chief's holder.
        A first officer's parent is the Chief of Staff whoever else that parent's identity also is."""
        if self.retired_parent(records, role):
            return True
        if not (first_officer or (isinstance(name, str) and name.startswith(FIRST_OFFICER_PREFIX))):
            return False
        parent = (role_record(records, role["parent_role"])["holder"] if role.get("parent_role")
                  else role["holder"].get("parent"))
        return not parent or identity(parent) != identity(role_record(records, "chief")["holder"])

    def parent_of(self, role, name=None):
        """Who a role's alerts go to: its parent role's holder or its literal parent, and the Chief's holder
        while the role owes the Chief."""
        records = self.intake()
        if self.owes_chief(records, name, role):
            return role_record(records, "chief")["holder"]
        if role.get("parent_role"):
            return role_record(records, role["parent_role"])["holder"]
        return role["holder"].get("parent")

    def adopt(self, name, actor, first_officer=False):
        """Put a role that owes the Chief under the Chief, once; the holder and generation stay, so a watch
        already bound to the role stays valid. Any other role is returned unchanged."""
        with self.locked(write=True):
            records = self.intake()
            self.verify_writer(records, actor)
            if retired(name):
                raise ValueError("retired role")
            role = role_record(records, name)
            if not self.owes_chief(records, name, role, first_officer):
                return role
            chief = role_record(records, "chief")["holder"]
            before = {"parent": role["holder"].get("parent"), "parent_role": role.get("parent_role")}
            holder_now = {**role["holder"], "parent": {"server_id": chief["server_id"], "agent_id": chief["agent_id"]}}
            records["roles"][name] = {**role, "holder": holder_now, "parent_role": "chief", "adopted_from": before}
            role_record(records, name)
            durable_write(self.intake_path, records)
            return records["roles"][name]

    def intake(self):
        record = json_object(self.intake_path)
        if (record.get("schema_version") != 1 or not isinstance(record.get("questions"), dict)
                or not isinstance(record.get("roles"), dict)):
            raise ValueError("unknown question intake format")
        return record

    def duty_role(self, intake):
        role = role_record(intake, "on-duty")
        if identity(role["holder"]) != identity(intake["duty_holder"]) or role["grant"] != intake["grant"]:
            raise ValueError("duty holder or grant changed in the intake")
        return role

    def promote(self, name, actor, generation, former, successor, acknowledged):
        """Promote the prepared successor after a verified sibling readback."""
        with self.locked(write=True):
            records = self.intake()
            self.verify_writer(records, actor)
            if retired(name):
                raise ValueError("retired role")
            role = role_record(records, name)
            if self.owes_chief(records, name, role):
                raise ValueError("retired role is still this role's parent, or a first officer is not under the Chief; "
                                 "run intake adopt first")
            if role["generation"] != generation or identity(role["holder"]) != identity(former):
                raise ValueError("the seat changed")
            current, pending = role["holder"], role.get("successor")
            if pending != successor or acknowledged != role["checkpoint"]:
                raise ValueError("successor and checkpoint acknowledgement must match the prepared transition")
            holder(successor)
            if identity(current) == identity(successor):
                raise ValueError("the former holder and successor must be different")
            same_parent = current["parent"] == successor["parent"]
            same_place = current["server_id"] == successor["server_id"] and current["workspace"] == successor["workspace"]
            if not same_parent:
                parent_role = role_record(records, role["parent_role"])
                if (not current["parent"] or not successor["parent"]
                        or identity(parent_role["holder"]) != identity(successor["parent"])
                        or identity(parent_role["previous_holder"]) != identity(current["parent"])):
                    raise ValueError("the replacement must be under the active parent's verified successor")
            elif not same_place:
                raise ValueError("a same-parent successor must keep the recorded sibling placement")
            records["roles"][name] = {
                **role, "holder": successor, "generation": generation + 1, "successor": None,
                "conversation_url": successor.get("conversation_url"), "previous_holder": current,
            }
            role_record(records, name)
            if name == "on-duty":
                records["duty_holder"] = successor
            durable_write(self.intake_path, records)
            return records["roles"][name]

    def recording_role(self, intake):
        return self.duty_role(intake) if "on-duty" in intake["roles"] else role_record(intake, "chief")

    def verify_writer(self, intake, actor):
        role = self.recording_role(intake)
        if identity(actor) != identity(role["holder"]):
            raise ValueError("only the current duty writer may record a transition")
        return role

    def decide(self, question_id, actor, decision, written_grant, check, at):
        """Record one resolution with an explicit answer check from the current writer."""
        with self.locked(write=True):
            intake = self.intake()
            role = self.verify_writer(intake, actor)
            question = intake["questions"][question_id]
            present = timestamp(question.get("presented_to_kent_at"))
            checked_at = timestamp(check.get("at"))
            if not present or not checked_at or not present <= checked_at <= at or check.get("id") != question_id:
                raise ValueError("an observable answer check for the presented question is required")
            recorded = question.get("answer_check") or {}
            if not isinstance(recorded, dict):
                raise ValueError("stored answer check must be an object")
            recorded_at = timestamp(recorded.get("at"))
            if (recorded.get("id") == question_id and recorded_at and present <= recorded_at <= at
                    and (recorded.get("state") == "answered" or recorded_at >= checked_at)):
                check = recorded
            source = check.get("source") if check.get("state") == "answered" else None
            answered_at = timestamp(check.get("answered_at"))
            if source and (not isinstance(source, str) or not answered_at
                           or not present <= answered_at <= timestamp(check["at"])):
                raise ValueError("the first-hand answer needs its source and time")
            prior = question.get("resolution")
            if prior:
                if source and source != prior.get("source"):
                    later = question.setdefault("subsequent_rulings", [])
                    if answered_at and answered_at > timestamp(prior["at"]) and not any(row["source"] == source for row in later):
                        later.append({"id": question_id, "source": source, "at": check["answered_at"], "recorded_by": actor})
                        durable_write(self.intake_path, intake)
                return prior
            if source:
                result = {"kind": "captain-answer", "source": source, "recorded_by": actor,
                          "answered_at": check["answered_at"]}
            elif ("on-duty" in intake["roles"] and check.get("state") == "absent"
                  and question.get("authority") == "routine"
                  and written_grant and question.get("grant") == written_grant
                  and timestamp(check["at"]) >= present + timedelta(minutes=3)
                  and isinstance(decision, str) and decision.strip()):
                result = {"kind": "delegated", "decision": decision, "signer": actor,
                          "grant": written_grant, "duty_grant": role["grant"]}
            else:
                raise ValueError("the question needs an answer, a matching written grant or the Captain’s decision")
            result.update({"id": question_id, "at": at.isoformat(), "answer_checked_at": check["at"]})
            question["resolution"] = result
            durable_write(self.intake_path, intake)
            return result

    def notify(self, journal, now, send):
        """Send once per original question ID, after reading the latest intake under its lock."""
        with self.locked(write=True):
            intake = self.intake()
            role = self.recording_role(intake)
            for key, question in intake["questions"].items():
                if not isinstance(key, str) or not ID.fullmatch(key) or not isinstance(question, dict):
                    continue
                present = timestamp(question.get("presented_to_kent_at"))
                answer = question.get("answer_check") or {}
                checked = timestamp(answer.get("at")) if isinstance(answer, dict) else None
                if (not present or now < present + timedelta(minutes=3)
                        or question.get("resolution")
                        or question.get("authority") not in ("routine", "captain")
                        or not checked or not present + timedelta(minutes=3) <= checked <= now
                        or answer.get("state") != "absent" or answer.get("id") != key):
                    continue
                path = journal / (hashlib.sha256(key.encode()).hexdigest() + ".json")
                if path.exists():
                    continue
                record = {"id": key, "holder": role["holder"], "generation": role["generation"],
                          "at": now.isoformat(), "delivery": "intent"}
                durable_write(path, record)
                record["delivery"] = "queued" if send(role["holder"], key) else "unconfirmed"
                durable_write(path, record)
