export { formatCentimesToMad, parseMadToCentimes, centimesToDecimal } from "@kessef/ledger-engine";

export function formatMadInt(centimes: number): string {
  const sign = centimes < 0 ? "-" : "";
  const abs = Math.abs(centimes);
  const whole = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${sign}${whole}`;
}
