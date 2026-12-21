/**
 * Exact MAD money helpers.
 * Every amount is stored as an integer number of centimes (100 = 1.00 MAD).
 * Never use floating point for money: 0.1 + 0.2 !== 0.3 in IEEE754,
 * but 10 + 20 === 30 in centimes, always.
 */

export type MoneyLine = {
  debitCentimes: number;
  creditCentimes: number;
};

export function assertCentimes(value: number, field = "amount"): void {
  if (!Number.isSafeInteger(value)) {
    throw new TypeError(`${field} must be a safe integer number of centimes, got ${value}`);
  }
}

export function totalDebit(lines: readonly MoneyLine[]): number {
  return lines.reduce((s, l) => s + l.debitCentimes, 0);
}

export function totalCredit(lines: readonly MoneyLine[]): number {
  return lines.reduce((s, l) => s + l.creditCentimes, 0);
}

export function balanceDifference(lines: readonly MoneyLine[]): number {
  return totalDebit(lines) - totalCredit(lines);
}

export function isBalanced(lines: readonly MoneyLine[]): boolean {
  return lines.length >= 2 && totalDebit(lines) > 0 && balanceDifference(lines) === 0;
}

/** Remaining amount needed on `side` to balance the entry. 0 if already balanced / wrong side. */
export function neededToBalance(lines: readonly MoneyLine[], side: "debit" | "credit"): number {
  const diff = balanceDifference(lines);
  if (side === "debit") return diff < 0 ? -diff : 0;
  return diff > 0 ? diff : 0;
}

/**
 * Parse a user-typed MAD string ("1 200,50", "1200.5", "1200") into centimes.
 * Returns NaN for anything that is not a plain non-negative decimal with <= 2 decimals.
 * Comma is accepted as decimal separator (French keyboard habit).
 */
export function parseMadToCentimes(raw: string): number {
  const normalized = raw.trim().replace(/\s+/g, "").replace(",", ".");
  if (!normalized) return 0;
  if (/^\d+(\.\d{0,2})?$/.test(normalized) === false) return NaN;
  const [whole, frac = ""] = normalized.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

/** "1 200,50" — French grouping with a plain space, comma decimal. */
export function formatCentimesToMad(centimes: number): string {
  assertCentimes(centimes);
  const sign = centimes < 0 ? "-" : "";
  const abs = Math.abs(centimes);
  const whole = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  const frac = String(abs % 100).padStart(2, "0");
  return `${sign}${whole},${frac}`;
}

/** "1200.50" — machine format for XML (DGI), no grouping, dot decimal. */
export function centimesToDecimal(centimes: number): string {
  assertCentimes(centimes);
  const sign = centimes < 0 ? "-" : "";
  const abs = Math.abs(centimes);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/** Signed balance of an account: positive = debit balance, negative = credit balance. */
export function signedBalance(lines: readonly MoneyLine[]): number {
  return totalDebit(lines) - totalCredit(lines);
}
