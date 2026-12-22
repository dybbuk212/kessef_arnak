# Operational / accounting synchronization specification

## Direction

The tenant D1 is the shared transactional store. POS, purchase, inventory and accounting workflows write operational facts and their integration event/outbox record atomically where supported. A Worker Queue message wakes processing; it is delivery, not the system of record. The consumer reads the tenant event, creates or finds one Kessef draft, then marks event state and links the accounting entry.

Accounting status flows back to operational projections by the Kessef `entry_id` and status: draft, posted or reversed. Operational screens show these statuses from the authoritative entry/link; they must not maintain a separate boolean meaning “accounted”. A reversed entry changes the linked projection and requires a new reviewed correction event.

## Required identifiers

Every source event carries `tenantOrgId`, `sourceSystem`, `sourceType`, `sourceId`, `eventId`, `schemaVersion`, `occurredAt`, and a stable payload hash. Amounts are integer centimes; quantities are integer milli-units. Source keys are unique within a tenant and source type. IDs are never regenerated on retry.

## Conflict behavior

Same event ID + same payload hash: return prior outcome. Same ID + different hash: quarantine as conflict. Source edit before posting: update/rebuild draft under audited workflow. Posted accounting values are not overwritten; record a reversal and replacement. Queue retries cannot create a second journal entry.

## Boundary

Bidirectional status synchronization is a target contract, not a currently complete workflow. The repository currently has idempotent POS close intake, but no complete event outbox/inbox + draft-link implementation. No historical synchronization has run.
