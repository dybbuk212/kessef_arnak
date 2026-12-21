import { centimesToDecimal, escapeXml } from "./xml-escape";
import type { PeriodRange } from "./period";

export type OrgHeader = { ice: string; identifiantFiscal: string; legalName: string };

export type PostedLine = {
  accountCode: string;
  label: string;
  debitCentimes: number;
  creditCentimes: number;
  vatCode?: string | null;
  entryDate: string;
  pieceNumber: string;
  reference?: string | null;
};

/**
 * SIMPL-IS (liasse fiscale) balance payload.
 * NOTE: element names follow winner-compta-maroc's EDI mapping cleaned up in TS.
 * Always verify against the current DGI "cahier des charges EDI" before uploading to SIMPL.
 */
export function buildSimplIsXml(org: OrgHeader, period: PeriodRange, lines: readonly PostedLine[]): string {
  const balances = new Map<string, { debit: number; credit: number }>();
  for (const line of lines) {
    const cur = balances.get(line.accountCode) ?? { debit: 0, credit: 0 };
    cur.debit += line.debitCentimes;
    cur.credit += line.creditCentimes;
    balances.set(line.accountCode, cur);
  }
  const rowsXml = [...balances.keys()].sort().map((code) => {
    const b = balances.get(code)!;
    return [
      `    <compte>`,
      `      <codeCGNC>${escapeXml(code)}</codeCGNC>`,
      `      <cumulDebit>${centimesToDecimal(b.debit)}</cumulDebit>`,
      `      <cumulCredit>${centimesToDecimal(b.credit)}</cumulCredit>`,
      `      <soldeNet>${centimesToDecimal(b.debit - b.credit)}</soldeNet>`,
      `    </compte>`,
    ].join("\n");
  }).join("\n");

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<LiasseFiscaleSimplIS>`,
    `  <identifiantFiscal>${escapeXml(org.identifiantFiscal)}</identifiantFiscal>`,
    `  <ice>${escapeXml(org.ice)}</ice>`,
    `  <raisonSociale>${escapeXml(org.legalName)}</raisonSociale>`,
    `  <exerciceFiscalDu>${period.startDate}</exerciceFiscalDu>`,
    `  <exerciceFiscalAu>${period.endDate}</exerciceFiscalAu>`,
    `  <balanceComptes>`,
    rowsXml,
    `  </balanceComptes>`,
    `</LiasseFiscaleSimplIS>`,
    ``,
  ].join("\n");
}
