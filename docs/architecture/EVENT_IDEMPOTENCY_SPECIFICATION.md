# Event idempotency specification

## Event envelope

```json
{
  "eventId": "stable-uuid",
  "tenantOrgId": "org-id",
  "sourceSystem": "kessef-commerce",
  "sourceType": "pos.z_closed",
  "sourceId": "register-id:z-number:business-date",
  "schemaVersion": 1,
  "occurredAt": "2026-12-22T12:00:00.000Z",
  "payloadHash": "sha256-hex",
  "payload": {}
}
```

## Processing rules

1. Persist domain record and a unique outbox row in the same tenant D1 batch.
2. Queue the event ID, not the full financial payload; consumer resolves tenant through trusted routing and reloads data.
3. Claim inbox event by unique `(source_type, source_id)` and verify payload hash.
4. Resolve configured CGNC posting rule and accounts. If not configured, record an actionable exception and create no journal entry.
5. Call the shared ledger draft service with stable source identity. Unique source-to-entry mapping prevents duplicate drafts after retries.
6. Commit the draft link and processed status; acknowledge Queue only after durable success. Retry transient failures; dead-letter permanent schema/config conflicts with diagnostics and tenant ID.
7. Post only through a human-authorized Kessef ledger action. Queue consumers never post.

## State model

`pending -> processing -> draft_created -> posted` with `retryable_failure`, `needs_review`, `conflict`, and `reversed` branches. State transitions are audited and monotonic except explicit correction workflows. Current repo has Queue consumers for EDI/import and POS close request-level idempotency; the general outbox/inbox contract above is not yet implemented.
