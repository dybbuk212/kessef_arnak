# Morocco / CGNC compliance map

| Topic | Kessef authority | Enterprise handling | Validation still required |
|---|---|---|---|
| Chart of accounts | `packages/ma-cgnc/src/accounts-seed.ts`, tenant `accounts` | Enterprise account model is generic PCG and UUID keyed | Company-specific CGNC subaccounts and direct-posting flags with fiduciaire |
| Journals / fiscal year | Tenant `journals`, `fiscal_years`; ledger engine numbering | Enterprise entry has date/number but no equivalent Kessef period authority | Year-end numbering and period-close behavior |
| Money | Integer centimes in Kessef D1/API | Enterprise initial schema uses decimal amounts | Conversion precision and source currency for each historical record |
| Quantity / inventory valuation | Kessef stock uses milli-units; `ma-cgnc` inventory + reconciliation CUMP review | Enterprise DECIMAL stock/levels | CUMP rules, returns, wastage, landed costs and opening valuation policy |
| VAT | Kessef tenant `vat_rates`, `ma-cgnc` and declarations | Enterprise generic `vat_rate` and declaration rows | Effective rates, recoverability, invoice evidence and filing periods |
| Tax identifiers | `ma-cgnc` ICE/IF validations | Archive fields vary by module | Validate all historical ICE/IF and company identity |
| Sales/purchases posting | Provisional examples in `docs/ACCOUNT_MAPPING.md` | Enterprise doesn't provide a validated CGNC posting engine | Account mappings, VAT treatment, timing and analytic requirements must be approved by accountant |
| Payroll | `ma-payroll` and Kessef payroll routes | Enterprise payroll concepts are not authoritative | Current CNSS/AMO/IR calculations and postings with Moroccan specialist |
| E-invoicing/filings | Kessef EDI/CGNC packages | Archive integrations are provider-specific | Applicable official specifications and filing requirements at release |

This map documents software ownership, not a legal or accounting certification. Provisional mappings are not ready for automatic production posting.
