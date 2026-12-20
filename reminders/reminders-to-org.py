#!/usr/bin/env python3
"""Mirror macOS Reminders into an org file that org.nvim and beorg can read.

The reminders themselves come from the iCloud lists through osascript with
JavaScript for Automation, so the app that runs this script needs the Automation
permission for Reminders once (Ghostty already has it on this machine).

The org file is a one-way mirror: every run rewrites it, so a reminder should be
changed in Reminders.app rather than in the file, because beorg syncs the
rewritten file back down to the phone.

Usage: reminders-to-org [--all] [--list NAME] [--out PATH] [--stdout]
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
from datetime import datetime

DEFAULT_OUT = "~/org/reminders.org"

# One Apple event per reminder, because asking a specifier for a property in
# bulk ("every reminder's name") returns an object without those functions here.
# The list names are collected separately, so a list with no reminders at all
# still reaches the org file.
PROPERTIES_JXA = r"""
const app = Application('Reminders');
const lists = app.lists();
const names = [];
const out = [];
for (let i = 0; i < lists.length; i++) {
  const listName = lists[i].name();
  names.push(listName);
  const rs = lists[i].reminders();
  for (let j = 0; j < rs.length; j++) {
    const p = rs[j].properties();
    let due = null, completedAt = null;
    try { if (p.dueDate) due = p.dueDate.toISOString(); } catch (e) {}
    try { if (p.completionDate) completedAt = p.completionDate.toISOString(); } catch (e) {}
    out.push({
      list: listName,
      name: String(p.name || ''),
      completed: !!p.completed,
      due: due,
      completedAt: completedAt,
      priority: Number(p.priority || 0),
      body: String(p.body || ''),
    });
  }
}
JSON.stringify({ lists: names, reminders: out });
"""

# Same data the long way: one Apple event per property. Slower, but it is what
# worked on this machine before properties() was available.
PER_PROPERTY_JXA = r"""
const app = Application('Reminders');
const lists = app.lists();
const names = [];
const out = [];
for (let i = 0; i < lists.length; i++) {
  const listName = lists[i].name();
  names.push(listName);
  const rs = lists[i].reminders();
  for (let j = 0; j < rs.length; j++) {
    const r = rs[j];
    let due = null, completedAt = null, body = '', priority = 0;
    try { const d = r.dueDate(); if (d) due = d.toISOString(); } catch (e) {}
    try { const c = r.completionDate(); if (c) completedAt = c.toISOString(); } catch (e) {}
    try { body = r.body() || ''; } catch (e) {}
    try { priority = r.priority() || 0; } catch (e) {}
    out.push({
      list: listName,
      name: String(r.name() || ''),
      completed: !!r.completed(),
      due: due,
      completedAt: completedAt,
      priority: Number(priority),
      body: String(body),
    });
  }
}
JSON.stringify({ lists: names, reminders: out });
"""

TAG_SAFE = re.compile(r"[^A-Za-z0-9_@#%]")

PERMISSION_HINT = (
    "could not read Reminders through osascript.\n"
    "Grant the app that runs this script (Ghostty, or the harness app) access in\n"
    "System Settings -> Privacy & Security -> Automation -> Reminders."
)


def run_jxa(source: str) -> dict:
    proc = subprocess.run(
        ["osascript", "-l", "JavaScript", "-e", source],
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        raise RuntimeError(proc.stderr.strip() or f"osascript exited {proc.returncode}")
    text = proc.stdout.strip()
    if not text:
        raise RuntimeError("osascript returned nothing")
    payload = json.loads(text)
    if not isinstance(payload, dict) or not isinstance(payload.get("reminders"), list):
        raise RuntimeError("unexpected payload from osascript")
    return payload


def fetch(verbose: bool = False) -> tuple[list[dict], list[str]]:
    try:
        payload = run_jxa(PROPERTIES_JXA)
    except Exception as exc:  # noqa: BLE001 - any failure means "use the slow path"
        if verbose:
            print(f"properties() read failed ({exc}); asking property by property", file=sys.stderr)
        payload = run_jxa(PER_PROPERTY_JXA)
    return payload["reminders"], [str(name) for name in payload.get("lists", [])]


def heading_text(value: str) -> str:
    return re.sub(r"\s+", " ", value or "").strip().lstrip("*").strip()


def org_tag(list_name: str) -> str:
    tag = TAG_SAFE.sub("_", (list_name or "").strip().lower()).strip("_")
    return f":{tag}:" if tag else ""


def org_priority(priority: int) -> str:
    if not priority:
        return ""
    if priority <= 3:
        return "[#A] "
    if priority <= 6:
        return "[#B] "
    return "[#C] "


def org_stamp(iso: str) -> str:
    dt = datetime.fromisoformat(iso.replace("Z", "+00:00")).astimezone()
    if dt.hour == 0 and dt.minute == 0:
        return f"<{dt:%Y-%m-%d} {dt:%a}>"
    return f"<{dt:%Y-%m-%d} {dt:%a} {dt:%H:%M}>"


def render(rows: list[dict], list_names: list[str], include_completed: bool, generated_at: datetime) -> str:
    by_list: dict[str, list[dict]] = {}
    names: dict[str, None] = {name: None for name in list_names}
    for row in rows:
        # Every list gets a heading even when it has nothing to write, so the
        # file mirrors the Reminders sidebar rather than only the busy lists.
        names.setdefault(row.get("list") or "Reminders", None)
        if row["completed"] and not include_completed:
            continue
        by_list.setdefault(row.get("list") or "Reminders", []).append(row)

    lines = [
        "#+TITLE: Reminders",
        "#+FILETAGS: :reminders:",
        "#+STARTUP: overview",
        f"# Mirror of Apple Reminders, written by reminders-to-org.py at {generated_at:%Y-%m-%d %H:%M}.",
        "# Editing a headline here does not change Reminders; the next run overwrites the file.",
        "",
    ]
    for list_name in sorted(names, key=str.lower):
        items = sorted(
            by_list.get(list_name, []),
            key=lambda row: (row["completed"], -row["priority"], heading_text(row["name"]).lower()),
        )
        lines.append(f"* {heading_text(list_name)}")
        tag = org_tag(list_name)
        if not items:
            lines.append("   # No open reminders in this list.")
        for row in items:
            state = "DONE" if row["completed"] else "TODO"
            lines.append(f"** {state} {org_priority(row['priority'])}{heading_text(row['name'])} {tag}".rstrip())
            if row.get("due"):
                lines.append(f"   SCHEDULED: {org_stamp(row['due'])}")
            if row["completed"] and row.get("completedAt"):
                lines.append(f"   CLOSED: [{org_stamp(row['completedAt'])[1:-1]}]")
            body = (row.get("body") or "").strip()
            if body:
                lines.extend(f"   {line.strip()}" for line in body.splitlines() if line.strip())
        lines.append("")
    return "\n".join(lines).rstrip() + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description="Mirror macOS Reminders into an org file")
    parser.add_argument("--out", default=DEFAULT_OUT, help=f"org file to write (default {DEFAULT_OUT})")
    parser.add_argument("--all", action="store_true", help="include completed reminders")
    parser.add_argument("--list", dest="only", action="append", metavar="NAME", help="only this list (repeatable)")
    parser.add_argument("--stdout", action="store_true", help="print the org text instead of writing it")
    args = parser.parse_args()

    try:
        rows, lists = fetch(verbose=True)
    except Exception as exc:  # noqa: BLE001 - report the permission hint for any failure
        print(f"{PERMISSION_HINT}\n(osascript said: {exc})", file=sys.stderr)
        return 1

    if args.only:
        wanted = {name.lower() for name in args.only}
        rows = [row for row in rows if (row.get("list") or "").lower() in wanted]
        lists = [name for name in lists if name.lower() in wanted]

    text = render(rows, lists, args.all, datetime.now())
    if args.stdout:
        print(text, end="")
        return 0

    path = os.path.abspath(os.path.expanduser(args.out))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    handle, tmp = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".reminders-", suffix=".org")
    with os.fdopen(handle, "w") as fh:
        fh.write(text)
    os.replace(tmp, path)  # atomic, so iCloud and beorg never see a half-written file

    opened = sum(1 for row in rows if not row["completed"])
    closed = sum(1 for row in rows if row["completed"])
    note = "" if args.all else " (completed items omitted; --all writes them too)"
    print(f"{path}: {opened} open, {closed} completed, {len(lists)} lists{note}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
