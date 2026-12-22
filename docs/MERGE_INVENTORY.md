# Enterprise merge inventory

Reviewed source: `KESSEF-Enterprise-v1.1.3-main` from the Drive archive linked in the project brief. It is kept outside this repository; no source secrets or infrastructure files were copied.

## Module decisions

| Enterprise module | Decision | Destination / reason |
|---|---|---|
| API gateway, middleware and NestJS backend | DROP | Duplicate Node/Nest/Express API. Kessef's Hono Worker is the only API and auth boundary. |
| Accounting, fiscal, auth | KEEP-KESSEF | Kessef already has the CGNC ledger, reports, invoices, payroll, EDI, SIMPL and session/membership routes. Enterprise endpoint implementations are scaffolding and must not replace the tested Kessef rules. |
| Inventory and WMS | PORT | Product, warehouse, movement, count and valuation concepts map to tenant D1, `ma-cgnc` inventory and the commerce API. Existing SQL tables were brought into tenant migrations. |
| POS, PCM, offline POS | PORT | Keep business workflows and offline event formats after review; use Kessef import engine + Queues and draft journal entries. Do not bring a second Vue POS as a separate deployable. |
| Branch and franchise portals, admin dashboard | MERGE | Rebuild useful screens in the existing React app and enforce company membership in the Worker. Do not copy the duplicate Vue apps. |
| FAE / fixed assets | PORT | Fixed asset and depreciation tables are in the tenant migration; reuse Kessef's tested CGNC depreciation engine. |
| AI operational brain | MERGE | Replace provider-specific model/forecast scaffolding with optional Workers AI + Vectorize suggestions. AI cannot set amounts, post journals or approve matching. |
| Kafka event package and consumers | MERGE | Cloudflare Queues are the event transport; events need stable source IDs and idempotent consumers. |
| Supabase schema, RLS, functions and edge functions | DROP | PostgreSQL syntax and RLS do not deploy to D1. Company isolation is one tenant D1 per company, selected only after control-plane membership validation. |
| Qdrant/vector service, Docker, Kubernetes, Prometheus/Grafana | DROP | Not in the target Cloudflare runtime. Vectorize is optional; Workers observability replaces the bundled stack. |
| Stock valuation engine | PORT | Review formulas and adapt to integer milli-units/centimes; don't keep a second inventory calculator beside `packages/ma-cgnc`. |
| Shared types / Maroc accounting package | MERGE | Reuse existing `ma-cgnc`, `ma-edi`, `ma-payroll`, `ledger-engine` and `db` packages. Resolve account/VAT rules there rather than retaining parallel package trees. |

## Data and endpoint inventory

Enterprise Supabase migration tables include `tenants`, `users`, `branches`, `warehouses`, `products`, `accounts`, `journal_entries`, `invoices`, `stock_movements`, `stock_levels`, `pos_sessions`, `pos_sales`, and `vat_declarations`, plus `outbox`. Enterprise also has partitioned journal/invoice/stock/POS tables, RLS policies and trigger functions. Those PostgreSQL-specific implementations are not portable as-is. Kessef already has users, organizations, memberships, sessions, fiscal years, journals, accounts, tiers, entries, invoices, bank statements, VAT/payroll declarations and audit structures. The new tenant migrations add the missing Kessef-side tax, customer, stock, asset, cash, store/register, POS closing/tender, purchasing, counter and reconciliation structures.

The API gateway exposes auth login/refresh/me/logout; accounting accounts/journal entries/trial balance/balance sheet/income statement; fiscal years/invoices/validation/VAT and IS declarations/TPI status; inventory warehouses/products/stock/movements/transfers/valuation; POS orders/sessions; WMS and PCM; FAE; and AI model/forecast actions. Kessef equivalents already cover auth, accounts, journals, entries, reports, invoices, payroll, EDI, imports and bank statements. Commerce-specific routes/UI and user-approved POS/stock/purchasing flows remain to be implemented against the new schema; this inventory does not claim those APIs exist yet.

## Conflicts and migration decisions

- **Money:** Enterprise contains PostgreSQL/JavaScript numeric values and generic amounts. Kessef persists integer centimes. Ported monetary fields must be integer centimes, never floating MAD.
- **Quantity:** Enterprise stock quantity fields are decimal-style. Kessef tenant stock uses integer milli-units (1 unit = 1000).
- **Tenant key:** Enterprise uses `tenant_id` and several branch/franchise keys; Kessef uses the authenticated organization membership to route to a company D1. The tenant DB must not reference control DB organizations. The 0003 migration therefore retains `org_id` as data where existing screens expect it, but removes organization foreign keys; per-company uniqueness is reviewed in future schema/API work.
- **VAT:** Kessef's 2026 table uses basis points and effective dates. Enterprise tax/TPI rules are not authoritative. Rates and filing behavior must be confirmed with the fiduciaire before use.
- **Account codes:** Enterprise's PCG labels and sample mappings are not assumed to be CGNC mappings. `docs/ACCOUNT_MAPPING.md` records provisional examples and requires accountant confirmation.
- **Posting:** Enterprise endpoints can directly mutate operational records. Kessef policy is immutable posted entries; operational events create drafts and require explicit review/posting.
- **Deployment:** Existing databases already have setup SQL applied. Tenant migrations use idempotent DDL where possible. Production migration is intentionally a manual deployment step after a backup and local copy validation; no remote database or deployment was run for this merge.

## Remaining implementation boundary

The database foundation includes the modules above. The shared reconciliation engine now owns bank suggestions plus deterministic card-settlement, cash-deposit, three-way-purchase and stock-to-books review functions. The API includes store, register, product, stock-list and idempotent POS Z-close endpoints. Lettrage uses an atomic counter, and D1 triggers reject half-applied one-to-one matches. These rule functions are foundations, not end-to-end screens: card/cash/purchase review persistence, stock-close UI and DRAFT journal generation still need completing. Vectorize is bound but semantic embedding/index consumers are not implemented. Do not describe these remaining flows as production-ready.
