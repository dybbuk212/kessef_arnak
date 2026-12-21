import { describe, expect, it } from "vitest";
import { parseDelimitedText, parseImportCsv, parseImportRows, normalizeImportDate, IMPORT_TEMPLATE_CSV } from "../src/index";

describe("CSV parsing (Excel FR: ; separator, virgule décimale)", () => {
  it("détecte ; et gère les champs quotés", () => {
    const rows = parseDelimitedText('Date;Libelle;Debit\r\n2112;"Achat; spécial";1200,50\r\n');
    expect(rows[0]).toEqual(["Date", "Libelle", "Debit"]);
    expect(rows[1]).toEqual(["2112", "Achat; spécial", "1200,50"]);
  });
  it("accepte aussi la virgule", () => {
    const rows = parseDelimitedText("Date,Compte\n2026-12-21,3421\n");
    expect(rows[1]).toEqual(["2026-12-21", "3421"]);
  });
});

describe("dates d'import", () => {
  it("JJMM, FR et ISO", () => {
    expect(normalizeImportDate("2112", 2026)).toBe("2026-12-21");
    expect(normalizeImportDate("21/12/2026", 2026)).toBe("2026-12-21");
    expect(normalizeImportDate("2026-12-21", 2026)).toBe("2026-12-21");
    expect(normalizeImportDate("nimportequoi", 2026)).toBeNull();
  });
});

describe("parseImportRows: regroupement en écritures", () => {
  const csv = [
    "Date;Journal;Piece;Compte;Libelle;Debit;Credit;Reference",
    "2112;VT;FA-1;3421;Facture client;1200,00;;FA-1",
    "2112;VT;FA-1;7124;Ventes;;1000,00;FA-1",
    "2112;VT;FA-1;4455;TVA 20%;;200,00;FA-1",
    "03/12/2026;AC;;4411;Fournisseur;;500,00;FF-9",
    "03/12/2026;AC;;6111;Achat;450,00;;FF-9",
    "bad-date;OD;;9999;Ligne cassée;10;;",
    "2112;OD;;5141;Ligne orpheline déséquilibrée;100,00;;",
  ].join("\n");

  it("groupe par date/jounal/pièce, calcule les totaux en centimes", () => {
    const r = parseImportCsv(csv, { fiscalYear: 2026, defaultJournalCode: "OD" });
    expect(r.fatalErrors).toEqual([]);
    expect(r.summary.groupCount).toBe(3);
    const sale = r.groups.find((g) => g.pieceNumber === "FA-1")!;
    expect(sale.isBalanced).toBe(true);
    expect(sale.totalDebitCentimes).toBe(120000);
    expect(sale.totalCreditCentimes).toBe(120000);
    expect(sale.lines).toHaveLength(3);
  });

  it("signale les groupes déséquilibrés sans les perdre", () => {
    const r = parseImportCsv(csv, { fiscalYear: 2026 });
    const unbalanced = r.groups.filter((g) => !g.isBalanced);
    expect(unbalanced.length).toBeGreaterThanOrEqual(1);
    expect(r.summary.errorGroupCount).toBe(unbalanced.length);
  });

  it("rejette les lignes invalides avec n° de ligne Excel", () => {
    const r = parseImportCsv(csv, { fiscalYear: 2026 });
    expect(r.rowErrors.length).toBeGreaterThanOrEqual(1); // ligne "bad-date" rejetée
    expect(r.rowErrors[0]!.rowNumber).toBeGreaterThanOrEqual(2);
  });

  it("template téléchargeable → 2 écritures équilibrées", () => {
    const r = parseImportCsv(IMPORT_TEMPLATE_CSV, { fiscalYear: 2026 });
    expect(r.summary.groupCount).toBe(2);
    expect(r.summary.balancedGroupCount).toBe(2);
    expect(r.rowErrors).toEqual([]);
  });

  it("signale les en-têtes manquantes (fatal)", () => {
    const r = parseImportRows([{ foo: "bar" }], { fiscalYear: 2026 });
    expect(r.fatalErrors.length).toBeGreaterThan(0);
    expect(r.groups).toEqual([]);
  });
});
