"""Fictional assembly work, generated relative to the local date on first use."""
from datetime import timedelta

from erp import add_item, change_order, movement, plan


def populate(db, now):
    def stamp(days_ago):
        return (now - timedelta(days=days_ago)).isoformat(timespec="seconds")

    # SKU, name, cost in rupees, reorder threshold, target balance after sample jobs
    raw = [
        ("LED-12", "LED board 12 W", 80, 20, 95),
        ("HS-12", "Task light housing", 120, 15, 6),
        ("DRV-12", "Driver 12 W", 65, 25, 70),
        ("SCR-M3", "M3 screw", 2, 200, 980),
        ("BOX-S", "Small carton", 12, 30, 142),
        ("PNL-24", "Panel module 24 W", 210, 20, 18),
        ("DRV-24", "Driver 24 W", 98, 20, 64),
        ("BOX-L", "Large carton", 20, 25, 92),
        ("DWN-09", "Downlight module 9 W", 94, 20, 145),
        ("CLP-02", "Spring clip", 5, 50, 42),
        ("TUB-18", "Tube module 18 W", 128, 20, 120),
        ("END-01", "End cap", 9, 50, 240),
    ]
    ids = []
    for sku, name, cost, minimum, _ in raw:
        ids.append(add_item(db, dict(sku=sku, name=name, cost=str(cost), minimum=minimum),
                            "Material", stamp(8)))
    recipes = [
        ("TL-12", "Task light 12 W", 45, {0: 1, 1: 1, 2: 1, 3: 4, 4: 1}),
        ("PL-24", "Panel light 24 W", 60, {5: 1, 6: 1, 3: 4, 7: 1}),
        ("DL-09", "Downlight 9 W", 28, {8: 1, 9: 2, 4: 1}),
        ("TB-18", "Tube light 18 W", 35, {10: 1, 11: 2, 7: 1}),
    ]
    products = []
    for sku, name, labour, components in recipes:
        lines = [dict(id=ids[k], units=v) for k, v in components.items()]
        products.append(add_item(db, dict(sku=sku, name=name, cost=str(labour), parts=lines),
                                 "Product", stamp(8)))
    # Product index, batch size, rejects, days ago. None means still running.
    jobs = [(1, 36, 2, 6), (2, 50, 2, 5), (3, 32, 1, 4), (1, 56, 0, 3),
            (2, 45, 2, 2), (3, 65, 1, 1), (2, 54, 2, 0),
            (1, 20, None, 0), (3, 40, None, 0)]
    for i, key in enumerate(ids):
        used = sum(qty * recipes[prod][3].get(i, 0) for prod, qty, _, _ in jobs)
        movement(db, stamp(8), key, raw[i][4] + used, "Opening")
    # Set the first display number without inserting a fake order.
    db.execute("""INSERT INTO orders(id,product,quantity,due,created,status)
                  VALUES(1032,?,?,?,?,'Planned')""",
               (products[1], 36, stamp(6)[:10], stamp(7)))
    for idx, (p, qty, rejects, age) in enumerate(jobs):
        key = 1032 if not idx else plan(db, dict(product=products[p], quantity=qty,
                                                  due=stamp(age)[:10]), stamp(age + 1))
        change_order(db, "start", dict(id=key), stamp(age))
        if rejects is not None:
            change_order(db, "finish", dict(id=key, rejected=rejects,
                                            reason="Failed light test"), stamp(age))
    for p, qty, days in [(2, 18, 2), (0, 10, 0), (1, 12, 1)]:
        plan(db, dict(product=products[p], quantity=qty, due=stamp(-days)[:10]), stamp(0))
