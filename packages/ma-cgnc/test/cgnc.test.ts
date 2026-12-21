import { describe, expect, it } from "vitest";
import {
  CGNC_ACCOUNTS_SEED, accountByCode, isPostable, isValidIce, isValidIf,
  vatFromNetHt, netHtFromGrossTtc, vatFromGrossTtc, rollupStatements, bilanLineFor, cpcLineFor,
} from "../src/index";

describe("CGNC seed", () => {
  it("covers classes 1-8, no duplicate codes", () => {
    const classes = new Set(CGNC_ACCOUNTS_SEED.map((a) => a.cgncClass));
    expect([...classes].sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(new Set(CGNC_ACCOUNTS_SEED.map((a) => a.code)).size).toBe(CGNC_ACCOUNTS_SEED.length);
  });
  it("class 8 result accounts are not postable; 3421/4455 are", () => {
    expect(isPostable("8100")).toBe(false);
    expect(isPostable("3421")).toBe(true);
    expect(accountByCode("4455")?.vatRateBp).toBe(2000);
    expect(accountByCode("9999")).toBeUndefined();
  });
});

describe("Moroccan identifiers", () => {
  it("validates ICE (15 digits) and IF (7-8 digits)", () => {
    expect(isValidIce("123456789012345")).toBe(true);
    expect(isValidIce("123456789")).toBe(false);
    expect(isValidIf("1234567")).toBe(true);
    expect(isValidIf("123456")).toBe(false);
  });
});

describe("TVA integer math", () => {
  it("20% on 1 000,00 MAD HT = 200,00", () => expect(vatFromNetHt(100000, 2000)).toBe(20000));
  it("TTC -> HT roundtrip at 20%", () => {
    expect(netHtFromGrossTtc(120000, 2000)).toBe(100000);
    expect(vatFromGrossTtc(120000, 2000)).toBe(20000);
  });
  it("half-up rounding, no float drift", () => {
    // 10,05 MAD HT at 7% = 0,7035 -> 0,70 (70 centimes)
    expect(vatFromNetHt(1005, 700)).toBe(70);
  });
});

describe("statements rollup (Bilan / CPC)", () => {
  it("maps accounts and balances the bilan", () => {
    expect(bilanLineFor("3421")).toBe("ACTIF_CIRCULANT");
    expect(bilanLineFor("4411")).toBe("PASSIF_CIRCULANT");
    expect(cpcLineFor("7124")).toBe("PRODUITS_EXPLOITATION");
    expect(cpcLineFor("6701")).toBe("IMPOTS_RESULTATS");

    const rollup = rollupStatements([
      { code: "1111", debitCentimes: 0, creditCentimes: 10000000 }, // capital 100 000,00
      { code: "5141", debitCentimes: 10000000, creditCentimes: 0 },
    ]);
    expect(rollup.totalActifCentimes).toBe(10000000);
    expect(rollup.totalPassifCentimes).toBe(10000000);
  });
  it("computes résultat net: sales 1000 - charges 600 - IS 40 = 360", () => {
    const rollup = rollupStatements([
      { code: "7124", debitCentimes: 0, creditCentimes: 100000 },
      { code: "6131", debitCentimes: 60000, creditCentimes: 0 },
      { code: "6701", debitCentimes: 4000, creditCentimes: 0 },
    ]);
    expect(rollup.cpc.RESULTAT_NET).toBe(36000);
    expect(rollup.resultatNetCentimes).toBe(36000);
  });
});
