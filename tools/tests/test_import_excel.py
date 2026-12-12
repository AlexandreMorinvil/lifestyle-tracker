"""Tests for tools/import_excel.py. Standard library only: python -m unittest discover -s tools/tests

The workbooks are small synthetic .xlsx files built in a temporary folder; no real data is used.
"""

import contextlib
import io
import json
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import import_excel as ie  # noqa: E402  (imported after the path change above)

MAIN_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"


def _sheet_xml(rows, shared):
    """rows: {row_number: {column: value}}. Strings go to the shared strings table, numbers inline."""
    cells = []
    for r, cols in sorted(rows.items()):
        parts = []
        for col, value in sorted(cols.items()):
            ref = "%s%d" % (col, r)
            if isinstance(value, str):
                if value not in shared:
                    shared.append(value)
                parts.append('<c r="%s" t="s"><v>%d</v></c>' % (ref, shared.index(value)))
            else:
                parts.append('<c r="%s"><v>%r</v></c>' % (ref, value))
        cells.append('<row r="%d">%s</row>' % (r, "".join(parts)))
    return '<worksheet xmlns="%s"><sheetData>%s</sheetData></worksheet>' % (MAIN_NS, "".join(cells))


def build_workbook(path, sheets):
    """Write a minimal .xlsx with the given sheets: {name: {row: {col: value}}}."""
    shared = []
    sheet_parts = {name: _sheet_xml(rows, shared) for name, rows in sheets.items()}
    workbook = '<workbook xmlns="%s" xmlns:r="%s"><sheets>%s</sheets></workbook>' % (
        MAIN_NS,
        REL_NS,
        "".join(
            '<sheet name="%s" sheetId="%d" r:id="rId%d"/>' % (escape(name), i + 1, i + 1)
            for i, name in enumerate(sheet_parts)
        ),
    )
    rels = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">%s%s</Relationships>' % (
        "".join(
            '<Relationship Id="rId%d" Target="worksheets/sheet%d.xml"/>' % (i + 1, i + 1)
            for i in range(len(sheet_parts))
        ),
        '<Relationship Id="rIdS" Target="sharedStrings.xml"/>',
    )
    strings = '<sst xmlns="%s">%s</sst>' % (MAIN_NS, "".join("<si><t>%s</t></si>" % escape(s) for s in shared))
    with zipfile.ZipFile(path, "w") as z:
        z.writestr("xl/workbook.xml", workbook)
        z.writestr("xl/_rels/workbook.xml.rels", rels)
        z.writestr("xl/sharedStrings.xml", strings)
        for i, xml in enumerate(sheet_parts.values()):
            z.writestr("xl/worksheets/sheet%d.xml" % (i + 1), xml)


# Excel serial dates and day fractions used below.
SERIAL_2026_06_01 = 46174  # 1899-12-30 + 46174 days
H = 1 / 24


def measures(*rows):
    """Measures sheet: two header rows, then one row per day starting at row 3."""
    sheet = {1: {"A": "Measures"}, 2: {"C": "Date", "L": "Wake"}}
    for i, row in enumerate(rows):
        sheet[3 + i] = row
    return sheet


