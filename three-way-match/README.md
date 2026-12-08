# Three-Way Match (Python)

Accounts payable check for a supplement manufacturer. Before an invoice is paid, `match.py` compares three files:

| File | What it holds |
| --- | --- |
| `pos.csv` | Purchase orders: what was agreed, at what price, and whether a certificate of analysis (CoA) is required |
| `receipts.csv` | Receiving log: what came in, the lot number, and whether the CoA is on file |
| `invoices.csv` | Vendor invoices: what the vendor wants to be paid |

Each invoice is checked against eight rules: NO PO, VENDOR, PRICE (more than 1% off the PO), QUANTITY, NOT RECEIVED, DUPLICATE, NO CoA and MATH. An invoice that fails any rule goes on HOLD. With `--review`, a person can approve a held invoice only by typing a reason, which is saved with a timestamp to `approvals_log.csv` for audit.

Python standard library only. Nothing to install.

## Run it

```
python match.py            # prints the report and writes match_results.csv
python match.py --review   # same, then asks a person to approve or keep each hold
```

## Sample data

All vendors, items, lots and amounts in the CSV files are fictional. The sample data triggers each of the eight rules at least once.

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

INV-5008  Placeholder Supply Co      PO-1002      $420.00   HOLD
    [VENDOR] PO-1002 was issued to Sample Botanicals LLC.

INV-5009  Example Minerals Co        PO-1001      $400.00   HOLD
    [MATH] Total $400.00 doesn't equal 100 x $3.85.

======================================================================
Invoices checked: 10   Billed: $23,865.00
Ready to pay:     2   $3,725.00
On hold:          8   $20,140.00
Money at risk caught: $6,005.00

Saved match_results.csv
```
