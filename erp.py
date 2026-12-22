"""Workcell manufacturing rules. No web framework or browser dependencies."""
import json
import re
import sqlite3
from datetime import date, datetime, timedelta
from decimal import Decimal
from pathlib import Path


class RuleError(ValueError):
    """A message suitable for the operator."""


def connect(path):
    db = sqlite3.connect(path, timeout=8)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys=ON")
    return db


def initialize(db, sample=True):
    db.executescript(Path(__file__).with_name("schema.sql").read_text(encoding="utf-8"))
    with db:
        db.execute("BEGIN IMMEDIATE")
        if not db.execute("PRAGMA user_version").fetchone()[0]:
            if sample:
                from sample import populate
                populate(db, datetime.now().replace(microsecond=0))
            db.execute("PRAGMA user_version=1")


def number(value, label="Quantity", low=1, high=1_000_000):
    if type(value) is not int or not low <= value <= high:
        raise RuleError(f"{label} must be a whole number from {low} to {high}.")
    return value


def clean(value, label, limit=80, optional=False):
    if not isinstance(value, str):
        raise RuleError(f"Enter {label}.")
    value = value.strip()
    if (not optional and not value) or len(value) > limit or (value and not value.isprintable()):
        raise RuleError(f"Check {label} (maximum {limit} characters).")
    return value


def paise(value):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{1,6}(\.[0-9]{1,2})?", value):
        raise RuleError("Enter a price from 0 to 999999.99 with at most two decimal places.")
    return int(Decimal(value) * 100)


def item(db, key, kind):
    row = db.execute("SELECT * FROM stock WHERE id=? AND kind=?",
                     (number(key, "Item ID"), kind)).fetchone()
    if row is None:
        raise RuleError(f"{kind} not found.")
    return row


def parts(db, product):
    return db.execute("""SELECT s.id,s.sku,s.name,s.cost,s.balance,b.units
                         FROM bom b JOIN stock s ON b.part=s.id
                         WHERE b.product=? ORDER BY s.id""", (product,)).fetchall()


def movement(db, stamp, key, change, event, order=None, note=""):
    db.execute("""INSERT INTO movements(stamp,item,delta,event,work_order,note)
                  VALUES(?,?,?,?,?,?)""", (stamp, key, change, event, order, note))


def add_item(db, data, kind, stamp):
    sku = clean(data.get("sku"), "SKU", 22).upper()
    if not re.fullmatch(r"[A-Z0-9][A-Z0-9_-]{0,21}", sku):
        raise RuleError("SKU must start with a letter or digit. Use letters, digits, - or _.")
    if db.execute("SELECT 1 FROM items WHERE sku=?", (sku,)).fetchone():
        raise RuleError("This SKU already exists.")
    name = clean(data.get("name"), "item name", 56)
    price = paise(data.get("cost"))
    minimum = number(data.get("minimum", 0), "Reorder level", 0)
    key = db.execute("INSERT INTO items(sku,name,kind,cost,minimum) VALUES(?,?,?,?,?)",
                     (sku, name, kind, price, minimum)).lastrowid
    if kind == "Material":
        opening = number(data.get("opening", 0), "Opening stock", 0)
        if opening:
            movement(db, stamp, key, opening, "Opening")
    else:
        recipe = data.get("parts")
        if not isinstance(recipe, list) or not 1 <= len(recipe) <= 40:
            raise RuleError("Choose 1 to 40 materials.")
        seen = set()
        for line in recipe:
            if not isinstance(line, dict):
                raise RuleError("Invalid material entry.")
            part = item(db, line.get("id"), "Material")
            if part["id"] in seen:
                raise RuleError("Use one row per material.")
            seen.add(part["id"])
            units = number(line.get("units"), "Pieces per product", 1, 10000)
            db.execute("INSERT INTO bom VALUES(?,?,?)", (key, part["id"], units))
    return key


def plan(db, data, stamp):
    prod = item(db, data.get("product"), "Product")
    qty = number(data.get("quantity"), high=10000)
    try:
        due = date.fromisoformat(data.get("due")).isoformat()
    except (TypeError, ValueError):
        raise RuleError("Choose a valid due date.") from None
    if due < stamp[:10]:
        raise RuleError("Due date must be today or later.")
    return db.execute("""INSERT INTO orders(product,quantity,due,created,status)
                         VALUES(?,?,?,?,'Planned')""", (prod["id"], qty, due, stamp)).lastrowid


