export type StockOpening = {
  productId: string;
  warehouseId: string;
  quantityMilli: number;
  cumpCentimesPerUnit: number;
  ledgerValueCentimes: number;
};

export type StockMovement = {
  productId: string;
  warehouseId: string;
  quantityMilli: number;
  valueCentimes: number;
  ledgerDeltaCentimes?: number;
  sourceId: string;
  journalLineId?: string | null;
};

export type PhysicalCount = {
  productId: string;
  warehouseId: string;
  quantityMilli: number;
};

export type StockBookLine = {
  productId: string;
  warehouseId: string;
  theoreticalQuantityMilli: number;
  physicalQuantityMilli: number | null;
  quantityDifferenceMilli: number | null;
  theoreticalValueCentimes: number;
  physicalValueCentimes: number | null;
  physicalValueDifferenceCentimes: number | null;
  ledgerValueCentimes: number;
  valueDifferenceCentimes: number;
  missingJournalSourceIds: string[];
  status: "ready_for_review" | "exception";
  reasons: string[];
};

const keyOf = (x: { productId: string; warehouseId: string }) => `${x.productId}\u0000${x.warehouseId}`;
const safe = (n: number) => Number.isSafeInteger(n);
const roundMilli = (milli: number, centsPerUnit: number) => {
  if (!safe(milli) || !safe(centsPerUnit)) throw new Error("Stock quantities and values must be safe integers.");
  const amount = BigInt(milli) * BigInt(centsPerUnit);
  const rounded = amount >= 0n ? (amount + 500n) / 1000n : -((-amount + 500n) / 1000n);
  const value = Number(rounded);
  if (!Number.isSafeInteger(value)) throw new Error("Stock valuation exceeds safe integer centimes.");
  return value;
};

const currentCump = (valueCentimes: number, quantityMilli: number) => {
  if (quantityMilli <= 0) return 0;
  const scaled = BigInt(valueCentimes) * 1000n;
  const quantity = BigInt(quantityMilli);
  const rounded = scaled >= 0n ? (scaled + quantity / 2n) / quantity : -((-scaled + quantity / 2n) / quantity);
  const result = Number(rounded);
  if (!Number.isSafeInteger(result)) throw new Error("Current CUMP exceeds safe integer centimes per unit.");
  return result;
};

/**
 * Reconcile theoretical stock, physical count and 3111 book value. Missing
 * journal links and unexplained differences are returned for review; this
 * function never generates or posts an adjustment entry.
 */
export function reconcileStockToBooks(input: {
  opening: readonly StockOpening[];
  movements: readonly StockMovement[];
  counts: readonly PhysicalCount[];
  bookBalances?: readonly { productId: string; warehouseId: string; ledgerValueCentimes: number }[];
  valueToleranceCentimes?: number;
  quantityToleranceMilli?: number;
}): StockBookLine[] {
  const tolerance = input.valueToleranceCentimes ?? 0;
  if (!safe(tolerance) || tolerance < 0) throw new Error("Stock value tolerance must be non-negative integer centimes.");
  const qtyTolerance = input.quantityToleranceMilli ?? 0;
  if (!safe(qtyTolerance) || qtyTolerance < 0) throw new Error("Stock quantity tolerance must be non-negative milli-units.");
  const keys = new Set<string>();
  for (const x of input.opening) keys.add(keyOf(x));
  for (const x of input.movements) keys.add(keyOf(x));
  for (const x of input.counts) keys.add(keyOf(x));
  for (const x of input.bookBalances ?? []) keys.add(keyOf(x));
  const results: StockBookLine[] = [];
  for (const key of keys) {
    const opening = input.opening.find((x) => keyOf(x) === key);
    const movements = input.movements.filter((x) => keyOf(x) === key);
    const count = input.counts.find((x) => keyOf(x) === key);
    const book = input.bookBalances?.find((x) => keyOf(x) === key);
    const sample = opening ?? movements[0] ?? count ?? book!;
    const quantities = [opening?.quantityMilli ?? 0, opening?.cumpCentimesPerUnit ?? 0, opening?.ledgerValueCentimes ?? 0,
      book?.ledgerValueCentimes ?? 0, ...movements.flatMap((x) => [x.quantityMilli, x.valueCentimes, x.ledgerDeltaCentimes ?? 0]), ...(count ? [count.quantityMilli] : [])];
    if (quantities.some((n) => !safe(n))) throw new Error("Stock quantities and values must be safe integers.");
    const theoreticalQuantityMilli = (opening?.quantityMilli ?? 0) + movements.reduce((s, m) => s + m.quantityMilli, 0);
    const theoreticalValueCentimes = roundMilli(opening?.quantityMilli ?? 0, opening?.cumpCentimesPerUnit ?? 0)
      + movements.reduce((s, m) => s + m.valueCentimes, 0);
    const ledgerValueCentimes = book?.ledgerValueCentimes ?? (opening?.ledgerValueCentimes ?? 0)
      + movements.reduce((s, m) => s + (m.ledgerDeltaCentimes ?? 0), 0);
    const physicalQuantityMilli = count?.quantityMilli ?? null;
    const physicalValueCentimes = physicalQuantityMilli === null ? null
      : roundMilli(physicalQuantityMilli, currentCump(theoreticalValueCentimes, theoreticalQuantityMilli));
    const quantityDifferenceMilli = physicalQuantityMilli === null ? null : physicalQuantityMilli - theoreticalQuantityMilli;
    const valueDifferenceCentimes = ledgerValueCentimes - theoreticalValueCentimes;
    const physicalValueDifferenceCentimes = physicalValueCentimes === null ? null : physicalValueCentimes - theoreticalValueCentimes;
    const missingJournalSourceIds = movements.filter((m) => !m.journalLineId).map((m) => m.sourceId);
    const reasons: string[] = [];
    if (physicalQuantityMilli === null) reasons.push("Validated physical count is missing");
    else if (Math.abs(quantityDifferenceMilli!) > qtyTolerance) reasons.push("Physical quantity differs from theoretical stock");
    if (Math.abs(valueDifferenceCentimes) > tolerance) reasons.push("Stock valuation differs from the 3111 book balance");
    if (physicalValueDifferenceCentimes !== null && Math.abs(physicalValueDifferenceCentimes) > tolerance)
      reasons.push("Physical stock value differs from theoretical stock value");
    if (missingJournalSourceIds.length) reasons.push("One or more stock movements have no linked journal line");
    results.push({
      productId: sample.productId,
      warehouseId: sample.warehouseId,
      theoreticalQuantityMilli,
      physicalQuantityMilli,
      quantityDifferenceMilli,
      theoreticalValueCentimes,
      physicalValueCentimes,
      physicalValueDifferenceCentimes,
      ledgerValueCentimes,
      valueDifferenceCentimes,
      missingJournalSourceIds,
      status: reasons.length ? "exception" : "ready_for_review",
      reasons,
    });
  }
  return results;
}
