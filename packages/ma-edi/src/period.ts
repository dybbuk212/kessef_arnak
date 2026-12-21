/**
 * Period codes shared with reporting/EDI: "2026" (year), "2026-12" (month),
 * "2026-Q4" (quarter). Duplicated from ledger-engine's date-shortcuts on
 * purpose: ma-edi stays free of cross-package source imports (rootDir-safe),
 * and the function is pure/trivial. Keep both copies in sync — tests cover both.
 */
export function resolvePeriodRange(periodCode: string): {
  startDate: string;
  endDate: string;
  exercice: string;
  periode: string;
} {
  const pad2 = (n: number) => String(n).padStart(2, "0");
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

export type PeriodRange = ReturnType<typeof resolvePeriodRange>;
