"""
parity_test.py: checks that the browser engine (js/engine.js) gives exactly the
same result as match.py: same status, same rule codes, same reasons, same dollars.

Runs on the sample files, then on 300 random data sets. Needs Python 3 and Node.

    python tests/parity_test.py
"""
import csv, json, os, random, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
import match  # noqa: E402


def python_results(folder):
    pos = match.load_csv(os.path.join(folder, "pos.csv"))
    receipts = match.load_csv(os.path.join(folder, "receipts.csv"))
    invoices = match.load_csv(os.path.join(folder, "invoices.csv"))
    pos_by_number = {p["po_number"]: p for p in pos}
    receipts_by_po = {}
    for r in receipts:
        receipts_by_po.setdefault(r["po_number"], []).append(r)
    seen, billed, out = set(), {}, []
    for inv in invoices:
        issues = match.check_invoice(inv, pos_by_number, receipts_by_po, seen, billed)
        seen.add((inv["vendor"], inv["invoice_number"]))
        out.append({"invoice": inv["invoice_number"], "status": "HOLD" if issues else "READY TO PAY",
                    "issues": [[c, r, round(a, 2)] for c, r, a in issues]})
    return out


def js_results(folder):
    raw = subprocess.run(["node", os.path.join(HERE, "run_engine.js"), folder],
                         check=True, capture_output=True, text=True).stdout
    return json.loads(raw)


def write(folder, name, header, rows):
    with open(os.path.join(folder, name), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


def random_set(folder, rng):
    vendors = ["Alpha Co", "Beta LLC", "Gamma Inc"]
    pos = []
    for n in range(1, rng.randint(2, 6) + 1):
        pos.append([f"PO-{n}", rng.choice(vendors), "Item", rng.choice(["kg", "each"]),
                    rng.choice([100, 250, 500]), rng.choice([0.18, 3.85, 12.5, 42.0]), rng.choice(["yes", "no"])])
    receipts = []
    for p in pos:
        for k in range(rng.choice([0, 1, 1, 2])):
            receipts.append([p[0], "2026-11-01", rng.choice([50, 100, 250, 300]), f"LOT-{p[0]}-{k}",
                             rng.choice(["yes", "yes", "no"])])
    invoices = []
    for n in range(rng.randint(3, 12)):
        if invoices and rng.random() < 0.15:
            invoices.append(list(rng.choice(invoices)))  # duplicate
            continue
        p = rng.choice(pos) if rng.random() > 0.1 else ["PO-999", "Alpha Co", "", "", 0, 5.0, "no"]
        qty = rng.choice([10, 50, 100, 150, 300])
        price = round(p[5] * rng.choice([1, 1, 1, 1.005, 1.02, 0.97, 1.25]), 2)
        total = round(qty * price, 2) + rng.choice([0, 0, 0, 0, 0.01, 15])
        vendor = p[1] if rng.random() > 0.1 else rng.choice(vendors)
        invoices.append([f"INV-{n}", vendor, p[0], qty, price, f"{total:.2f}"])
    write(folder, "pos.csv", ["po_number", "vendor", "item", "unit", "qty_ordered", "unit_price", "coa_required"], pos)
    write(folder, "receipts.csv", ["po_number", "receipt_date", "qty_received", "lot_number", "coa_on_file"], receipts)
    write(folder, "invoices.csv", ["invoice_number", "vendor", "po_number", "qty_billed", "unit_price", "invoice_total"], invoices)


def compare(folder, label):
    a, b = python_results(folder), js_results(folder)
    if a != b:
        print(f"MISMATCH in {label}")
        for x, y in zip(a, b):
            if x != y:
                print("  python:", x)
                print("  js:    ", y)
        return False
    return True


if __name__ == "__main__":
    ok = compare(ROOT, "sample data")
    rng = random.Random(44)
    sets = 300
    with tempfile.TemporaryDirectory() as tmp:
        for i in range(sets):
            random_set(tmp, rng)
            ok = compare(tmp, f"random set {i}") and ok
    print("PASS: browser engine matches match.py on the sample data and %d random data sets" % sets if ok else "FAIL")
    sys.exit(0 if ok else 1)
