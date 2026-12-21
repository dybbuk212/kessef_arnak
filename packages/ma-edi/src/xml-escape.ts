export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Integer centimes -> "1200.50" (dot decimal, no grouping). Throws on non-integer. */
export function centimesToDecimal(centimes: number): string {
  if (!Number.isSafeInteger(centimes)) throw new TypeError(`Expected integer centimes, got ${centimes}`);
  const sign = centimes < 0 ? "-" : "";
  const abs = Math.abs(centimes);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}
