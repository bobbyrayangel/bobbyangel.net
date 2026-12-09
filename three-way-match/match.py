"""
match.py — 3-way match for accounts payable
============================================

WHAT THIS DOES
--------------
Before a company pays a vendor's bill, it should confirm three documents agree:

    1. The PURCHASE ORDER (PO)  -> what we agreed to buy, and at what price   (pos.csv)
    2. The RECEIVING RECORD     -> what actually showed up at the dock         (receipts.csv)
    3. The VENDOR INVOICE       -> what the vendor is asking us to pay         (invoices.csv)

This is called a "3-way match." If all three agree, the invoice is safe to pay.
If they don't, the invoice goes on HOLD so a person can review it.

This script checks every invoice against eight rules:

    NO PO      - the invoice references a PO number we don't have (nobody approved this purchase)
    VENDOR     - the PO was issued to a different vendor than the one billing us
    PRICE      - the unit price is more than 1% off the price we agreed to on the PO
    QUANTITY   - we're being billed for more than we actually received
                 (counts every earlier invoice on the same PO, so split billing is caught)
    DUPLICATE  - the same vendor sent the same invoice number twice
    NO CoA     - an ingredient arrived without a certificate of analysis on file
                 (supplement makers need this under cGMP rules before using an ingredient)
    MATH       - the invoice total doesn't equal quantity x unit price
    (plus NOT RECEIVED - nothing has arrived against the PO yet)

HOW TO RUN
----------
Put pos.csv, receipts.csv and invoices.csv in the same folder as this file, then:

    python match.py            -> prints the report and saves match_results.csv
    python match.py --review   -> same, then lets a person approve held invoices
                                  (a typed reason is required and saved to approvals_log.csv)

No extra packages needed. Everything used here comes with Python.
"""

# ---------------------------------------------------------------------------
# IMPORTS — all part of Python's standard library, nothing to install
# ---------------------------------------------------------------------------
import csv                      # reads and writes CSV (spreadsheet-style) files
import sys                      # lets us read command-line options like --review
from datetime import datetime   # timestamps for the approvals log (audit trail)


# ---------------------------------------------------------------------------
# SETTINGS
# ---------------------------------------------------------------------------
# How far the invoice price can drift from the PO price before we flag it.
# 0.01 means 1%. Small differences (rounding, a penny here and there) are
# normal, so we don't want to hold an invoice over a fraction of a cent.
# A real company would set this number based on its own AP policy.
PRICE_TOLERANCE = 0.01


# ---------------------------------------------------------------------------
# HELPER FUNCTIONS
# ---------------------------------------------------------------------------
def load_csv(path):
    """
    Read a CSV file and return a list of rows.

    Each row comes back as a dictionary where the keys are the column headers.
    Example: a row in pos.csv becomes
        {"po_number": "PO-1001", "vendor": "Midwest Minerals Supply", "unit_price": "3.85", ...}

    Note: every value comes back as TEXT (a string), even numbers.
    That's why later we wrap numbers in float() before doing math.
    """
    # newline="" is what Python's csv docs recommend so line breaks are handled correctly.
    # encoding="utf-8" makes sure special characters read correctly on any computer.
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def money(x):
    """Format a number as dollars, e.g. 2050 -> '$2,050.00'. Used only for display."""
    return f"${x:,.2f}"


