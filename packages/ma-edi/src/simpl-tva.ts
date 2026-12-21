import { centimesToDecimal, escapeXml } from "./xml-escape";
import type { OrgHeader, PostedLine } from "./simpl-is";
import type { PeriodRange } from "./period";

/**
 * SIMPL-TVA declaration + relevé de déductions.
 * TVA facturée = net credit balance of 4455*.
 * Déductible charges = 34552*, immobilisations = 34551* (each line = one deduction row).
 * NOTE: verify tags against the current DGI SIMPL-TVA schema before filing.
 */
export function buildSimplTvaXml(org: OrgHeader, period: PeriodRange, lines: readonly PostedLine[]): string {
  let collectedVat = 0;
  let recoverableChargesVat = 0;
  let recoverableFixedAssetsVat = 0;
  const deductionRows: string[] = [];

  for (const line of lines) {
    if (line.accountCode.startsWith("4455")) {
      collectedVat += line.creditCentimes - line.debitCentimes;
    } else if (line.accountCode.startsWith("34551")) {
      const amount = line.debitCentimes - line.creditCentimes;
      recoverableFixedAssetsVat += amount;
      if (amount !== 0) deductionRows.push(deductionRow("IMMOBILISATION", line, amount));
    } else if (line.accountCode.startsWith("34552")) {
      const amount = line.debitCentimes - line.creditCentimes;
      recoverableChargesVat += amount;
      if (amount !== 0) deductionRows.push(deductionRow("CHARGE", line, amount));
    }
  }

  const netVat = collectedVat - (recoverableChargesVat + recoverableFixedAssetsVat);

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<DeclarationReleveDeduction>`,
    `  <identifiantFiscal>${escapeXml(org.identifiantFiscal)}</identifiantFiscal>`,
    `  <ice>${escapeXml(org.ice)}</ice>`,
    `  <annee>${period.exercice}</annee>`,
    `  <periode>${escapeXml(period.periode)}</periode>`,
    `  <tvaFacturee>${centimesToDecimal(collectedVat)}</tvaFacturee>`,
    `  <tvaRecuperableCharges>${centimesToDecimal(recoverableChargesVat)}</tvaRecuperableCharges>`,
    `  <tvaRecuperableImmobilisations>${centimesToDecimal(recoverableFixedAssetsVat)}</tvaRecuperableImmobilisations>`,
    `  <tvaNetAPayerOuCredit>${centimesToDecimal(netVat)}</tvaNetAPayerOuCredit>`,
    `  <releveDeductions>`,
    deductionRows.join("\n"),
    `  </releveDeductions>`,
    `</DeclarationReleveDeduction>`,
    ``,
  ].join("\n");
}

function deductionRow(type: "CHARGE" | "IMMOBILISATION", line: PostedLine, amount: number): string {
  return [
    `    <rd>`,
    `      <type>${type}</type>`,
    `      <numFacture>${escapeXml(line.reference ?? line.pieceNumber)}</numFacture>`,
    `      <dateFacture>${line.entryDate}</dateFacture>`,
    `      <designation>${escapeXml(line.label)}</designation>`,
    `      <montantTva>${centimesToDecimal(amount)}</montantTva>`,
    `    </rd>`,
  ].join("\n");
}
