/**
 * Lettrage (lettering / reconciliation matching):
 * pair a debit line with a credit line of the same amount on the same
 * reconcilable account + same tiers (client/fournisseur), and stamp both
 * with a shared lettrage code ("L2026-0001"). Classic Moroccan practice
 * for accounts 3421 (clients) and 4411 (fournisseurs).
 */

export type LetrableLine = {
  id: string;
  accountCode: string;
  tiersId: string | null;
  debitCentimes: number;
  creditCentimes: number;
  lettrageCode?: string | null;
};

export function normalizeKey(line: LetrableLine): string {
  const amount = line.debitCentimes > 0 ? line.debitCentimes : line.creditCentimes;
  return `${line.accountCode}|${line.tiersId ?? ""}|${amount}`;
}

/** Find unmatched debit/credit pairs of equal amount sharing account + tiers. */
export function findLettragePairs(lines: readonly LetrableLine[]): Array<{ debitId: string; creditId: string; amountCentimes: number }> {
  const openDebits = new Map<string, LetrableLine[]>();
  const pairs: Array<{ debitId: string; creditId: string; amountCentimes: number }> = [];

  for (const line of lines) {
    if (line.lettrageCode) continue; // already lettered
    if (line.debitCentimes > 0 && line.creditCentimes === 0) {
      const key = normalizeKey(line);
      const bucket = openDebits.get(key) ?? [];
      bucket.push(line);
      openDebits.set(key, bucket);
    }
  }
  for (const line of lines) {
    if (line.lettrageCode || line.creditCentimes <= 0 || line.debitCentimes !== 0) continue;
    const bucket = openDebits.get(normalizeKey(line));
    const candidate = bucket?.shift();
    if (candidate) {
      pairs.push({ debitId: candidate.id, creditId: line.id, amountCentimes: line.creditCentimes });
    }
  }
  return pairs;
}

export function formatLettrageCode(year: number, seq: number): string {
  return `L${year}-${String(seq).padStart(4, "0")}`;
}

/** Amount still open (non-lettered) per tiers on a reconcilable account. */
export function openItemsByTiers(lines: readonly LetrableLine[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const line of lines) {
    if (line.lettrageCode) continue;
    const key = `${line.accountCode}|${line.tiersId ?? ""}`;
    totals.set(key, (totals.get(key) ?? 0) + line.debitCentimes - line.creditCentimes);
  }
  return totals;
}
