export type CardSettlementInput = {
  ticketAmountsCentimes: readonly number[];
  commissionCentimes: number;
  commissionVatCentimes: number;
  bankAmountCentimes: number;
  toleranceCentimes?: number;
};

export type SettlementReview = {
  status: "ready_for_review" | "exception";
  grossCentimes: number;
  commissionCentimes: number;
  commissionVatCentimes: number;
  expectedNetCentimes: number;
  bankAmountCentimes: number;
  differenceCentimes: number;
  reasons: string[];
};

const safeCentimes = (label: string, value: number): void => {
  if (!Number.isSafeInteger(value)) throw new Error(`${label} must be safe integer centimes.`);
};

/**
 * Reconcile many card tenders to one acquirer bank settlement. This only
 * prepares a review result; it never confirms a match or posts accounting.
 */
export function reviewCardSettlement(input: CardSettlementInput): SettlementReview {
  for (const amount of input.ticketAmountsCentimes) safeCentimes("ticket amount", amount);
  safeCentimes("commission", input.commissionCentimes);
  safeCentimes("commission VAT", input.commissionVatCentimes);
  safeCentimes("bank amount", input.bankAmountCentimes);
  const tolerance = input.toleranceCentimes ?? 0;
  safeCentimes("tolerance", tolerance);
  if (input.commissionCentimes < 0 || input.commissionVatCentimes < 0 || tolerance < 0) {
    throw new Error("Fees and tolerance cannot be negative.");
  }
  const grossCentimes = input.ticketAmountsCentimes.reduce((sum, n) => sum + n, 0);
  safeCentimes("gross", grossCentimes);
  const expectedNetCentimes = grossCentimes - input.commissionCentimes - input.commissionVatCentimes;
  safeCentimes("expected net", expectedNetCentimes);
  const differenceCentimes = input.bankAmountCentimes - expectedNetCentimes;
  const ready = Math.abs(differenceCentimes) <= tolerance;
  return {
    status: ready ? "ready_for_review" : "exception",
    grossCentimes,
    commissionCentimes: input.commissionCentimes,
    commissionVatCentimes: input.commissionVatCentimes,
    expectedNetCentimes,
    bankAmountCentimes: input.bankAmountCentimes,
    differenceCentimes,
    reasons: ready ? ["Settlement net equals tickets less documented fees and VAT", "Human confirmation required"] : ["Bank amount differs from expected settlement net"],
  };
}
