# Schema comparison matrix

| Concept | Kessef D1 | Enterprise archive | Architecture decision |
|---|---|---|---|
| Tenant identity | `organizations` in control DB; tenant DB selected by binding | `tenants` and `tenant_id` columns | Kessef control plane owns identity/routing. Remove cross-database tenant FKs in any import mapping. |
| Users/auth | `users`, `memberships`, `sessions` in control migration | `users` tied to `tenants`; separate Nest/Vue auth | Kessef only for live identities. |
| Accounts | `accounts(code)` and CGNC fields | `accounts(id, code, name, type, tenant_id)` | Kessef schema/CGNC code authority. Preserve Enterprise account ID only as staging cross-reference. |
| Journals | `journals` registry | Implicit entry number/date; `journal_entries` | Kessef journal registry and sequence authority. |
| Periods | `fiscal_years` with open/closing/closed | No matching fiscal-year registry in initial schema | Kessef periods; Enterprise records need date-to-period validation. |
| Entry header/lines | `journal_entries` + `entry_lines`, cents, status, piece number, audit | `journal_entries` + `journal_lines`, DECIMAL amounts; line lacks tenant FK | Do not copy SQL. Convert amounts exactly to centimes only after precision validation; resolve account by code and tenant. |
| Invoice | Kessef header/items, money centimes and existing lifecycle | `invoices` with decimal HT/VAT/TTC and status | Reuse Kessef customer invoice model. Historical mapping requires document IDs, VAT and lifecycle review. |
| Product | Kessef SKU/barcode, VAT-rate FK, integer prices and stock milli-units | Product code/name, DECIMAL price, string VAT | Port product fields/workflows; map VAT rate against Kessef active tenant rates. |
| Stock | Kessef warehouses/movements/counts and commerce receiving tables | `warehouses`, `stock_movements`, `stock_levels` | Kessef CUMP/stock model is the single source after migration. Enterprise stock levels are opening/reconciliation inputs only. |
| POS | Kessef stores/registers/closings/tenders | `pos_sessions`, `pos_sales`; Nest POS service | Port operational concepts. Kessef tables need line-level sales/session lifecycle before full parity. |
| VAT | Kessef rate and declarations in tenant schema | `vat_declarations` | Keep Moroccan Kessef configuration; accountant verifies rate/period mappings. |
| Audit/outbox | Kessef audit structures; durable general integration inbox/outbox incomplete | Supabase outbox migration and triggers | Design new tenant outbox/inbox in Kessef migrations; do not import PostgreSQL RLS/functions verbatim. |

Sources: Kessef `packages/db/migrations/{control,tenant}/*.sql`; Enterprise `supabase/migrations/001_initial_schema/001_initial_schema.sql` inside the supplied ZIP. This is a structural comparison, not a data comparison.
