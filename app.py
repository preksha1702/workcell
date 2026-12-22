"""Loopback-only Workcell web application. Run with Python 3.10 or later."""
import argparse
import csv
import io
import json
import sqlite3
import tempfile
import threading
import traceback
import webbrowser
from contextlib import closing, nullcontext
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

import erp

BASE = Path(__file__).resolve().parent
ASSETS = {"index.html": "text/html; charset=utf-8", "style.css": "text/css",
          "app.js": "text/javascript; charset=utf-8", "Inter_400Regular.ttf": "font/ttf",
          "Inter_700Bold.ttf": "font/ttf", "logo.svg": "image/svg+xml"}


def csv_export(kind, state):
    """Excel-compatible UTF-8 with untrusted text escaped for spreadsheet readers."""
    stream = io.StringIO(newline="")
    writer = csv.writer(stream)
    items = {i["id"]: i for i in state["items"]}

    def row(*fields):
        writer.writerow(["'" + v if isinstance(v, str) and v.lstrip().startswith(
            ("=", "+", "-", "@")) else v for v in fields])

    def rupees(cost):
        return f"{cost // 100}.{cost % 100:02d}"

    if kind == "orders":
        row("Work order", "SKU", "Product", "Units", "Due", "Status", "Passed",
            "Rejected", "Reason", "Batch cost INR", "Created", "Started", "Finished")
        for o in state["orders"]:
            p = items[o["product"]]
            ok = o["quantity"] - o["rejected"] if o["rejected"] is not None else ""
            row(f"WO-{o['id']}", p["sku"], p["name"], o["quantity"], o["due"], o["display"],
                ok, o["rejected"], o["reason"], rupees(o["total"]), o["created"],
                o["started"], o["finished"])
    elif kind == "stock":
        row("SKU", "Name", "Type", "On hand", "Reorder at", "Standard unit cost INR")
        for i in items.values():
            row(i["sku"], i["name"], i["kind"], i["balance"], i["minimum"],
                rupees(i.get("unit_cost", i["cost"])))
    else:
        row("Entry", "Timestamp", "Event", "SKU", "Item", "Change", "Order", "Reference")
        for m in state["moves"]:
            i = items[m["item"]]
            row(m["id"], m["stamp"], m["event"], i["sku"], i["name"], m["delta"],
                f"WO-{m['work_order']}" if m["work_order"] else "", m["note"])
    return stream.getvalue().encode("utf-8-sig")


class Handler(BaseHTTPRequestHandler):
    def respond(self, status, body, mime="application/json; charset=utf-8", download=None):
        if not isinstance(body, bytes):
            body = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; style-src 'self' 'unsafe-inline'; "
                         "object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        if download:
            self.send_header("Content-Disposition", f'attachment; filename="{download}"')
        self.end_headers()
        self.wfile.write(body)

    def handle_request(self, writing):
        host = f"127.0.0.1:{self.server.server_port}"
        if self.headers.get("Host") != host or self.headers.get("Sec-Fetch-Site") == "cross-site":
            return self.respond(403, {"error": "Open the local address printed by Workcell."})
        path = urlsplit(self.path).path
        asset = "index.html" if path == "/" else path[1:]
        if not writing and asset in ASSETS:
            return self.respond(200, (BASE / "static" / asset).read_bytes(), ASSETS[asset])
        with closing(erp.connect(self.server.db_path)) as db:
            if writing and path == "/api/action":
                if (self.headers.get("Origin") != "http://" + host
                        or self.headers.get_content_type() != "application/json"):
                    return self.respond(403, {"error": "Use the local Workcell interface."})
                size = int(self.headers.get("Content-Length", 0))
                if not 0 < size < 32768:
                    return self.respond(413, {"error": "Invalid request size."})
                request = json.loads(self.rfile.read(size))
                if not isinstance(request, dict):
                    raise erp.RuleError("Invalid action.")
                result = erp.apply(db, request.get("token"), request.get("action"), request.get("data"))
                return self.respond(200, {"id": result})
            if not writing and path == "/api/state":
                return self.respond(200, dict(erp.snapshot(db), demo=self.server.demo))
            if not writing and path in ("/orders.csv", "/stock.csv", "/movements.csv"):
                return self.respond(200, csv_export(path[1:-4], erp.snapshot(db)),
                                    "text/csv; charset=utf-8", "workcell-" + path[1:])
        self.respond(404, {"error": "No such page."})

    def dispatch(self, writing):
        try:
            self.handle_request(writing)
        except erp.RuleError as exc:
            self.respond(409, {"error": str(exc)})
        except (ValueError, UnicodeError, RecursionError, OverflowError):
            self.respond(400, {"error": "Check the fields and try again."})
        except (ConnectionResetError, BrokenPipeError):
            pass
        except (sqlite3.Error, OSError):
            traceback.print_exc()
            self.respond(500, {"error": "Storage error. Check the server window and refresh."})

    def do_GET(self):
        self.dispatch(False)

    def do_POST(self):
        self.dispatch(True)

    def log_message(self, fmt, *args):
        if args and len(args) > 1 and str(args[1]).startswith("5"):
            super().log_message(fmt, *args)


def server_for(path, port=0, demo=False, sample=True):
    with closing(erp.connect(path)) as db:
        erp.initialize(db, sample)
    httpd = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    httpd.db_path, httpd.demo = path, demo
    return httpd


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=0, help="Port (default: automatic)")
    parser.add_argument("--no-browser", action="store_true")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--demo", action="store_true", help="Temporary database, reset on exit")
    modes.add_argument("--empty", action="store_true", help="Separate persistent workshop without samples")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() if args.demo else nullcontext(BASE) as folder:
        path = Path(folder) / ("workshop.db" if args.empty else "workcell.db")
        with server_for(path, args.port, args.demo, not args.empty) as server:
            url = f"http://127.0.0.1:{server.server_port}/"
            print("Temporary demo (resets on exit)" if args.demo else f"Database: {path}")
            print(f"Workcell is running at {url}\nKeep this window open. Press Ctrl+C to stop.", flush=True)
            if not args.no_browser:
                threading.Timer(0.35, webbrowser.open, (url,)).start()
            try:
                server.serve_forever()
            except KeyboardInterrupt:
                print("\nStopped.")


if __name__ == "__main__":
    main()
