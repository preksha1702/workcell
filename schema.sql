-- Quantities are whole pieces. All stored currency is integer Indian paise.
CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY,
    sku TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('Material','Product')),
    cost INTEGER NOT NULL CHECK(cost >= 0), -- part price, or labour for a product
    minimum INTEGER NOT NULL DEFAULT 0 CHECK(minimum >= 0)
);
CREATE TABLE IF NOT EXISTS bom (
    product INTEGER REFERENCES items(id) NOT NULL,
    part INTEGER REFERENCES items(id) NOT NULL,
    units INTEGER NOT NULL CHECK(units > 0),
    PRIMARY KEY(product,part),
    CHECK(product <> part)
);
CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY,
    product INTEGER NOT NULL REFERENCES items(id),
    quantity INTEGER NOT NULL CHECK(quantity > 0),
    due TEXT NOT NULL,
    created TEXT NOT NULL,
    started TEXT,
    finished TEXT,
    rejected INTEGER,
    reason TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL CHECK(status IN ('Planned','Running','Completed','Cancelled')),
    CHECK(status <> 'Completed' OR
          (rejected IS NOT NULL AND rejected BETWEEN 0 AND quantity AND finished IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS movements (
    id INTEGER PRIMARY KEY,
    stamp TEXT NOT NULL,
    item INTEGER NOT NULL REFERENCES items(id),
    delta INTEGER NOT NULL CHECK(delta <> 0),
    event TEXT NOT NULL CHECK(event IN ('Opening','Receipt','Issue','Output','Dispatch')),
    work_order INTEGER REFERENCES orders(id),
    note TEXT NOT NULL DEFAULT '',
    UNIQUE(work_order,item,event)
);
CREATE INDEX IF NOT EXISTS by_item ON movements(item);
CREATE VIEW IF NOT EXISTS stock AS
    SELECT i.*, COALESCE(SUM(m.delta),0) AS balance
    FROM items i LEFT JOIN movements m ON i.id=m.item GROUP BY i.id;
-- A browser may retry a write after losing the response.
CREATE TABLE IF NOT EXISTS requests (
    token TEXT PRIMARY KEY, payload TEXT NOT NULL, result TEXT NOT NULL
);