# ---------------------------------------------------------------------------
# THE CORE LOGIC — checks ONE invoice against all the rules
# ---------------------------------------------------------------------------
def check_invoice(inv, pos_by_number, receipts_by_po, seen, billed_by_po):
    """
    Check a single invoice and return a list of problems found.

    Inputs:
        inv             - one row from invoices.csv (a dictionary)
        pos_by_number   - all POs, looked up by PO number, e.g. {"PO-1001": {...}, ...}
        receipts_by_po  - all receiving records, grouped by PO number
                          (a PO can have more than one delivery, so each value is a list)
        seen            - a set of (vendor, invoice_number) pairs already processed,
                          used to catch duplicate invoices
        billed_by_po    - quantity already billed on each PO by earlier invoices,
                          e.g. {"PO-1001": 500.0}. Updated here after each invoice.

    Returns:
        A list of tuples: (code, plain-English reason, dollars at risk)
        An EMPTY list means the invoice passed every check and is ready to pay.
    """
    issues = []  # we'll add a tuple here for every problem we find

    # Convert the invoice's numbers from text to numbers so we can do math with them.
    qty = float(inv["qty_billed"])
    price = float(inv["unit_price"])
    total = float(inv["invoice_total"])

    # -- RULE: DUPLICATE ---------------------------------------------------
    # The same invoice number from the same vendor should only ever be paid once.
    # We check vendor + invoice number together because two different vendors
    # could both happen to use invoice number "1001".
    key = (inv["vendor"], inv["invoice_number"])
    is_duplicate = key in seen
    if is_duplicate:
        # The whole invoice amount is at risk: paying it would be paying twice.
        issues.append(("DUPLICATE", f"Invoice {inv['invoice_number']} was already processed.", total))

    # -- RULE: MATH --------------------------------------------------------
    # The invoice total should equal quantity x unit price.
    # We allow a 1-cent difference for rounding.
    if abs(qty * price - total) > 0.01:
        issues.append(("MATH", f"Total {money(total)} doesn't equal {qty:g} x {money(price)}.",
                       abs(total - qty * price)))

    # -- RULE: NO PO -------------------------------------------------------
    # Look up the PO the invoice says it belongs to.
    # .get() returns None instead of crashing if the PO number isn't found.
    po = pos_by_number.get(inv["po_number"])
    if po is None:
        # No PO means no one approved this purchase in advance — a classic
        # control gap (and a common sign of fraud or a rogue purchase).
        issues.append(("NO PO", f"{inv['po_number']} isn't on file. Purchase was never approved.", total))
        # Every remaining rule compares against the PO, so there's nothing
        # more we can check. Stop here and return what we found.
        return issues

    # -- RULE: VENDOR ------------------------------------------------------
    # The vendor billing us should be the vendor we placed the order with.
    if po["vendor"] != inv["vendor"]:
        issues.append(("VENDOR", f"{po['po_number']} was issued to {po['vendor']}.", total))

    # -- RULE: PRICE -------------------------------------------------------
    # Compare the invoice unit price to the agreed PO unit price.
    po_price = float(po["unit_price"])
    diff_pct = (price - po_price) / po_price        # e.g. (4.10 - 3.85) / 3.85 = +6.5%
    if abs(diff_pct) > PRICE_TOLERANCE:              # abs() so we catch both over- and under-charges
        extra = (price - po_price) * qty             # dollar impact across the whole quantity
        issues.append(("PRICE",
                       f"Billed {money(price)}/{po['unit']} vs PO {money(po_price)}/{po['unit']} "
                       f"({diff_pct:+.1%}). Difference: {money(abs(extra))}.",
                       abs(extra)))

    # -- RULE: QUANTITY / NOT RECEIVED --------------------------------------
    # Get every receiving record for this PO (could be several partial deliveries)
    # and add up how much actually arrived.
    receipts = receipts_by_po.get(po["po_number"], [])   # empty list if nothing received
    received = sum(float(r["qty_received"]) for r in receipts)

    # A vendor can split one overbill across several invoices (e.g. 500 received,
    # then two invoices for 300 each). Each invoice looks fine alone, so we add
    # this invoice to everything already billed on the same PO before comparing.
    earlier = billed_by_po.get(po["po_number"], 0.0)
    billed_total = earlier + qty

    if not receipts:
        # Billed for something that hasn't shown up at all.
        issues.append(("NOT RECEIVED", "Nothing has been received against this PO.", total))
    elif billed_total > received and not is_duplicate:
        # Billed for more than arrived. The overbilled amount is what's at risk,
        # but never more than this invoice's own quantity.
        # (A duplicate is skipped here: it is already held for its full amount.)
        over = min(billed_total - received, qty) * price
        if earlier:
            reason = (f"Billed {qty:,g} here plus {earlier:,g} on earlier invoices = {billed_total:,g}, "
                      f"but only {received:,g} received. Overbilled {money(over)}.")
        else:
            reason = f"Billed {qty:,g} but only {received:,g} received. Overbilled {money(over)}."
        issues.append(("QUANTITY", reason, over))

    # Record this invoice's quantity against the PO for the next invoices.
    # A duplicate is not counted: it is the same bill sent twice, already held above.
    if not is_duplicate:
        billed_by_po[po["po_number"]] = billed_total

    # -- RULE: NO CoA ------------------------------------------------------
    # Ingredients (not packaging) need a certificate of analysis — the supplier's
    # lab report proving the ingredient meets spec. The PO says whether this item
    # needs one; the receiving log says whether it came in.
    # all(...) is True only if EVERY delivery for this PO has its CoA on file.
    if po["coa_required"] == "yes" and receipts and not all(r["coa_on_file"] == "yes" for r in receipts):
        lots = ", ".join(r["lot_number"] for r in receipts)
        # $0 at risk: the price may be fine, but we hold payment until quality
        # has the paperwork. Holding payment gives the vendor a reason to send it.
        issues.append(("NO CoA", f"No certificate of analysis on file for lot {lots}.", 0.0))

    return issues


