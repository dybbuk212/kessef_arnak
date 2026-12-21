// Génération du bulletin de paie en PDF (jsPDF) — document officiel A4,
// construit à partir du résultat du moteur paie et de l'État 9421.
// Montants en centimes dans le modèle, formatés en MAD dans le document.

import { jsPDF } from "jspdf";
import type { Etat9421, PayrollResult } from "@kessef/ma-payroll";

export interface PayrollPdfPrime {
  name: string;
  amountCentimes: number;
}

export interface PayrollPdfInput {
  company: {
    raisonSociale: string;
    ice: string;
    if_: string;
    rc: string;
    cnssEmployeur: string;
    adresse: string;
  };
  employee: {
    fullName: string;
    matricule: string;
    dateEmbauche: string;
    cnssSalarie: string;
    cadre: string;
    situationFamiliale: string;
    nbEnfants: number;
  };
  moisLabel: string;
  moisPaiement: string;
  salaireBaseCentimes: number;
  primes: readonly PayrollPdfPrime[];
  result: PayrollResult;
  etat9421: Etat9421;
}

const fmt = (centimes: number): string =>
  (centimes / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const NAVY: [number, number, number] = [16, 23, 54];
const LIME: [number, number, number] = [143, 225, 74];
const GREY: [number, number, number] = [100, 116, 139];

export function generatePayrollPdf(input: PayrollPdfInput): void {
  const { company, employee, result, etat9421 } = input;
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 15;
  const contentW = pageW - margin * 2;
  let y = 0;

  const ensureSpace = (needed: number) => {
    if (y + needed > 282) {
      doc.addPage();
      y = 18;
    }
  };
  const row = (label: string, centimes: number, opts?: { bold?: boolean; red?: boolean; sign?: string }) => {
    ensureSpace(9);
    doc.setFont("helvetica", opts?.bold ? "bold" : "normal");
    doc.setFontSize(10.5);
    doc.setTextColor(...NAVY);
    doc.text(label, margin, y);
    if (opts?.red) doc.setTextColor(185, 28, 28);
    doc.text(`${opts?.sign ?? ""} ${fmt(centimes)}`, margin + contentW, y, { align: "right" });
    doc.setTextColor(...NAVY);
    y += 2.2;
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y, margin + contentW, y);
    y += 5.8;
  };

  // ── Bandeau ──────────────────────────────────────────────────────────
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageW, 30, "F");
  doc.setFillColor(...LIME);
  doc.rect(0, 30, pageW, 1.6, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text(company.raisonSociale || "Entreprise", margin, 13);
  doc.setFontSize(9.5);
  doc.setFont("helvetica", "normal");
  doc.text(`ICE ${company.ice} · IF ${company.if_} · RC ${company.rc}`, margin, 19.5);
  doc.text(`${company.adresse} · CNSS employeur ${company.cnssEmployeur}`, margin, 25);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text("BULLETIN DE PAIE", margin + contentW, 13, { align: "right" });
  doc.setFontSize(10.5);
  doc.setFont("helvetica", "normal");
  doc.text(input.moisLabel, margin + contentW, 19.5, { align: "right" });
  doc.setTextColor(...NAVY);

  // ── Bloc salarié ─────────────────────────────────────────────────────
  y = 40;
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, y, contentW, 24, 2.5, 2.5, "S");
  doc.setFontSize(10.5);
  doc.setFont("helvetica", "bold");
  doc.text(employee.fullName || "—", margin + 4, y + 8);
  doc.setFont("helvetica", "normal");
  doc.text(`Matricule : ${employee.matricule || "—"}    Date d'embauche : ${employee.dateEmbauche || "—"}`, margin + 4, y + 14.5);
  doc.text(`N° CNSS : ${employee.cnssSalarie || "—"}    Catégorie : ${employee.cadre || "—"}`, margin + 4, y + 20.5);
  doc.setFont("helvetica", "bold");
  doc.text(`Enfants à charge : ${employee.nbEnfants}`, margin + contentW - 4, y + 14.5, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.text(employee.situationFamiliale || "", margin + contentW - 4, y + 20.5, { align: "right" });
  y += 32;

  // ── Éléments de rémunération ─────────────────────────────────────────
  doc.setFontSize(12);
  doc.setFont("helvetica", "bold");
  doc.text("Éléments de rémunération", margin, y);
  y += 4;
  row("Salaire de base", input.salaireBaseCentimes);
  for (const p of input.primes) row(p.name, p.amountCentimes);
  if (result.primeAncienneteCentimes > 0) {
    row(`Prime d'ancienneté (${result.ancienneteAns} ans — ${(result.ancienneteBp / 100).toLocaleString("fr-FR") } %)`, result.primeAncienneteCentimes);
  }
  row("Total brut global", result.brutGlobalCentimes, { bold: true });
  y += 3;

  // ── Retenues ─────────────────────────────────────────────────────────
  doc.setFontSize(12);
  doc.setFont("helvetica", "bold");
  doc.text("Retenues salariales", margin, y);
  y += 4;
  row(`CNSS salarié (4,48 % — base plafonnée ${fmt(result.baseCnssCentimes)} MAD)`, result.cnssSalarieCentimes, { red: true, sign: "−" });
  row("AMO salarié (2,26 % du brut global)", result.amoSalarieCentimes, { red: true, sign: "−" });
  row("IR retenu à la source (barème 2026)", result.irMensuelCentimes, { red: true, sign: "−" });
  y += 2;

  // ── Net à payer ──────────────────────────────────────────────────────
  ensureSpace(16);
  doc.setFillColor(220, 252, 231);
  doc.roundedRect(margin, y, contentW, 13, 2, 2, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("NET À PAYER", margin + 4, y + 8.5);
  doc.text(`${fmt(result.netPayerCentimes)} MAD`, margin + contentW - 4, y + 8.5, { align: "right" });
  y += 20;

  // ── Charges patronales ───────────────────────────────────────────────
  doc.setFontSize(10.5);
  doc.setFont("helvetica", "normal");
  doc.text("Charges patronales (CNSS 8,98 % + AMO 4,52 % + taxe de formation 1,60 %)", margin, y);
  doc.text(`${fmt(result.cotisationsPatronalesCentimes)} MAD`, margin + contentW, y, { align: "right" });
  y += 6;
  doc.setFont("helvetica", "bold");
  doc.text("Coût total pour l'employeur", margin, y);
  doc.text(`${fmt(result.coutTotalCentimes)} MAD`, margin + contentW, y, { align: "right" });
  y += 12;

  // ── Pied de page ─────────────────────────────────────────────────────
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...GREY);
  doc.text(`Document généré par Kessef — Paie ${input.moisPaiement} · Comptabilisation : 6171 (brut + charges patronales) / 4211 (net) / 4441 (CNSS-AMO) / 44525 (IR).`, margin, 285);
  doc.setTextColor(...NAVY);

  // ── Page 2 : État 9421 ───────────────────────────────────────────────
  doc.addPage();
  y = 18;
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, pageW, 24, "F");
  doc.setFillColor(...LIME);
  doc.rect(0, 24, pageW, 1.6, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text("ÉTAT 9421 — DÉCLARATION DES SALAIRES", margin, 11);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(`${company.raisonSociale} · ${input.moisLabel}`, margin, 18);
  doc.setTextColor(...NAVY);
  y = 34;
  doc.setFontSize(10.5);
  doc.text(`Salarié : ${employee.fullName} · Matricule ${employee.matricule} · N° CNSS ${employee.cnssSalarie || "—"}`, margin, y);
  y += 8;
  const e = etat9421;
  row("(1) Montant brut", e.col1MontantBrutCentimes);
  row("(2) Avantages en nature", e.col2AvantagesNatureCentimes);
  row("(3) Indemnités de frais professionnels", e.col3IndemnitesFraisProCentimes);
  row("(4) Éléments exonérés", e.col4ElementsExoneresCentimes);
  row("(5) Revenu brut imposable (1+2+3−4)", e.col5RevenuBrutImposableCentimes, { bold: true });
  row(`(6–7) Frais professionnels (${(e.col6TauxFraisProBp / 100).toLocaleString("fr-FR")} %)`, e.col7FraisProfessionnelsCentimes);
  row("(8) Cotisations retraite (CNSS + AMO + complémentaire)", e.col8CotisationsRetraiteCentimes);
  row("(9) Autres retenues — charges de famille imputées", e.col9AutresRetenuesCentimes);
  row("(10) Échéances prélevées (crédit logement)", e.col10EcheancesPreleveesCentimes);
  row("(11) Revenu net imposable (5−7−8−9−10)", e.col11RevenuNetImposableCentimes, { bold: true });
  y += 2;
  row("Nombre de réductions pour charges de famille", e.nbReductionsChargesFamille * 100);
  row("IR prélevé à la source (compte 44525)", e.irPreleveCentimes, { bold: true });
  y += 6;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(...GREY);
  const note = "Identités de contrôle : (5) = (1)+(2)+(3)−(4) et (11) = (5)−(7)−(8)−(9)−(10). L'IR prélevé doit concorder avec le solde créditeur du compte 44525 et le brut avec le compte 6171.";
  const lines = doc.splitTextToSize(note, contentW);
  doc.text(lines, margin, y);
  doc.setTextColor(...NAVY);

  const safeName = (employee.fullName || "salarie").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
  doc.save(`bulletin-paie-${input.moisPaiement}-${safeName || "salarie"}.pdf`);
}