def change_order(db, action, data, stamp):
    key = number(data.get("id"), "Work order", high=2**31-1)
    order = db.execute("SELECT * FROM orders WHERE id=?", (key,)).fetchone()
    required = "Running" if action == "finish" else "Planned"
    if not order or order["status"] != required:
        raise RuleError(f"Only a {required.lower()} order can do this. Refresh the page.")
    qty = order["quantity"]
    if action == "cancel":
        db.execute("UPDATE orders SET status='Cancelled' WHERE id=?", (key,))
    elif action == "start":
        # Check the entire batch while holding the write lock. No partial issues.
        recipe = parts(db, order["product"])
        if not recipe:
            raise RuleError("No materials defined for this product.")
        for line in recipe:
            missing = qty * line["units"] - line["balance"]
            if missing > 0:
                raise RuleError(f"Need {missing} more of {line['name']}. No stock issued.")
        for line in recipe:
            movement(db, stamp, line["id"], -qty * line["units"], "Issue", key)
        db.execute("UPDATE orders SET status='Running',started=? WHERE id=?", (stamp, key))
    elif action == "finish":
        rejects = number(data.get("rejected"), "Rejected units", 0, qty)
        reason = clean(data.get("reason", ""), "a rejection reason", 100) if rejects else ""
        if rejects < qty:
            movement(db, stamp, order["product"], qty - rejects, "Output", key)
        db.execute("""UPDATE orders SET status='Completed',finished=?,rejected=?,reason=?
                      WHERE id=?""", (stamp, rejects, reason, key))
    return key


def execute(db, action, data, stamp):
    """Called inside one write transaction, including when building the sample data."""
    if action in ("material", "product"):
        return add_item(db, data, action.title(), stamp)
    if action == "plan":
        return plan(db, data, stamp)
    if action in ("start", "finish", "cancel"):
        return change_order(db, action, data, stamp)
    if action in ("receive", "dispatch"):
        receiving = action == "receive"
        stock = item(db, data.get("id"), "Material" if receiving else "Product")
        qty = number(data.get("quantity"))
        if not receiving and qty > stock["balance"]:
            raise RuleError("Dispatch exceeds available finished stock.")
        note = clean(data.get("note", ""), "reference", 80, optional=True)
        movement(db, stamp, stock["id"], qty if receiving else -qty,
                 "Receipt" if receiving else "Dispatch", note=note)
        return stock["id"]
    raise RuleError("Unknown operation.")


def apply(db, token, action, data):
    if not isinstance(token, str) or not re.fullmatch(r"[A-Za-z0-9-]{8,80}", token):
        raise RuleError("Invalid request ID.")
    if not isinstance(data, dict) or not isinstance(action, str):
        raise RuleError("Invalid request.")
    payload = json.dumps([action, data], sort_keys=True)
    with db:
        db.execute("BEGIN IMMEDIATE")
        old = db.execute("SELECT * FROM requests WHERE token=?", (token,)).fetchone()
        if old:
            if old["payload"] != payload:
                raise RuleError("This request ID has been used. Reopen the form.")
            return json.loads(old["result"])
        result = execute(db, action, data, datetime.now().isoformat(timespec="seconds"))
        db.execute("INSERT INTO requests VALUES(?,?,?)", (token, payload, json.dumps(result)))
        return result


def snapshot(db):
    """Return one consistent view for the dashboard, details and CSV exports."""
    with db:
        db.execute("BEGIN")
        items = [dict(r) for r in db.execute("SELECT * FROM stock ORDER BY id")]
        lookup = {i["id"]: i for i in items}
        for i in items:
            if i["kind"] == "Product":
                i["parts"] = [dict(p) for p in parts(db, i["id"])]
                i["unit_cost"] = i["cost"] + sum(p["cost"] * p["units"] for p in i["parts"])
                i["capacity"] = min(p["balance"] // p["units"] for p in i["parts"])
        orders = []
        today = date.today()
        days = {(today - timedelta(days=n)).isoformat(): 0 for n in range(13, -1, -1)}
        for row in db.execute("SELECT * FROM orders ORDER BY id DESC"):
            o = dict(row)
            p = lookup[o["product"]]
            o["display"] = o["status"]
            if o["status"] == "Planned":
                o["display"] = "Shortage" if o["quantity"] > p["capacity"] else "Ready"
            if o["status"] == "Completed":
                day = o["finished"][:10]
                if day in days:
                    days[day] += o["quantity"] - o["rejected"]
            o["total"] = o["quantity"] * p["unit_cost"]
            orders.append(o)
        moves = [dict(r) for r in db.execute("SELECT * FROM movements ORDER BY id DESC")]
    return dict(items=items, orders=orders, moves=moves, today=today.isoformat(), days=days)
