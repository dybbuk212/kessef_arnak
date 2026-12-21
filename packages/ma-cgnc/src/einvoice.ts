// E-invoicing readiness (UBL 2.1 / Factur-X, DGI) — pure helpers, integer
// centimes everywhere (Kessef convention; the reference schema's REAL
// amounts are adapted, never copied).
//
// - Stamp duty (droit de timbre, Art. 252 CGI): 0.25% on cash payments,
//   min 10 MAD, max 500 MAD.
// - Cash deductibility warning (Art. 230 CGI): a cash payment above
//   5 000 MAD is not deductible.
// - Hash chaining: each issued invoice embeds the SHA-256 of a payload
//   containing the previous invoice's hash (tamper-evident sequence,
//   monotonic issue_seq per organisation — see sql/console/08).

/** UBL 2.1 VAT category codes (UN/ECE 5305 subset used on Moroccan e-invoices). */
export const UBL_VAT_CATEGORY_CODES = ["S", "Z", "E", "O", "K", "G", "L", "M"] as const;
export type UblVatCategoryCode = (typeof UBL_VAT_CATEGORY_CODES)[number];

export const STAMP_DUTY_RATE_BP = 25; // 0,25 %
export const STAMP_DUTY_MIN_CENTIMES = 1_000; // 10,00 MAD
export const STAMP_DUTY_MAX_CENTIMES = 50_000; // 500,00 MAD
export const CASH_DEDUCTIBILITY_LIMIT_CENTIMES = 500_000; // 5 000,00 MAD

const roundHalfUpDiv = (numerator: number, denom: number): number =>
  numerator >= 0
    ? Math.floor((numerator + denom / 2) / denom)
    : -Math.floor((-numerator + denom / 2) / denom);

/**
 * Droit de timbre on a cash-settled invoice total TTC (centimes).
 * Only "ESPECES" payments are stamped; other methods return 0.
 */
export function computeStampDutyCentimes(paymentMethod: string, totalTtcCentimes: number): number {
  if (paymentMethod !== "ESPECES" || totalTtcCentimes <= 0) return 0;
  const raw = roundHalfUpDiv(totalTtcCentimes * STAMP_DUTY_RATE_BP, 10_000);
  return Math.min(STAMP_DUTY_MAX_CENTIMES, Math.max(STAMP_DUTY_MIN_CENTIMES, raw));
}

export interface CashDeductibilityResult {
  warning: boolean;
  message?: string;
}

/** Art. 230 CGI: cash payments above 5 000 MAD lose deductibility. */
export function checkCashDeductibility(totalTtcCentimes: number): CashDeductibilityResult {
  if (totalTtcCentimes > CASH_DEDUCTIBILITY_LIMIT_CENTIMES) {
    return {
      warning: true,
      message: "Paiement espèces > 5 000 MAD : charge non déductible (Art. 230 CGI) — tracer le paiement par voie bancaire.",
    };
  }
  return { warning: false };
}

export interface InvoiceHashChainInput {
  id: number | string;
  invoiceNumber: string;
  issueDate: string;
  totalHtCentimes: number;
  totalTvaCentimes: number;
  totalTtcCentimes: number;
  grandTotalCentimes: number;
  /** Hash of the previously issued invoice, or "GENESIS" for the first one. */
  previousHash: string;
}

/**
 * Canonical payload hashed for the chain. Field order is part of the
 * protocol — never change without bumping the chain version: any later
 * edit of a hashed field breaks verification of every following invoice.
 */
export function buildInvoiceHashPayload(input: InvoiceHashChainInput): string {
  return [
    String(input.id),
    input.invoiceNumber,
    input.issueDate,
    String(input.totalHtCentimes),
    String(input.totalTvaCentimes),
    String(input.totalTtcCentimes),
    String(input.grandTotalCentimes),
    input.previousHash || "GENESIS",
  ].join("|");
}

/** SHA-256 hex digest via WebCrypto (Workers, browsers, Node ≥ 19). */
export async function sha256Hex(text: string): Promise<string> {
  // Structural access: this package compiles without DOM/Workers lib types.
  const wc = globalThis as unknown as {
    crypto?: { subtle?: { digest(algo: string, data: Uint8Array): Promise<ArrayBuffer> } };
    TextEncoder?: new () => { encode(input: string): Uint8Array };
  };
  if (!wc.crypto?.subtle || !wc.TextEncoder) {
    throw new Error("WebCrypto indisponible dans cet environnement (Workers/Node ≥ 19 requis).");
  }
  const digest = await wc.crypto.subtle.digest("SHA-256", new wc.TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function hashInvoicePayload(input: InvoiceHashChainInput): Promise<string> {
  return sha256Hex(buildInvoiceHashPayload(input));
}
