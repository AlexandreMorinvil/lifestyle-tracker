"""Import the sleep data of the legacy "Habits Template.xlsx" workbook into data/data.json.

Uses only the Python standard library (an .xlsx file is a zip of XML parts).
Only the sleep columns are imported; the full column mapping of the removed features
is documented in docs/FUTURE_FEATURES.md.

Usage:
    python tools/import_excel.py ["path/to/Habits Template.xlsx"] [data/data.json] [--force]
                                 [--server http://localhost:4321] [--token API_TOKEN]

Without a path, "Habits Template.xlsx" is looked up in the project folder, then its parent.

Existing entries in the target file are kept; imported days only fill dates
that do not exist yet (unless --force is given, which overwrites their sleep fields).

The server only reads data/data.json on its first start (empty database). To import into a
running server, pass --server (and --token when API_TOKEN is set): the resulting document is
then merged through POST /api/v1/import.
"""

import datetime as dt
import json
import re
import sys
import urllib.request
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

NS = {
    "m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
}
ROOT = Path(__file__).resolve().parent.parent
EXCEL_EPOCH = dt.date(1899, 12, 30)


def read_sheets(path):
    with zipfile.ZipFile(path) as z:
        return _read_sheets(z)


def _read_sheets(z):
    shared = []
    if "xl/sharedStrings.xml" in z.namelist():
        for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si", NS):
            shared.append("".join(t.text or "" for t in si.iter("{%s}t" % NS["m"])))
    rels = {r.get("Id"): r.get("Target") for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))}
    sheets = {}
    for s in ET.fromstring(z.read("xl/workbook.xml")).find("m:sheets", NS):
        target = rels[s.get("{%s}id" % NS["r"])].lstrip("/")
        if "worksheets" not in target:
            continue
        part = target if target.startswith("xl/") else "xl/" + target
        rows = {}
        for c in ET.fromstring(z.read(part)).iter("{%s}c" % NS["m"]):
            v = c.find("m:v", NS)
            if v is None or v.text is None:
                continue
            val = shared[int(v.text)] if c.get("t") == "s" else v.text
            col, row = re.match(r"([A-Z]+)(\d+)", c.get("r")).groups()
            rows.setdefault(int(row), {})[col] = val
        sheets[s.get("name")] = rows
    return sheets


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def frac_to_hhmm(v):
    """Excel day fraction (may exceed 1 for after-midnight bedtimes) -> 'HH:MM'."""
    f = num(v)
    if f is None:
        return None
    minutes = round(f * 1440) % 1440
    return "%02d:%02d" % (minutes // 60, minutes % 60)


def frac_to_hours(v):
    f = num(v)
    return None if f is None else round(f * 24, 2)


def parse_duration_minutes(text):
    """'Yes 1h30', 'Tablet 40min', 'Yes 7h' -> minutes; None when unknown."""
    m = re.search(r"(\d+)\s*h\s*(\d+)?", text, re.I)
    if m:
        return int(m.group(1)) * 60 + int(m.group(2) or 0)
    m = re.search(r"(\d+)\s*m", text, re.I)
    if m:
        return int(m.group(1))
    return None


def convert_screen(text):
    """Return (minutes, note) for the free-text 'Screen in bed' column."""
    if text is None:
        return None, None
    t = text.strip()
    if t.lower() in ("no", "-", ""):
        return 0, None
    minutes = parse_duration_minutes(t)
    if minutes is None:
        return 30, t + " (duration estimated)"
    is_plain_yes = re.fullmatch(r"yes\s*[\dhmin\s]+", t, re.I)
    return minutes, None if is_plain_yes else t


def convert_row(r):
    e = {}

    def put(key, value):
        if value is not None and value != "":
            e[key] = value

    put("wake", frac_to_hhmm(r.get("L")))
    put("outOfBed", frac_to_hhmm(r.get("M")))
    put("napHours", frac_to_hours(r.get("N")))
    put("bedtime", frac_to_hhmm(r.get("O")))

    disrupted = (r.get("P") or "").strip()
    if disrupted:
        e["disrupted"] = disrupted.lower() != "no"
        if e["disrupted"] and disrupted.lower() != "yes":
            e["sleepNote"] = disrupted

    screen_min, screen_note = convert_screen(r.get("Q"))
    put("screenInBedMin", screen_min)
    put("screenNote", screen_note)
    return e


def convert_objectives(obj):
    def hhmm(k):
        return frac_to_hhmm(obj.get(k))

    def mins(k):
        f = num(obj.get(k))
        return None if f is None else round(f * 1440)

    return {
        "sleepHours": {"ideal": num(obj.get("Ideal Sleeping Time")), "goal": num(obj.get("Goal Sleeping Time")), "critical": num(obj.get("Critical sleep per night"))},
        "sleepNeed": num(obj.get("Due Sleep per Night")),
        "bedtime": {"ideal": hhmm("Ideal Sleep Time"), "goal": hhmm("Goal Sleep Time"), "critical": hhmm("Critical Sleep Time")},
        "wake": {"ideal": hhmm("Ideal wake up time"), "goal": hhmm("Wake up time"), "critical": hhmm("Critical wake up time")},
        "outOfBed": {"ideal": mins("Ideal time to get out of bed"), "goal": mins("Goal time to get out of bed"), "critical": mins("Critical get out of bed time")},
    }


def push_to_server(doc, server_url, api_token=None, urlopen=urllib.request.urlopen):
    """Merge `doc` into a running server through POST /api/v1/import and return the parsed response."""
    payload = json.dumps({"mode": "merge", "importSettings": True, "document": doc}).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    if api_token:
        headers["Authorization"] = "Bearer " + api_token
    req = urllib.request.Request(server_url + "/api/v1/import", data=payload, headers=headers, method="POST")
    with urlopen(req) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main(argv, push=push_to_server):
    """Run the import. `push` sends the result to a server when --server is given; tests replace it."""
    force = "--force" in argv
    server_url = None
    api_token = None
    args = []
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == "--force":
            i += 1
            continue
        if a == "--server" and i + 1 < len(argv):
            server_url = argv[i + 1].rstrip("/")
            i += 2
            continue
        if a == "--token" and i + 1 < len(argv):
            api_token = argv[i + 1]
            i += 2
            continue
        args.append(a)
        i += 1

    if args:
        xlsx = Path(args[0])
    else:
        candidates = [ROOT / "Habits Template.xlsx", ROOT.parent / "Habits Template.xlsx"]
        xlsx = next((p for p in candidates if p.exists()), candidates[0])
    out = Path(args[1]) if len(args) > 1 else ROOT / "data" / "data.json"

    sheets = read_sheets(xlsx)
    doc = json.loads(out.read_text(encoding="utf-8")) if out.exists() else {}
    doc.setdefault("version", 1)
    doc.setdefault("entries", {})
    settings = doc.setdefault("settings", {})

    obj = {r.get("A"): r.get("B") for r in sheets.get("Objectives", {}).values() if r.get("A")}
    if obj and "objectives" not in settings:
        settings["objectives"] = convert_objectives(obj)

    imported = skipped = 0
    for row_idx, r in sorted(sheets.get("Measures", {}).items()):
        serial = num(r.get("C"))
        if row_idx < 3 or serial is None:
            continue
        entry = convert_row(r)
        if not entry:
            continue
        key = (EXCEL_EPOCH + dt.timedelta(days=int(serial))).isoformat()
        if key in doc["entries"] and not force:
            skipped += 1
            continue
        # Merge so fields of removed features already stored for that day are kept.
        doc["entries"][key] = {**doc["entries"].get(key, {}), **entry}
        imported += 1

    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(doc, indent=2, ensure_ascii=False), encoding="utf-8")
    print("Imported %d day(s), skipped %d existing day(s) -> %s" % (imported, skipped, out))

    if server_url:
        res = push(doc, server_url, api_token)
        print("Synced to server %s (rev %s, %d entries)" % (server_url, res.get("serverRev"), res.get("importedEntries", 0)))


if __name__ == "__main__":
    main(sys.argv[1:])
