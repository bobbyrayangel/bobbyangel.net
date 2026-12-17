# Three-Way Match (Python)

Accounts payable check for a supplement manufacturer. Before an invoice is paid, `match.py` compares three files:

| File | What it holds |
| --- | --- |
| `pos.csv` | Purchase orders: what was agreed, at what price, and whether a certificate of analysis (CoA) is required |
| `receipts.csv` | Receiving log: what came in, the lot number, and whether the CoA is on file |
| `invoices.csv` | Vendor invoices: what the vendor wants to be paid |

Each invoice is checked against eight rules: NO PO, VENDOR, PRICE (more than 1% off the PO), QUANTITY (counts every earlier invoice on the same PO, so an overbill split across invoices is caught), NOT RECEIVED, DUPLICATE, NO CoA and MATH. An invoice that fails any rule goes on HOLD. With `--review`, a person can approve a held invoice only by typing a reason, which is saved with a timestamp to `approvals_log.csv` for audit.

Python standard library only. Nothing to install.

## Live demo

[bobbyangel.net/three-way-match/](https://www.bobbyangel.net/three-way-match/) runs the same eight rules in the browser (`js/engine.js`, a line-for-line port of `match.py`). Visitors can load their own three CSV files; nothing is uploaded. Approving a hold needs a typed reason, and the approvals log downloads as `approvals_log.csv`.

To check the two engines still agree (Python 3 and Node needed):

```
python tests/parity_test.py
```

It compares status, rule codes, reasons and dollar amounts on the sample files and on 300 random data sets.

## Run it

```
python match.py            # prints the report and writes match_results.csv
python match.py --review   # same, then asks a person to approve or keep each hold
```

## Sample data

All vendors, items, lots and amounts in the CSV files are fictional. The sample data triggers each of the eight rules at least once. INV-5010 and INV-5011 show a split overbill: each bills 300 kg against 500 kg received, so the second one is held.

## Output with the sample data

```
3-WAY MATCH REPORT
======================================================================

INV-5001  Example Minerals Co        PO-1001    $1,925.00   READY TO PAY

INV-5002  Sample Botanicals LLC      PO-1002    $8,820.00   HOLD
    [PRICE] Billed $44.10/kg vs PO $42.00/kg (+5.0%). Difference: $420.00.

INV-5003  Demo Packaging Inc         PO-1003    $1,800.00   READY TO PAY

INV-5003  Demo Packaging Inc         PO-1003    $1,800.00   HOLD
    [DUPLICATE] Invoice INV-5003 was already processed.

INV-5004  Example Minerals Co        PO-1004    $1,150.00   HOLD
    [NO CoA] No certificate of analysis on file for lot LOT-D401.

INV-5005  Sample Botanicals LLC      PO-1005    $5,600.00   HOLD
    [QUANTITY] Billed 200 but only 150 received. Overbilled $1,400.00.

INV-5006  Demo Packaging Inc         PO-1006      $950.00   HOLD
    [NOT RECEIVED] Nothing has been received against this PO.

INV-5007  Placeholder Supply Co      PO-1099    $1,000.00   HOLD
    [NO PO] PO-1099 isn't on file. Purchase was never approved.

INV-5008  Placeholder Supply Co      PO-1001       $38.50   HOLD
    [VENDOR] PO-1001 was issued to Example Minerals Co.

INV-5009  Example Minerals Co        PO-1001      $400.00   HOLD
    [MATH] Total $400.00 doesn't equal 100 x $3.85.

INV-5010  Example Minerals Co        PO-1007    $2,760.00   READY TO PAY

INV-5011  Example Minerals Co        PO-1007    $2,760.00   HOLD
    [QUANTITY] Billed 300 here plus 300 on earlier invoices = 600, but only 500 received. Overbilled $920.00.

======================================================================
Invoices checked: 12   Billed: $29,003.50
Ready to pay:     3   $6,485.00
On hold:          9   $22,518.50
Money at risk caught: $6,543.50

Saved match_results.csv
```
