"""Run from the extracted folder with python -m unittest -v."""
import csv
import http.client
import json
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import date
from pathlib import Path
from uuid import uuid4

import app
import erp


class WorkshopTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "test.db"
        self.db = erp.connect(self.path)
        self.addCleanup(self.db.close)
        erp.initialize(self.db)

    def act(self, action, **data):
        return erp.apply(self.db, str(uuid4()), action, data)

    def stock(self, sku):
        return self.db.execute("SELECT balance FROM stock WHERE sku=?", (sku,)).fetchone()[0]

    def order(self, key):
        return next(o for o in erp.snapshot(self.db)["orders"] if o["id"] == key)

    def test_missing_parts_cannot_partially_issue(self):
        before = erp.snapshot(self.db)
        self.assertEqual(self.order(1042)["display"], "Shortage")
        with self.assertRaisesRegex(erp.RuleError, "Need 4 more"):
            self.act("start", id=1042)
        self.assertEqual(erp.snapshot(self.db), before)

    def test_full_walkthrough(self):
        self.assertEqual(self.stock("HS-12"), 6)
        self.assertEqual(self.order(1042)["total"], 330000)
        self.act("receive", id=2, quantity=4)
        self.assertEqual(self.order(1042)["display"], "Ready")
        self.act("start", id=1042)
        self.assertEqual(self.order(1042)["display"], "Running")
        self.assertEqual(self.stock("HS-12"), 0)
        self.assertEqual(self.stock("SCR-M3"), 940)
        self.assertEqual(self.stock("TL-12"), 0)
        self.act("finish", id=1042, rejected=1, reason="Flicker")
        self.assertEqual(self.stock("TL-12"), 9)
        self.assertEqual(self.order(1042)["display"], "Completed")
        self.assertEqual(self.order(1042)["reason"], "Flicker")
        moves = [m for m in erp.snapshot(self.db)["moves"] if m["work_order"] == 1042]
        self.assertEqual(len(moves), 6)
        self.assertEqual(sum(m["delta"] for m in moves if m["event"] == "Issue"), -80)
        self.act("dispatch", id=13, quantity=3)
        self.assertEqual(self.stock("TL-12"), 6)

    def test_duplicate_transitions_do_not_change_stock(self):
        self.act("start", id=1043)
        with self.assertRaises(erp.RuleError):
            self.act("start", id=1043)
        self.act("finish", id=1043, rejected=0)
        with self.assertRaises(erp.RuleError):
            self.act("finish", id=1043, rejected=0)
        self.assertEqual(self.stock("PL-24"), 102)

    def test_cannot_complete_planned_or_cancelled(self):
        self.act("cancel", id=1042)
        for action, key in [("finish", 1043), ("start", 1042), ("cancel", 1040)]:
            with self.assertRaises(erp.RuleError):
                self.act(action, id=key, rejected=0)

    def test_reject_validation_and_zero_yield(self):
        original = self.stock("TB-18")
        for bad in (-1, 41, 0.5, "2", True, None):
            with self.assertRaises(erp.RuleError):
                self.act("finish", id=1040, rejected=bad, reason="Test")
        with self.assertRaises(erp.RuleError):
            self.act("finish", id=1040, rejected=1)
        self.act("finish", id=1040, rejected=40, reason="Failed inspection")
        self.assertEqual(self.stock("TB-18"), original)
        self.assertEqual(self.order(1040)["rejected"], 40)

    def test_invalid_receipt_and_dispatch(self):
        for key, qty, cmd in [(1, 0, "receive"), (1, -1, "receive"), (13, 1, "receive"),
                              (1, 3, "dispatch"), (13, 1, "dispatch"), (999, 10, "dispatch")]:
            with self.assertRaises(erp.RuleError):
                self.act(cmd, id=key, quantity=qty)

    def test_exact_prices_custom_catalogue_and_order(self):
        part = self.act("material", name="Cable", sku="c01", cost="12.34", opening=5)
        prod = self.act("product", name="Cable set", sku="S01", cost="1.23",
                        parts=[dict(id=part, units=2)])
        key = self.act("plan", product=prod, quantity=2, due=date.today().isoformat())
        self.assertEqual(self.order(key)["total"], 5182)
        self.act("start", id=key)
        self.act("finish", id=key, rejected=0)
        self.assertEqual(self.stock("C01"), 1)
        self.assertEqual(self.stock("S01"), 2)
        with self.assertRaises(erp.RuleError):
            self.act("material", name="Cable", sku="C01", cost="15")
        with self.assertRaises(erp.RuleError):
            self.act("plan", product=prod, quantity=1, due="2025-02-30")

    def test_invalid_bom_rolls_back(self):
        for lines in [[], [dict(id=1, units=1)] * 2, [dict(id=13, units=1)]]:
            with self.assertRaises(erp.RuleError):
                self.act("product", name="Test", sku="TEMP", cost="3", parts=lines)
        self.assertEqual(len(erp.snapshot(self.db)["items"]), 16)

    def test_retry_receipt_and_persistence(self):
        token = str(uuid4())
        for _ in range(2):
            erp.apply(self.db, token, "receive", dict(id=2, quantity=4))
        with self.assertRaises(erp.RuleError):
            erp.apply(self.db, token, "receive", dict(id=2, quantity=5))
        with closing(erp.connect(self.path)) as other:
            erp.initialize(other)
            self.assertEqual(erp.item(other, 2, "Material")["balance"], 10)

    def test_competing_orders(self):
        # Both see enough stock at planning time. Only one may consume it.
        self.act("receive", id=2, quantity=4)
        second = self.act("plan", product=13, quantity=10, due=date.today().isoformat())
        barrier = threading.Barrier(2)

        def attempt(key):
            with closing(erp.connect(self.path)) as other:
                barrier.wait(timeout=5)
                try:
                    erp.apply(other, str(uuid4()), "start", dict(id=key))
                    return True
                except erp.RuleError:
                    return False

        with ThreadPoolExecutor(max_workers=2) as pool:
            self.assertEqual(sorted(pool.map(attempt, [1042, second])), [False, True])
        self.assertEqual(self.stock("HS-12"), 0)

    def test_csv_and_formula_escape(self):
        self.act("receive", id=2, quantity=1, note="=SUM(1,2)")
        rows = app.csv_export("movements", erp.snapshot(self.db)).decode("utf-8-sig")
        self.assertEqual(list(csv.reader(rows.splitlines()))[1][-1], "'=SUM(1,2)")

    def test_empty_workshop(self):
        with closing(erp.connect(":memory:")) as other:
            erp.initialize(other, False)
            self.assertEqual(erp.snapshot(other)["items"], [])

    def test_http_interface(self):
        with app.server_for(self.path) as server:
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                conn = http.client.HTTPConnection(*server.server_address, timeout=5)
                for route in ["/", "/app.js", "/style.css", "/logo.svg", "/api/state",
                              "/orders.csv", "/stock.csv", "/movements.csv"]:
                    conn.request("GET", route)
                    response = conn.getresponse()
                    self.assertEqual(response.status, 200)
                    self.assertTrue(response.read())
                for route in ["/workcell.db", "/../app.py", "/schema.sql"]:
                    conn.request("GET", route)
                    response = conn.getresponse()
                    self.assertEqual(response.status, 404)
                    response.read()
                body = json.dumps(dict(action="receive", token=str(uuid4()), data=dict(id=2, quantity=4)))
                for origin, expected in [("https://example.org", 403),
                                         (f"http://127.0.0.1:{server.server_port}", 200)]:
                    conn.request("POST", "/api/action", body,
                                 {"Origin": origin, "Content-Type": "application/json"})
                    response = conn.getresponse()
                    self.assertEqual(response.status, expected)
                    response.read()
                self.assertEqual(self.stock("HS-12"), 10)
                conn.close()
            finally:
                server.shutdown()
                thread.join(timeout=3)


if __name__ == "__main__":
    unittest.main()
