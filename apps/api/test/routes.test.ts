import { describe, expect, it, beforeEach } from "vitest";
import { Hono } from "hono";
import type { AppEnv, OrgRole } from "../src/env";
import { reportsRoute } from "../src/routes/reports";
import { invoicesRoute } from "../src/routes/invoices";
import { exercicesRoute } from "../src/routes/exercices";
import { treasuryRoute } from "../src/routes/treasury";
import { createDefaultState, createMockD1, type MockDbState } from "./d1-mock";

function createTestApp(state: MockDbState, role: OrgRole = "owner") {
  const db = createMockD1(state);
  const app = new Hono<AppEnv>();

  // Mirror apps/api/src/index.ts CSP behavior (preserve route-level CSP override)
  app.use("*", async (c, next) => {
    await next();
    if (!c.res.headers.has("Content-Security-Policy")) {
      c.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    }
  });

  // Inject authenticated tenant context
  app.use("*", async (c, next) => {
    c.set("userId", "u-test-1");
    c.set("activeOrgId", "org-1");
    c.set("orgRole", role);
    c.set("tenantDb", db);
    await next();
  });

  app.route("/api/liasse", reportsRoute);
  app.route("/api/invoices", invoicesRoute);
  app.route("/api/exercices", exercicesRoute);
  app.route("/api/treasury", treasuryRoute);

  const env = { CONTROL_DB: db } as AppEnv["Bindings"];
  return { app, env };
}

describe("Bilan & Liasse Fiscale 20 (reportsRoute)", () => {
  let state: MockDbState;

  beforeEach(() => {
    state = createDefaultState();
  });

  it("computes a balanced Bilan from posted ledger entries", async () => {
    const { app, env } = createTestApp(state);
    const res = await app.request("/api/liasse/bilan?year=2026", {}, env);
    expect(res.status).toBe(200);
    const body: any = await res.json();
    expect(body.exercice).toBe(2026);
    expect(body.equilibre).toBe(true);
    expect(body.bilan.ecartEquilibreCentimes).toBe(0);
    expect(body.bilan.totalActifNetCentimes).toBe(10000000);
    expect(body.bilan.totalPassifCentimes).toBe(10000000);
  });

  it("lists 20 tabs and returns sheets for tab 1..20 with 400 on out-of-range", async () => {
    const { app, env } = createTestApp(state);

    const listRes = await app.request("/api/liasse/tabs", {}, env);
    expect(listRes.status).toBe(200);
    const listBody: any = await listRes.json();
    expect(listBody.tabs).toHaveLength(20);

    const tab1 = await app.request("/api/liasse/tab/1?year=2026", {}, env);
    expect(tab1.status).toBe(200);
    const t1: any = await tab1.json();
    expect(t1.sections.map((s: any) => s.name)).toEqual(["ACTIF", "PASSIF"]);

    const tab2 = await app.request("/api/liasse/tab/2?year=2026", {}, env);
    expect(((await tab2.json()) as any).sections.map((s: any) => s.name)).toEqual(["CPC"]);

    const tab5 = await app.request("/api/liasse/tab/5?year=2026", {}, env);
    expect(((await tab5.json()) as any).sections.map((s: any) => s.name)).toEqual(["ESG"]);

    const tab20 = await app.request("/api/liasse/tab/20?year=2026", {}, env);
    expect(((await tab20.json()) as any).sections.map((s: any) => s.name)).toEqual(["TAB 20"]);

    expect((await app.request("/api/liasse/tab/0", {}, env)).status).toBe(400);
    expect((await app.request("/api/liasse/tab/21", {}, env)).status).toBe(400);
  });

  it("recalculates liasse and reports closing checks", async () => {
    const { app, env } = createTestApp(state);
    const res = await app.request("/api/liasse/recalculer", { method: "POST" }, env);
    expect(res.status).toBe(200);
    const body: any = await res.json();
    expect(body.ok).toBe(true);
    expect(body.equilibre).toBe(true);
    expect(body.canClose).toBe(true);
    expect(body.checksPassed).toBeGreaterThan(0);
    expect(body.checksFailed).toBe(0);
  });

  it("exports printable PDF HTML with inline CSS CSP and zero scripts", async () => {
    const { app, env } = createTestApp(state);
    for (const type of ["bilan", "liasse"]) {
      const res = await app.request(`/api/liasse/export-pdf?type=${type}&year=2026`, {}, env);
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toContain("text/html");
      expect(res.headers.get("Content-Security-Policy")).toContain("style-src 'unsafe-inline'");
      const html = await res.text();
      expect(html).toContain("<style>");
      expect(html).not.toContain("<script");
      expect(html).toContain("Atlas Négoce SARL");
    }
  });
});

