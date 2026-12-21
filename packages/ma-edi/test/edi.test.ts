import { describe, expect, it } from "vitest";
import { buildSimplIsXml, buildSimplTvaXml, resolvePeriodRange, escapeXml } from "../src/index";

const org = { ice: "123456789012345", identifiantFiscal: "1234567", legalName: "Atlas & Négoce <SARL>" };

describe("resolvePeriodRange", () => {
  it("handles year, quarter and month codes", () => {
    expect(resolvePeriodRange("2026").startDate).toBe("2026-01-01");
    expect(resolvePeriodRange("2026-Q4").endDate).toBe("2026-12-31");
    expect(resolvePeriodRange("2026-02").endDate).toBe("2026-02-28");
    expect(() => resolvePeriodRange("2026-13")).toThrow();
  });
});

describe("SIMPL-IS XML", () => {
  it("aggregates balances per CGNC account and escapes XML", () => {
    const xml = buildSimplIsXml(org, resolvePeriodRange("2026"), [
      { accountCode: "3421", label: "Client", debitCentimes: 120000, creditCentimes: 0, entryDate: "2026-12-21", pieceNumber: "VT-2026-00001" },
      { accountCode: "3421", label: "Paiement", debitCentimes: 0, creditCentimes: 20000, entryDate: "2026-12-22", pieceNumber: "BQ-2026-00002" },
    ]);
    expect(xml).toContain("<codeCGNC>3421</codeCGNC>");
    expect(xml).toContain("<cumulDebit>1200.00</cumulDebit>");
    expect(xml).toContain("<soldeNet>1000.00</soldeNet>");
    expect(xml).toContain("Atlas &amp; Négoce &lt;SARL&gt;");
    expect(xml).not.toContain("Atlas & Négoce");
  });
});

describe("SIMPL-TVA XML", () => {
  it("computes TVA facturée, déductible and net à payer", () => {
    const xml = buildSimplTvaXml(org, resolvePeriodRange("2026-12"), [
      { accountCode: "4455", label: "TVA facturée", debitCentimes: 0, creditCentimes: 20000, entryDate: "2026-12-21", pieceNumber: "VT-2026-00001" },
      { accountCode: "34552", label: "Fourniture bureau", debitCentimes: 4000, creditCentimes: 0, entryDate: "2026-12-21", pieceNumber: "AC-2026-00001", reference: "FA-554" },
      { accountCode: "34551", label: "Matériel informatique", debitCentimes: 6000, creditCentimes: 0, entryDate: "2026-12-21", pieceNumber: "AC-2026-00002", reference: "FA-900" },
    ]);
    expect(xml).toContain("<tvaFacturee>200.00</tvaFacturee>");
    expect(xml).toContain("<tvaRecuperableCharges>40.00</tvaRecuperableCharges>");
    expect(xml).toContain("<tvaRecuperableImmobilisations>60.00</tvaRecuperableImmobilisations>");
    expect(xml).toContain("<tvaNetAPayerOuCredit>100.00</tvaNetAPayerOuCredit>");
    expect(xml).toContain("<numFacture>FA-554</numFacture>");
    expect(escapeXml('a & "b"')).toBe("a &amp; &quot;b&quot;");
  });
});