# ---------------------------------------------------------------------------
# MAIN PROGRAM — load the files, check every invoice, report the results
# ---------------------------------------------------------------------------
def run(review=False):
    # Step 1: load the three files.
    pos = load_csv("pos.csv")
    receipts = load_csv("receipts.csv")
    invoices = load_csv("invoices.csv")

    # Step 2: organize the data so lookups are fast and simple.
    # Turn the PO list into a dictionary keyed by PO number,
    # so we can do pos_by_number["PO-1001"] instead of searching the list every time.
    pos_by_number = {p["po_number"]: p for p in pos}

    # Group receiving records by PO number. setdefault() creates an empty list
    # the first time we see a PO, then we append each delivery to it.
    receipts_by_po = {}
    for r in receipts:
        receipts_by_po.setdefault(r["po_number"], []).append(r)

    # Step 3: check every invoice, in the order it appears in the file.
    seen = set()      # tracks (vendor, invoice_number) pairs we've already processed
    billed_by_po = {} # quantity billed so far on each PO, across all invoices
    results = []      # each entry: (invoice row, status, list of issues)
    for inv in invoices:
        issues = check_invoice(inv, pos_by_number, receipts_by_po, seen, billed_by_po)
        # Mark this invoice as seen AFTER checking it, so the FIRST copy passes
        # and only the SECOND copy gets flagged as a duplicate.
        seen.add((inv["vendor"], inv["invoice_number"]))
        status = "HOLD" if issues else "READY TO PAY"
        results.append((inv, status, issues))

    # Step 4: print a readable report.
    print("\n3-WAY MATCH REPORT")
    print("=" * 70)
    for inv, status, issues in results:
        # The :<9 and :>11 pieces pad the text into neat columns.
        print(f"\n{inv['invoice_number']:<9} {inv['vendor']:<26} {inv['po_number']:<8} "
              f"{money(float(inv['invoice_total'])):>11}   {status}")
        for code, reason, _ in issues:     # the _ means "ignore the dollar amount here"
            print(f"    [{code}] {reason}")

    # Step 5: summary totals.
    ready = [r for r in results if r[1] == "READY TO PAY"]
    held = [r for r in results if r[1] == "HOLD"]

    def total(rows):
        """Add up the invoice totals for a group of results."""
        return sum(float(r[0]["invoice_total"]) for r in rows)

    # "Money at risk" = the dollars we would have lost by paying without checking:
    # overcharges, overbilled quantities, duplicates and unapproved purchases.
    at_risk = sum(amount for _, _, issues in held for _, _, amount in issues)

    print("\n" + "=" * 70)
    print(f"Invoices checked: {len(results)}   Billed: {money(total(results))}")
    print(f"Ready to pay:     {len(ready)}   {money(total(ready))}")
    print(f"On hold:          {len(held)}   {money(total(held))}")
    print(f"Money at risk caught: {money(at_risk)}")

    # Step 6: save the results to a CSV so the AP team can open it in Excel.
    with open("match_results.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["invoice_number", "vendor", "po_number", "invoice_total", "status", "issues"])
        for inv, status, issues in results:
            w.writerow([inv["invoice_number"], inv["vendor"], inv["po_number"], inv["invoice_total"],
                        status, " | ".join(f"{c}: {r}" for c, r, _ in issues)])
    print("\nSaved match_results.csv")

    # Step 7 (optional): human review of held invoices.
    # This is the CONTROL: the software never approves a problem invoice on its own.
    # A person has to type a reason, and that reason is saved with a timestamp
    # so an auditor can see who overrode what, when, and why.
    if review and held:
        print("\nREVIEW HOLDS (press Enter to leave on hold)")
        # "a" = append mode, so earlier approvals are kept, never overwritten.
        with open("approvals_log.csv", "a", newline="", encoding="utf-8") as f:
            w = csv.writer(f)
            for inv, _, issues in held:
                codes = ", ".join(c for c, _, _ in issues)
                note = input(f"\nApprove {inv['invoice_number']} ({codes})? Type a reason to approve: ").strip()
                if note:
                    # Log: when, which invoice, which vendor, what was wrong, and why it was approved.
                    w.writerow([datetime.now().isoformat(timespec="seconds"), inv["invoice_number"],
                                inv["vendor"], codes, note])
                    print("  Approved and logged.")
                else:
                    print("  Left on hold.")
        print("\nApprovals saved to approvals_log.csv")


# This line means: only run the program when this file is run directly
# (python match.py), not when another script imports its functions.
if __name__ == "__main__":
    run(review="--review" in sys.argv)
