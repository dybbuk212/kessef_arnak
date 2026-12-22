# Testing and acceptance report

## Audit-phase evidence

The checkout previously passed `pnpm turbo typecheck test build` after the shared commerce page update (29 Turbo tasks). This is repository code verification, not an end-to-end hypermarket accounting acceptance test and not evidence about production D1 or Enterprise historical data. The current audit changes are documentation only.

## Required automated acceptance tests before activation

- Tenant routing resolves only an active authenticated membership and prevents cross-tenant reads/writes.
- Control D1 and each tenant D1 have distinct IDs; a binding/database cannot be assigned twice.
- New store/product/POS/purchase/receipt/count writes are scoped to the active tenant.
- Each business source event produces at most one draft under retry/concurrent delivery.
- Draft validates account existence/postability, journal, open fiscal period, centime integer amounts, and debit=credit.
- Queue consumer never posts. Only authorized human action posts; posted entries are immutable and corrected by reversal.
- CUMP count/receipt/sale movement and stock-to-3111 tests cover rounding and exception tolerance.
- Monthly fixture reconciles sales tenders, card fees/VAT, purchase receipts/invoices, stock and CGNC ledger/grand livre totals.
- Import conversion preserves exact money/quantity and writes rejected-row reports.
- Recovery rehearsal verifies restore and forward-fix.

## Not proven

No Enterprise exports were available; no historical reconciliation, production tenant isolation, D1 backup restoration, one-month accounting proof, cloud deployment or acceptance by a Moroccan accountant has been performed.
