# Provisional hypermarket accounting mappings

These examples are starting points only. A Moroccan chartered accountant must confirm the exact CGNC subaccounts, VAT treatment, period-end treatment and posting dates for each company before enabling automatic draft creation.

| Event | Provisional debit | Provisional credit | Review points |
|---|---|---|---|
| POS daily Z close | 5161 cash; 5115 card/acquirer receivable; 3421 customer receivable | 7111 sales; 4455 collected VAT | Tender totals, returns, discounts, rounding and VAT breakdown must balance the Z report. |
| Card acquirer settlement | 5141 bank; 6147 bank/acquirer fee; 34552 deductible VAT on fee | 5115 card/acquirer receivable | Settlement batch may cover many tickets; use actual fee invoice and bank amount. |
| Cash deposit | 5141 bank after deposit | 5161 cash in transit/register | Track the register closing and deposit slip; shortages remain exceptions pending review. |
| Supplier invoice | 6111 purchases; 34552 deductible VAT | 4411 supplier payable | Match order, receipt and invoice; account and deductible VAT depend on goods and regime. |
| Inventory count adjustment | 3111 stock or 6114 stock variation | 6114 stock variation or 3111 stock | Direction and period-end policy must be configured by the accountant. |

All values are stored and compared in integer centimes. Generated journal entries start as drafts. Matching suggestions, including semantic/vector suggestions, do not post entries or decide amounts. Posted entries are corrected by reversal.
