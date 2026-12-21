/**
 * Keyboard-first helpers extracted from compta.libremen.com's journal workflow:
 *  - JJMM (day+month) date completion,
 *  - Spacebar = auto piece number / repeat previous label.
 * The UI layer (JournalGrid) only wires key events to these pure functions,
 * which makes the workflow unit-testable without a DOM.
 */

/** "2112" + fiscalYear 2026 -> "2026-12-21". Returns null if invalid / incomplete. */
export function completeJjmmDate(raw: string, fiscalYear: number): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length !== 4) return null;
  const day = Number(digits.slice(0, 2));
  const month = Number(digits.slice(2, 4));
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const candidate = new Date(Date.UTC(fiscalYear, month - 1, day));
  if (
    candidate.getUTCFullYear() !== fiscalYear ||
    candidate.getUTCMonth() !== month - 1 ||
    candidate.getUTCDate() !== day
  ) {
    return null; // e.g. 3102 (31 Feb) rolls over — reject it
  }
  return `${fiscalYear}-${pad2(month)}-${pad2(day)}`;
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y!, m! - 1, d!));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m! - 1 && date.getUTCDate() === d;
}

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Spacebar on an empty "N° Pièce" field: tells the caller to leave
 * pieceNumber undefined so the server assigns journal.nextPieceSeq atomically
 * inside the same D1 batch. The preview string is only for display.
 */
export function shouldAutoPieceNumber(currentValue: string, pressedKey: string): boolean {
  return pressedKey === " " && currentValue.trim() === "";
}

/**
 * Spacebar on an empty "Libellé" field copies the previous line's label
 * (Libremen habit: most lines of an entry share the same wording).
 * Returns the label to use, or null when the shortcut does not apply.
 */
export function repeatedLabel(
  pressedKey: string,
  currentLabel: string,
  previousLabel: string | undefined,
): string | null {
  if (pressedKey !== " " || currentLabel !== "") return null;
  return previousLabel && previousLabel.trim() !== "" ? previousLabel : null;
}

/** Parse an ISO date range code used by EDI/reporting: "2026", "2026-12", "2026-Q4". */
export function resolvePeriodRange(periodCode: string): {
  startDate: string;
  endDate: string;
  exercice: string;
  periode: string;
} {
  if (/^\d{4}$/.test(periodCode)) {
    return { startDate: `${periodCode}-01-01`, endDate: `${periodCode}-12-31`, exercice: periodCode, periode: "12" };
  }
  const quarter = periodCode.match(/^(\d{4})-Q([1-4])$/);
  if (quarter) {
    const year = quarter[1]!;
    const q = Number(quarter[2]);
    const startMonth = (q - 1) * 3 + 1;
    const endMonth = q * 3;
    const endDay = new Date(Date.UTC(Number(year), endMonth, 0)).getUTCDate();
    return {
      startDate: `${year}-${pad2(startMonth)}-01`,
      endDate: `${year}-${pad2(endMonth)}-${pad2(endDay)}`,
      exercice: year,
      periode: `T${q}`,
    };
  }
  const month = periodCode.match(/^(\d{4})-(\d{2})$/);
  if (month) {
    const year = month[1]!;
    const m = Number(month[2]);
    if (m < 1 || m > 12) throw new Error(`Invalid month in periodCode "${periodCode}".`);
    const endDay = new Date(Date.UTC(Number(year), m, 0)).getUTCDate();
    return {
      startDate: `${year}-${month[2]}-01`,
      endDate: `${year}-${month[2]}-${pad2(endDay)}`,
      exercice: year,
      periode: month[2]!,
    };
  }
  throw new Error(`Unsupported periodCode "${periodCode}" (expected YYYY, YYYY-MM or YYYY-Qn).`);
}