class ConversionTests(unittest.TestCase):
    def test_frac_to_hhmm(self):
        self.assertEqual(ie.frac_to_hhmm(0.25), "06:00")
        self.assertEqual(ie.frac_to_hhmm(23.5 * H), "23:30")
        self.assertEqual(ie.frac_to_hhmm(1 + 0.5 * H), "00:30")  # after-midnight bedtimes exceed 1
        self.assertEqual(ie.frac_to_hhmm("0.5"), "12:00")
        self.assertIsNone(ie.frac_to_hhmm(None))
        self.assertIsNone(ie.frac_to_hhmm("n/a"))

    def test_frac_to_hours(self):
        self.assertEqual(ie.frac_to_hours(1.5 * H), 1.5)
        self.assertIsNone(ie.frac_to_hours(""))

    def test_parse_duration_minutes(self):
        self.assertEqual(ie.parse_duration_minutes("Yes 1h30"), 90)
        self.assertEqual(ie.parse_duration_minutes("Yes 7h"), 420)
        self.assertEqual(ie.parse_duration_minutes("Tablet 40min"), 40)
        self.assertEqual(ie.parse_duration_minutes("2 H 5"), 125)
        self.assertIsNone(ie.parse_duration_minutes("Yes"))

    def test_convert_screen(self):
        self.assertEqual(ie.convert_screen(None), (None, None))
        self.assertEqual(ie.convert_screen("No"), (0, None))
        self.assertEqual(ie.convert_screen(" - "), (0, None))
        self.assertEqual(ie.convert_screen("Yes 20min"), (20, None))
        self.assertEqual(ie.convert_screen("Yes 1h"), (60, None))
        self.assertEqual(ie.convert_screen("Tablet 40min"), (40, "Tablet 40min"))
        self.assertEqual(ie.convert_screen("Yes"), (30, "Yes (duration estimated)"))

    def test_convert_row(self):
        row = {"L": 6.5 * H, "M": 6.75 * H, "N": 0.5 * H, "O": 23 * H, "P": "Woke up at 3", "Q": "No"}
        self.assertEqual(
            ie.convert_row(row),
            {
                "wake": "06:30",
                "outOfBed": "06:45",
                "napHours": 0.5,
                "bedtime": "23:00",
                "disrupted": True,
                "sleepNote": "Woke up at 3",
                "screenInBedMin": 0,
            },
        )
        self.assertEqual(ie.convert_row({"P": "no"}), {"disrupted": False})
        self.assertEqual(ie.convert_row({"P": "Yes"}), {"disrupted": True})
        self.assertEqual(ie.convert_row({}), {})

    def test_convert_objectives(self):
        obj = ie.convert_objectives(
            {
                "Ideal Sleeping Time": 8,
                "Goal Sleeping Time": 7,
                "Critical sleep per night": 5,
                "Ideal Sleep Time": 22.5 * H,
                "Goal Sleep Time": 23 * H,
                "Critical Sleep Time": 1,
                "Ideal time to get out of bed": 5 / 1440,
            }
        )
        self.assertEqual(obj["sleepHours"], {"ideal": 8.0, "goal": 7.0, "critical": 5.0})
        self.assertEqual(obj["bedtime"], {"ideal": "22:30", "goal": "23:00", "critical": "00:00"})
        self.assertEqual(obj["outOfBed"]["ideal"], 5)
        self.assertIsNone(obj["wake"]["ideal"])


class RunTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.xlsx = self.dir / "Habits.xlsx"
        self.out = self.dir / "data" / "data.json"
        build_workbook(
            self.xlsx,
            {
                "Objectives": {1: {"A": "Ideal Sleeping Time", "B": 8}, 2: {"A": "Goal Sleep Time", "B": 23 * H}},
                "Measures": measures(
                    {"C": SERIAL_2026_06_01, "L": 7 * H, "O": 23.25 * H, "Q": "No"},
                    {"C": SERIAL_2026_06_01 + 1, "L": 6.5 * H, "P": "No"},
                    {"C": SERIAL_2026_06_01 + 2},  # no data: skipped
                    {"L": 6 * H},  # no date: skipped
                ),
                "Notes": {1: {"A": "ignored"}},
            },
        )

    def tearDown(self):
        self.tmp.cleanup()

    def run_main(self, *args, push=None):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            if push is None:
                ie.main([str(self.xlsx), str(self.out), *args])
            else:
                ie.main([str(self.xlsx), str(self.out), *args], push=push)
        return out.getvalue()

    def read_out(self):
        return json.loads(self.out.read_text(encoding="utf-8"))

    def test_read_sheets(self):
        sheets = ie.read_sheets(self.xlsx)
        self.assertEqual(set(sheets), {"Objectives", "Measures", "Notes"})
        self.assertEqual(sheets["Objectives"][1], {"A": "Ideal Sleeping Time", "B": "8"})

    def test_full_run_writes_a_json_document(self):
        printed = self.run_main()
        self.assertIn("Imported 2 day(s), skipped 0 existing day(s)", printed)
        doc = self.read_out()
        self.assertEqual(doc["version"], 1)
        self.assertEqual(
            doc["entries"],
            {
                "2026-06-01": {"wake": "07:00", "bedtime": "23:15", "screenInBedMin": 0},
                "2026-06-02": {"wake": "06:30", "disrupted": False},
            },
        )
        self.assertEqual(doc["settings"]["objectives"]["sleepHours"]["ideal"], 8.0)
        self.assertEqual(doc["settings"]["objectives"]["bedtime"]["goal"], "23:00")

    def test_existing_days_are_kept_unless_force(self):
        self.out.parent.mkdir(parents=True)
        existing = {
            "entries": {"2026-06-01": {"wake": "05:00", "steps": 4000}},
            "settings": {"objectives": {"sleepNeed": 7}},
        }
        self.out.write_text(json.dumps(existing), encoding="utf-8")

        printed = self.run_main()
        self.assertIn("Imported 1 day(s), skipped 1 existing day(s)", printed)
        doc = self.read_out()
        self.assertEqual(doc["entries"]["2026-06-01"], {"wake": "05:00", "steps": 4000})
        self.assertEqual(doc["settings"]["objectives"], {"sleepNeed": 7}, "existing objectives are not replaced")

        printed = self.run_main("--force")
        self.assertIn("Imported 2 day(s), skipped 0 existing day(s)", printed)
        # --force overwrites the sleep fields but keeps the other fields of that day.
        self.assertEqual(
            self.read_out()["entries"]["2026-06-01"],
            {"wake": "07:00", "steps": 4000, "bedtime": "23:15", "screenInBedMin": 0},
        )

    def test_server_option_pushes_the_document(self):
        calls = []

        def fake_push(doc, server_url, api_token):
            calls.append((doc, server_url, api_token))
            return {"serverRev": 4, "importedEntries": len(doc["entries"])}

        printed = self.run_main("--server", "http://127.0.0.1:4321/", "--token", "t0ken", push=fake_push)
        self.assertEqual(len(calls), 1)
        doc, url, token = calls[0]
        self.assertEqual(url, "http://127.0.0.1:4321")
        self.assertEqual(token, "t0ken")
        self.assertEqual(doc, self.read_out())
        self.assertIn("Synced to server http://127.0.0.1:4321 (rev 4, 2 entries)", printed)

    def test_no_server_option_means_no_network_call(self):
        def fail_push(*_args):
            raise AssertionError("push must not be called without --server")

        self.run_main(push=fail_push)

    def test_push_to_server_sends_a_merge_import(self):
        seen = {}

        class FakeResponse(io.BytesIO):
            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False

        def fake_urlopen(req):
            seen["url"] = req.full_url
            seen["method"] = req.get_method()
            seen["headers"] = dict(req.header_items())
            seen["body"] = json.loads(req.data.decode("utf-8"))
            return FakeResponse(b'{"serverRev": 9}')

        res = ie.push_to_server({"entries": {}}, "http://srv", "secret", urlopen=fake_urlopen)
        self.assertEqual(res, {"serverRev": 9})
        self.assertEqual(seen["url"], "http://srv/api/v1/import")
        self.assertEqual(seen["method"], "POST")
        self.assertEqual(seen["headers"]["Authorization"], "Bearer secret")
        self.assertEqual(seen["headers"]["Content-type"], "application/json")
        self.assertEqual(seen["body"], {"mode": "merge", "importSettings": True, "document": {"entries": {}}})

        ie.push_to_server({"entries": {}}, "http://srv", None, urlopen=fake_urlopen)
        self.assertNotIn("Authorization", seen["headers"])


if __name__ == "__main__":
    unittest.main()
