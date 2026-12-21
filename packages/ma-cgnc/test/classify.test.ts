import { describe, expect, it } from "vitest";
import { CGNC_ACCOUNTS_SEED } from "../src/accounts-seed";
import { classifyInvoice } from "../src/classify";

const seedCodes = new Set(CGNC_ACCOUNTS_SEED.map((a) => a.code));

describe("classement automatique des factures (CGNC)", () => {
  it("facture de vente → 7111 + client 3421 + TVA facturée 4455", () => {
    const c = classifyInvoice({ label: "Facture de vente FF-8841", tiersName: "Souss Négoce", journalCode: "VT" });
    expect(c?.direction).toBe("sale");
    expect(c?.mainAccountCode).toBe("7111");
    expect(c?.tiersAccountCode).toBe("3421");
    expect(c?.vatAccountCode).toBe("4455");
    expect(c?.confidence).toBeGreaterThanOrEqual(0.9);
  });

  it("prestation/honoraires → 7124 ventes de services", () => {
    const c = classifyInvoice({ label: "Honoraires de conseil — décembre" });
    expect(c?.mainAccountCode).toBe("7124");
    expect(c?.direction).toBe("sale");
  });

  it("facture fournisseur d'achat → 6111 + 4411 + TVA récupérable 34552", () => {
    const c = classifyInvoice({ label: "Facture d'achat marchandise", tiersName: "Atlas Fournisseur SARL", journalCode: "AC" });
    expect(c?.mainAccountCode).toBe("6111");
    expect(c?.tiersAccountCode).toBe("4411");
    expect(c?.vatAccountCode).toBe("34552");
  });

  it("loyer → 6131 ; matériel → immobilisation 2355 + TVA sur immobilisations", () => {
    expect(classifyInvoice({ label: "Loyer du local décembre" })?.mainAccountCode).toBe("6131");
    const immo = classifyInvoice({ label: "Achat matériel informatique" });
    expect(immo?.mainAccountCode).toBe("2355");
    expect(immo?.vatAccountCode).toBe("34551");
  });

  it("journal seul (sans mot-clé) : confiance réduite mais direction correcte", () => {
    const vt = classifyInvoice({ label: "Règlement du mois", journalCode: "VT" });
    expect(vt?.direction).toBe("sale");
    expect(vt?.confidence).toBe(0.75);
    const ac = classifyInvoice({ label: "Règlement du mois", journalCode: "AC" });
    expect(ac?.direction).toBe("purchase");
    expect(ac?.mainAccountCode).toBe("6111");
  });

  it("aucun indice → null (saisie manuelle, jamais de devinette forcée)", () => {
    expect(classifyInvoice({ label: "Écriture diverse", journalCode: "OD" })).toBeNull();
    expect(classifyInvoice({})).toBeNull();
  });

  it("tous les codes suggérés existent dans le plan comptable seed", () => {
    const samples = [
      { label: "Facture de vente" }, { label: "Honoraires prestation" }, { label: "Facture d'achat fournisseur" },
      { label: "Loyer bureau" }, { label: "Matériel outillage" }, { label: "Salaire paie décembre" },
      { label: "Intérêts emprunt" }, { label: "Impôt sur les sociétés IS" }, { label: "Facture téléphone" },
      { label: "Divers", journalCode: "VT" }, { label: "Divers", journalCode: "AC" },
    ];
    for (const s of samples) {
      const c = classifyInvoice(s);
      if (!c) continue;
      expect(seedCodes.has(c.mainAccountCode), `${s.label} main ${c.mainAccountCode}`).toBe(true);
      if (c.tiersAccountCode) expect(seedCodes.has(c.tiersAccountCode), `${s.label} tiers ${c.tiersAccountCode}`).toBe(true);
      if (c.vatAccountCode) expect(seedCodes.has(c.vatAccountCode), `${s.label} vat ${c.vatAccountCode}`).toBe(true);
    }
  });
});
