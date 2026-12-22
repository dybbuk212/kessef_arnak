# Duplicate financial records report

## Result

**Not measurable from supplied material.** The repository contains schemas and code, and the Enterprise ZIP contains migration/source files, but neither source tenant database contents nor an Enterprise financial export was supplied. No production or remote D1 queries were run. Therefore this report does not claim zero duplicates, list counts, or classify any historical entries.

## Known structural overlap

Enterprise's initial schema has `accounts`, `journal_entries`, `journal_lines`, `invoices`, and `vat_declarations`. Kessef has `accounts`, `journal_entries`, `entry_lines`, invoice tables, and VAT declarations in tenant migrations. Structural overlap means an import would create duplication risk; it does not prove corresponding rows exist.

## Required evidence for a later reconciliation

Provide read-only exports from both source systems, with tenant identity, stable external IDs, entry/date/journal/piece identifiers, line account codes, signed amounts, currency, posting status, source document references, and hashes where available. Redact credentials and personal information that is not required for matching.

The rehearsal must classify each Enterprise financial source record as `imported`, `already present`, `merged`, `rejected`, or `requires accountant review`. Exact and near-match candidates must be retained with reasons. No production import can be inferred from this source audit.
