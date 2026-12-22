# Target monorepo tree

This tree describes the target integrated shape. `existing` means present now; `planned` means it must not be read as implemented. There is one deployable Worker and one React app. Commerce modules use the same tenant D1 and ledger package as accounting.

```text
kessef_arnak/
├── .github/workflows/{ci.yml,deploy.yml}                         existing
├── apps/
│   ├── api/                                                       existing single Worker
│   │   └── src/{index.ts,env.ts,middleware/,routes/,queues/,cron/}
│   │       routes/{auth,orgs,accounts,journals,entries,exercices,
│   │       reports,treasury,invoices,payroll,edi,imports,bank}.ts existing
│   │       routes/{stores,products,pos,purchases,stock,reconciliation}.ts planned
│   └── web/                                                       existing single React app
│       └── src/{components,lib,pages}
│           pages/{accounting existing,CommercePage.tsx existing,
│           StoresPage,ProductsPage,PosClosingPage,PurchasesPage,
│           StockPage,ReconciliationPage}.tsx planned
├── packages/
│   ├── db/{src/control,src/tenant,migrations/control,migrations/tenant} existing
│   ├── ledger-engine/                                             existing authoritative ledger rules
│   ├── ma-cgnc/                                                   existing CGNC rules
│   ├── reconciliation/                                            existing shared matching rules
│   ├── import-engine/                                             existing; commerce adapters planned
│   ├── commerce/                                                  planned shared operational/posting contracts
│   ├── ma-edi/ ma-payroll/ ui/                                    existing
├── scripts/{provision-tenant-d1.ts,migrate-tenants.ts}            existing; safety redesign planned
├── docs/architecture/                                             Phase 0 evidence/decisions
├── docs/{ACCOUNT_MAPPING.md,MERGE_INVENTORY.md,STATUS.md}          existing
└── README.md / package.json / pnpm-workspace.yaml / turbo.json     existing
```

The `commerce` package is a planned home only if shared pure business/posting-rule code cannot live cleanly in current packages. It must not be introduced as a second ledger. Avoid creating route/page placeholders that suggest unimplemented workflows are complete.
