export type CashDepositReview = {
  status: "ready_for_review" | "exception";
  registerClosingCentimes: number;
  countedCashCentimes: number;
  depositCentimes: number;
  registerVarianceCentimes: number;
  depositVarianceCentimes: number;
  reasons: string[];
};

/** Compare the register's expected/count cash with a deposit; never posts. */
export function reviewCashDeposit(input: {
  registerClosingCentimes: number;
  countedCashCentimes: number;
  depositCentimes: number;
  toleranceCentimes?: number;
}): CashDepositReview {
  const vals = [input.registerClosingCentimes, input.countedCashCentimes, input.depositCentimes, input.toleranceCentimes ?? 0];
  if (vals.some((n) => !Number.isSafeInteger(n))) throw new Error("Cash amounts and tolerance must be integer centimes.");
  const tolerance = input.toleranceCentimes ?? 0;
  if (tolerance < 0) throw new Error("Tolerance cannot be negative.");
  const registerVarianceCentimes = input.countedCashCentimes - input.registerClosingCentimes;
  const depositVarianceCentimes = input.depositCentimes - input.countedCashCentimes;
  const ready = Math.abs(registerVarianceCentimes) <= tolerance && Math.abs(depositVarianceCentimes) <= tolerance;
  return {
    status: ready ? "ready_for_review" : "exception",
    registerClosingCentimes: input.registerClosingCentimes,
    countedCashCentimes: input.countedCashCentimes,
    depositCentimes: input.depositCentimes,
    registerVarianceCentimes,
    depositVarianceCentimes,
    reasons: ready ? ["Register count and deposit are within tolerance", "Human confirmation required"] : ["Register shortage or deposit difference requires review"],
  };
}
