# Workcell | Manufacturing and inventory ERP

**The problem.** Can an LED assembly line start a batch when several orders share parts?
Workcell calculates the components required, checks stock again when production starts,
issues the whole batch in one transaction and posts only inspected units to finished inventory.

## Open with Visual Studio Code

Start with **Workcell-VS-Code-Setup.pdf** in this folder. The folder containing app.py and
.vscode is the one to open with File > Open Folder. Use VS Code desktop and Python 3.10+
with SQLite. Install the recommended Microsoft Python and Python Debugger extensions.
Choose Python: Select Interpreter from the Command Palette and select that Python installation.

Open Run and Debug and select **Workcell - Practice**, then press F5. This creates a temporary
copy of the sample database. The browser opens automatically. To stop, use Shift+F5 in VS Code.
To practise again, start the same profile. Select a different profile only after stopping the first.

| Run and Debug profile | What it runs |
| --- | --- |
| Workcell - Practice | python app.py --demo |
| Workcell - Saved sample | python app.py |
| Workcell - Own workshop | python app.py --empty |
| Workcell - Tests | python -m unittest -v |

The selected interpreter supplies Python. No machine-specific paths are embedded in the settings.
The Testing view can also discover test_workcell.py. Use the guide for a worked breakpoint example.
If you used Workcell previously, your data stays in the old folder. See the setup guide before
copying a database to the new folder.

## Run on a laptop

1. Extract the entire ZIP into a writable folder. Keep the Python files, schema and static folder together.
2. Use Python 3.10 or newer with SQLite and an up-to-date Chrome, Edge, Safari or Firefox.
   A standard installation from [python.org](https://www.python.org/downloads/) includes SQLite.
   No pip install, database server, API key, internet connection or account is needed to run the app.
3. On Windows double-click **Practice.bat** for a fresh rehearsal or **Start-Workcell.bat** to retain changes.
   Alternatively, open a terminal in this folder and run one of the commands below.
   On macOS and Linux use python3 in place of python.
4. The app opens your default browser. If it does not open, copy the exact local address
   printed in the terminal. Keep the terminal open. Press Ctrl+C there to shut down.

| Command | Storage |
| --- | --- |
| python app.py --demo | Temporary sample database, fresh on each launch |
| python app.py | Sample workshop on first run, changes saved to workcell.db |
| python app.py --empty | Separate persistent workshop.db starting with no records |
| python app.py --no-browser --port 8765 | Use a fixed local port and open the printed address manually |
| python -m unittest -v | Run tests using temporary databases only |

The server chooses a free local port by default. Open the printed 127.0.0.1 address.
Opening index.html directly will not start Python. In practice mode, exit the Python process
and start it again to repeat the demonstration. Reloading the page keeps all current changes.

## Two-minute demonstration

Use a fresh practice session, then choose **Demo guide** or open **WO-1042** in the queue.

1. Ten task lights need ten housings. Only six are on hand. The order shows Shortage.
2. Select **Receive stock** and confirm the suggested four. The order becomes Ready.
3. Select **Start production**. All materials for ten lights leave inventory. The order is Running.
4. Enter one rejected unit, enter Flicker as the reason, then select **Finish order**.
5. Show the result. Nine lights passed, one was rejected and yield is 90%.
   The standard batch costs ₹3,300. Cost per accepted light is ₹3,300 / 9 = ₹366.67.
6. Choose **View stock entries**. Five material issues and one finished output refer to WO-1042.
   The receipt is a general stock entry. Clear the search to see it.
7. Optionally dispatch three task lights from Inventory and confirm six remain.
   Export a CSV from Work orders, Inventory or Stock ledger. Each export includes the full table.

For your own example, run with --empty. Add materials with starting quantities and unit
costs in Inventory. Define a product, labour and parts per unit under Products & BOM.
Plan a work order, then start and finish it. Each SKU identifies one fixed specification.

## How it works

- **app.py** runs a loopback HTTP server, serves the allowlisted assets, handles JSON and exports CSV.
- **erp.py** calculates capacity, validates orders and stock, and commits changes.
  Read change_order first. Then look at apply and snapshot.
- **schema.sql** defines items, BOM lines, work orders, movements, retry tokens and the stock view.
- **sample.py** generates fictional initial data and seven days of actual sample completions.
- **static/** contains the HTML, CSS, JavaScript, logo and local Inter fonts.
- **test_workcell.py** tests the rules, concurrency, storage and HTTP interface.

Inventory is the sum of signed movements for each item. Opening, receipt and output are positive.
Issue and dispatch are negative. Available batch capacity is the smallest integer quotient of stock
divided by required pieces across all parts. Planned orders do not reserve materials. Starting one
can move a second order from Ready to Shortage. A SQLite BEGIN IMMEDIATE transaction serializes
writers. A validation failure rolls back all changes. A repeated request ID returns its original result.

**Cost assumptions.** Whole pieces, Indian rupees, monetary amounts kept in integer paise.
Unit cost is the sum of material quantities times standard prices, plus labour. Rejected units
consume materials. No scrap credit, tax, freight, overhead, rework or changing price history is modelled.
Cost per passed unit is undefined for a fully rejected batch. Dates follow the computer's local clock.

## Scope and care

This is a single-computer teaching prototype. Keep it on 127.0.0.1. It has no accounts,
role permissions, multi-site control, procurement, invoicing or production hardening.
Use fictional data. No partial batch completion or cancellation after issue is supported.
Refresh before using multiple tabs. To back up, shut down the server and copy the relevant
.db file to a safe folder. To restore, stop the server and restore that file from your copy.

## Sources and attribution

This is an independent implementation. It contains no InvenTree or ERPNext source code.
The bundled Inter typefaces are distributed under the SIL Open Font License in static/OFL.txt.
For an existing open-source system, see [InvenTree on GitHub](https://github.com/inventree/inventree)
and its [official demo](https://inventree.org/demo/). The demo is shared and resets daily.
When presenting or submitting this project, describe your own changes and credit any help or
third-party material as required by your institution.