describe("Facturation, SHA-256 hash chain, stamp duty & Art. 230 (invoicesRoute)", () => {
  let state: MockDbState;

  beforeEach(() => {
    state = createDefaultState();
  });

  it("creates drafts, preserves sequence after draft delete, computes stamp duty & Art. 230 cash warning", async () => {
    const { app, env } = createTestApp(state);

    const createRes1 = await app.request(
      "/api/invoices",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          issueDate: "2026-06-15",
          buyerName: "Rif Tech SARL",
          buyerIce: "009988776000011",
          paymentMethod: "ESPECES",
          lines: [
            {
              itemNameFr: "Mission conseil CGNC",
              quantityMilli: 1000,
              unitPriceHtCentimes: 1000000, // 10 000 MAD HT
              vatRateId: 1,
              vatCode: "TVA20",
              vatRateBp: 2000,
              vatCategoryCode: "S",
              cgncRevenueAccount: "7124",
            },
          ],
        }),
      },
      env,
    );
    expect(createRes1.status).toBe(201);
    const inv1: any = await createRes1.json();
    expect(inv1.invoiceNumber).toBe("FAC-2026-0001");
    expect(inv1.totalHtCentimes).toBe(1000000);
    expect(inv1.totalTvaCentimes).toBe(200000);
    expect(inv1.totalTtcCentimes).toBe(1200000);
    expect(inv1.stampDutyCentimes).toBe(3000); // 0.25% of 12 000 MAD = 30 MAD
    expect(inv1.grandTotalCentimes).toBe(1203000);
    expect(inv1.cashWarning).toBeTruthy();

    // Create #2, delete #1, ensure #3 does NOT collide with #2
    const createRes2 = await app.request(
      "/api/invoices",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          issueDate: "2026-06-16",
          buyerName: "Client Beta",
          paymentMethod: "VIREMENT",
          lines: [
            {
              itemNameFr: "Audit",
              quantityMilli: 1000,
              unitPriceHtCentimes: 500000,
              vatRateId: 1,
              vatCode: "TVA20",
              vatRateBp: 2000,
              vatCategoryCode: "S",
              cgncRevenueAccount: "7124",
            },
          ],
        }),
      },
      env,
    );
    const inv2: any = await createRes2.json();
    expect(inv2.invoiceNumber).toBe("FAC-2026-0002");

    expect((await app.request(`/api/invoices/${inv1.id}`, { method: "DELETE" }, env)).status).toBe(200);

    const createRes3 = await app.request(
      "/api/invoices",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          issueDate: "2026-06-17",
          buyerName: "Client Gamma",
          paymentMethod: "VIREMENT",
          lines: [
            {
              itemNameFr: "Formation",
              quantityMilli: 1000,
              unitPriceHtCentimes: 200000,
              vatRateId: 1,
              vatCode: "TVA20",
              vatRateBp: 2000,
              vatCategoryCode: "S",
              cgncRevenueAccount: "7124",
            },
          ],
        }),
      },
      env,
    );
    const inv3: any = await createRes3.json();
    expect(inv3.invoiceNumber).toBe("FAC-2026-0003");
  });

  it("emits sequential invoices with SHA-256 hash chain, balanced VT posting (incl. 4457 stamp duty), UBL/PDF, and SIMPL-TVA XML", async () => {
    const { app, env } = createTestApp(state);

    const postDraft = async (paymentMethod: string, htCentimes: number, issueDate: string) => {
      const r = await app.request(
        "/api/invoices",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            issueDate,
            customerId: "cust-1",
            paymentMethod,
            lines: [
              {
                itemNameFr: "Prestation SaaS",
                quantityMilli: 1000,
                unitPriceHtCentimes: htCentimes,
                vatRateId: 1,
                vatCode: "TVA20",
                vatRateBp: 2000,
                vatCategoryCode: "S",
                cgncRevenueAccount: "7124",
              },
            ],
          }),
        },
        env,
      );
      expect(r.status).toBe(201);
      return (await r.json()) as any;
    };

    const d1 = await postDraft("ESPECES", 1000000, "2026-06-10");
    const d2 = await postDraft("VIREMENT", 500000, "2026-06-15");

    // Emit #1
    const emit1Res = await app.request(`/api/invoices/${d1.id}/emit`, { method: "POST" }, env);
    expect(emit1Res.status).toBe(200);
    const emit1: any = await emit1Res.json();
    expect(emit1.seq).toBe(1);
    expect(emit1.previousHash).toBe("GENESIS");
    expect(emit1.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(emit1.pieceNumber).toBe("VT-2026-00001");
    expect(emit1.cashWarning).toBeTruthy();

    // Verify posted VT entry lines balance to the centime and use 4457 for stamp duty
    const je1Lines = state.entry_lines.filter((l) => l.entry_id === emit1.journalEntryId);
    const debitSum = je1Lines.reduce((s, l) => s + l.debit_centimes, 0);
    const creditSum = je1Lines.reduce((s, l) => s + l.credit_centimes, 0);
    expect(debitSum).toBe(1203000);
    expect(creditSum).toBe(1203000);
    expect(je1Lines.find((l) => l.account_code === "3421")?.debit_centimes).toBe(1203000);
    expect(je1Lines.find((l) => l.account_code === "7124")?.credit_centimes).toBe(1000000);
    expect(je1Lines.find((l) => l.account_code === "4455")?.credit_centimes).toBe(200000);
    expect(je1Lines.find((l) => l.account_code === "4457")?.credit_centimes).toBe(3000);

    // Emit #2 -> must chain previousHash to emit1.hash
    const emit2Res = await app.request(`/api/invoices/${d2.id}/emit`, { method: "POST" }, env);
    expect(emit2Res.status).toBe(200);
    const emit2: any = await emit2Res.json();
    expect(emit2.seq).toBe(2);
    expect(emit2.previousHash).toBe(emit1.hash);
    expect(emit2.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(emit2.hash).not.toBe(emit1.hash);
    expect(emit2.pieceNumber).toBe("VT-2026-00002");

    // Cannot re-emit or delete an issued invoice
    expect((await app.request(`/api/invoices/${d1.id}/emit`, { method: "POST" }, env)).status).toBe(404);
    expect((await app.request(`/api/invoices/${d1.id}`, { method: "DELETE" }, env)).status).toBe(409);

    // UBL 2.1 XML & PDF exports
    const ublRes = await app.request(`/api/invoices/${d1.id}/ubl`, {}, env);
    expect(ublRes.status).toBe(200);
    const ubl = await ublRes.text();
    expect(ubl).toContain("<cbc:ID>FAC-2026-0001</cbc:ID>");
    expect(ubl).toContain(emit1.hash);
    expect(ubl).toContain("12030.00");

    const pdfRes = await app.request(`/api/invoices/${d1.id}/pdf`, {}, env);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("Content-Security-Policy")).toContain("style-src 'unsafe-inline'");
    const pdfHtml = await pdfRes.text();
    expect(pdfHtml).toContain("FAC-2026-0001");
    expect(pdfHtml).not.toContain("<script");

    // SIMPL-TVA XML summary for 2026-06 aggregates both issued invoices (15 000 HT, 3 000 TVA)
    const simplRes = await app.request("/api/liasse/export-simpl/tva?period=2026-06", {}, env);
    expect(simplRes.status).toBe(200);
    const simplXml = await simplRes.text();
    expect(simplXml).toContain("<cbc:TaxableAmount currencyID=\"MAD\">15000.00</cbc:TaxableAmount>");
    expect(simplXml).toContain("<cbc:TaxAmount currencyID=\"MAD\">3000.00</cbc:TaxAmount>");

    // Bilan must remain balanced after emitting invoices
    const bilanRes = await app.request("/api/liasse/bilan?year=2026", {}, env);
    const bilanBody: any = await bilanRes.json();
    expect(bilanBody.equilibre).toBe(true);
  });

  it("blocks viewer role from creating or emitting invoices", async () => {
    const { app, env } = createTestApp(state, "viewer");
    const res = await app.request(
      "/api/invoices",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          issueDate: "2026-06-01",
          buyerName: "Test",
          lines: [
            {
              itemNameFr: "Service",
              quantityMilli: 1000,
              unitPriceHtCentimes: 10000,
              vatRateId: 1,
              vatCode: "TVA20",
              vatRateBp: 2000,
              vatCategoryCode: "S",
              cgncRevenueAccount: "7124",
            },
          ],
        }),
      },
      env,
    );
    expect(res.status).toBe(403);
  });
});

describe("Closing gatekeeper (exercicesRoute) & Treasury (treasuryRoute)", () => {
  let state: MockDbState;

  beforeEach(() => {
    state = createDefaultState();
  });

  it("blocks closing with 422 when etat_9421 col.5 check fails", async () => {
    state.etat_9421.push({
      id: "e9421-bad",
      exercice_id: "fy-2026",
      col_1_montant_brut_centimes: 1000000,
      col_2_avantages_nature_centimes: 0,
      col_3_indemnites_frais_pro_centimes: 0,
      col_4_elements_exoneres_centimes: 0,
      col_5_revenu_brut_imposable_centimes: 900000, // wrong! should be 1000000
      col_7_frais_professionnels_centimes: 0,
      col_8_cotisations_retraite_centimes: 0,
      col_9_autres_retenues_centimes: 0,
      col_10_echeances_prelevees_centimes: 0,
      col_11_revenu_net_imposable_centimes: 900000,
    });
    const { app, env } = createTestApp(state);

    const reportRes = await app.request("/api/exercices/fy-2026/validation-report", {}, env);
    expect(reportRes.status).toBe(200);
    const report: any = await reportRes.json();
    expect(report.readyToClose).toBe(false);
    expect(report.blocking.some((b: any) => b.id === "etat9421-col5")).toBe(true);

    const closeRes = await app.request("/api/exercices/fy-2026/close", { method: "POST" }, env);
    expect(closeRes.status).toBe(422);
    expect(state.fiscal_years[0].status).toBe("open");
  });

  it("allows closing when all checks pass and rejects duplicate close with 409", async () => {
    const { app, env } = createTestApp(state);
    const closeRes = await app.request("/api/exercices/fy-2026/close", { method: "POST" }, env);
    expect(closeRes.status).toBe(200);
    const body: any = await closeRes.json();
    expect(body.ok).toBe(true);
    expect(state.fiscal_years[0].status).toBe("closed");

    const closeAgain = await app.request("/api/exercices/fy-2026/close", { method: "POST" }, env);
    expect(closeAgain.status).toBe(409);
  });

  it("computes live treasury GL balances and reconciliation metrics", async () => {
    const { app, env } = createTestApp(state);

    const accRes = await app.request("/api/treasury/accounts", {}, env);
    expect(accRes.status).toBe(200);
    const accBody: any = await accRes.json();
    expect(accBody.items[0].currentBalanceCentimes).toBe(10000000);
    expect(accBody.totalBalanceCentimes).toBe(10000000);

    const recRes = await app.request("/api/treasury/reconciliation", {}, env);
    expect(recRes.status).toBe(200);
    const recBody: any = await recRes.json();
    expect(recBody.matchedCount).toBe(1);
    expect(recBody.unmatchedCount).toBe(1);
    expect(recBody.matchedPercent).toBe(50);

    const txRes = await app.request("/api/treasury/transactions?bankAccountId=ba-1", {}, env);
    expect(txRes.status).toBe(200);
    expect(((await txRes.json()) as any).items).toHaveLength(2);
  });
});
