import { describe, expect, it } from "vitest";
import worker from "../src/index";
import { sha256Hex } from "../src/env";
import { computeLiasse, computeLiasse20, validateLiasseCrossChecks } from "@kessef/ma-cgnc";
import { createDefaultState, createMockD1 } from "./d1-mock";

function makeFullEnv(tokenHash: string) {
  const state = createDefaultState();
  const baseD1 = createMockD1(state);
  const employes: Array<Record<string, any>> = [];
  const bulletins: Array<Record<string, any>> = [];
  const etat9421: Array<Record<string, any>> = [];

  const sessions = [
    {
      id: "sess-r4",
      user_id: "u-r4",
      active_org_id: "org-r4",
      token_hash: tokenHash,
      expires_at: Date.now() + 3600_000,
    },
  ];
  const memberships = [{ user_id: "u-r4", org_id: "org-r4", role: "owner" }];
  const orgRows = [{ id: "org-r4", d1_binding_name: "TENANT_DB_001", status: "active" }];

  const tenantDb: any = {
    async batch(stmts: any[]) {
      const out = [];
      for (const s of stmts) out.push(await s.run());
      return out;
    },
    prepare(sql: string) {
      const low = sql.replace(/\s+/g, " ").trim().toLowerCase();
      let bound: any[] = [];
      const stmt = {
        bind(...args: any[]) {
          bound = args;
          return stmt;
        },
        async raw(opts?: { columnNames?: boolean }) {
          if (low.includes('from "journals"')) {
            return state.journals.map((j) => [j.id, j.code, j.label_fr, j.type, j.next_piece_seq, j.is_active]);
          }
          return baseD1.prepare(sql).bind(...bound).raw(opts as any);
        },
        async first() {
          if (low.includes("from employes where id = ?")) {
            return employes.find((e) => e.id === bound[0]) ?? null;
          }
          if (low.includes("from etat_9421")) {
            return { n: 0 };
          }
          return baseD1.prepare(sql).bind(...bound).first();
        },
        async all() {
          if (low.includes("from employes")) {
            return { results: [...employes] };
          }
          if (low.includes("from bulletins_paie")) {
            const joined = bulletins.map((b) => {
              const e = employes.find((x) => x.id === b.employe_id);
              return { ...b, nom_prenom: e?.nom_prenom ?? "", matricule: e?.matricule ?? "" };
            });
            return { results: joined };
          }
          if (low.includes("from etat_9421")) {
            const joined = etat9421.map((r) => {
              const e = employes.find((x) => x.id === r.employe_id);
              return { ...r, nom_prenom: e?.nom_prenom ?? "", matricule: e?.matricule ?? "" };
            });
            return { results: joined };
          }
          return baseD1.prepare(sql).bind(...bound).all();
        },
        async run() {
          if (low.startsWith("insert into employes")) {
            const [id, matricule, nom_prenom, cin, cnss_num, situation_familiale, nb_enfants, date_embauche, salaire_base_centimes] = bound;
            if (employes.some((e) => e.matricule === matricule)) {
              throw new Error("UNIQUE constraint failed: employes.matricule");
            }
            employes.push({
              id, matricule, nom_prenom, cin, cnss_num, situation_familiale,
              nb_enfants, date_embauche, salaire_base_centimes, created_at: Date.now(),
            });
            return { success: true };
          }
          if (low.startsWith("insert or replace into bulletins_paie")) {
            const [id, employe_id, exercice_id, mois, annee, salaire_base_centimes, prime_anciennete_centimes, indemnites_centimes, avantages_nature_centimes, salaire_brut_centimes, salaire_brut_imposable_centimes, cnss_salarial_centimes, amo_salarial_centimes, frais_professionnels_centimes, cimr_centimes, ir_centimes, salaire_net_imposable_centimes, salaire_net_centimes, cnss_patronal_centimes, amo_patronal_centimes, tfp_centimes] = bound;
            const idx = bulletins.findIndex((x) => x.id === id);
            const row = { id, employe_id, exercice_id, mois, annee, salaire_base_centimes, prime_anciennete_centimes, indemnites_centimes, avantages_nature_centimes, salaire_brut_centimes, salaire_brut_imposable_centimes, cnss_salarial_centimes, amo_salarial_centimes, frais_professionnels_centimes, cimr_centimes, ir_centimes, salaire_net_imposable_centimes, salaire_net_centimes, cnss_patronal_centimes, amo_patronal_centimes, tfp_centimes };
            if (idx >= 0) bulletins[idx] = row; else bulletins.push(row);
            return { success: true };
          }
          if (low.startsWith("insert or replace into etat_9421")) {
            const [id, exercice_id, mois, annee, employe_id, col_1_montant_brut_centimes, col_2_avantages_nature_centimes, col_3_indemnites_frais_pro_centimes, col_4_elements_exoneres_centimes, col_5_revenu_brut_imposable_centimes, col_6_taux_frais_pro_bp, col_7_frais_professionnels_centimes, col_8_cotisations_retraite_centimes, col_9_autres_retenues_centimes, col_10_echeances_prelevees_centimes, col_11_revenu_net_imposable_centimes, nb_reductions_charges_famille, ir_preleve_centimes] = bound;
            const idx = etat9421.findIndex((x) => x.id === id);
            const row = { id, exercice_id, mois, annee, employe_id, col_1_montant_brut_centimes, col_2_avantages_nature_centimes, col_3_indemnites_frais_pro_centimes, col_4_elements_exoneres_centimes, col_5_revenu_brut_imposable_centimes, col_6_taux_frais_pro_bp, col_7_frais_professionnels_centimes, col_8_cotisations_retraite_centimes, col_9_autres_retenues_centimes, col_10_echeances_prelevees_centimes, col_11_revenu_net_imposable_centimes, nb_reductions_charges_famille, ir_preleve_centimes };
            if (idx >= 0) etat9421[idx] = row; else etat9421.push(row);
            return { success: true };
          }
          return baseD1.prepare(sql).bind(...bound).run();
        },
      };
      return stmt;
    },
  };

  const controlDb: any = {
    prepare(sql: string) {
      const low = sql.replace(/\s+/g, " ").trim().toLowerCase();
      let bound: any[] = [];
      const stmt: any = {
        bind(...args: any[]) {
          bound = args;
          return stmt;
        },
        async raw() {
          if (low.includes('from "sessions"')) {
            const [hash, now] = bound;
            const hit = sessions.find((s) => s.token_hash === hash && s.expires_at > now);
            return hit ? [[hit.id, hit.user_id, hit.active_org_id]] : [];
          }
          if (low.includes('from "memberships"') && low.includes('inner join "organizations"')) {
            const userId = bound[0];
            if (low.includes('"memberships"."org_id" = ?')) {
              const orgId = bound[1];
              const m = memberships.find((x) => x.user_id === userId && x.org_id === orgId);
              const o = orgRows.find((x) => x.id === orgId);
              return m && o ? [[o.d1_binding_name, o.status, m.role]] : [];
            }
            for (const m of memberships.filter((x) => x.user_id === userId)) {
              const o = orgRows.find((x) => x.id === m.org_id && x.status === "active");
              if (o) return [[m.org_id, o.d1_binding_name, o.status, m.role]];
            }
            return [];
          }
          if (low.includes('from "organizations"')) {
            const o = orgRows.find((x) => x.id === bound[0]);
            return o ? [[o.id, o.d1_binding_name, o.status]] : [];
          }
          return [];
        },
        async first() {
          if (low.includes("from sessions")) {
            return sessions.find((s) => s.token_hash === bound[0]) ?? null;
          }
          if (low.includes("from memberships")) {
            return memberships.find((m) => m.user_id === bound[0] && m.org_id === bound[1]) ?? null;
          }
          if (low.includes("from organizations")) {
            return orgRows.find((o) => o.id === bound[0]) ?? null;
          }
          return null;
        },
        async all() {
          return { success: true, results: [] };
        },
        async run() {
          return { success: true, results: [] };
        },
      };
      return stmt;
    },
  };

  return {
    CONTROL_DB: controlDb,
    TENANT_DB_001: tenantDb,
    ALLOWED_ORIGINS: "https://app.kessef.ma",
    ASSETS_BUCKET: { async put() {}, async get() { return null; } },
    EDI_QUEUE: { async send() {} },
  } as any;
}

const dummyCtx = { waitUntil() {}, passThroughOnException() {} } as any;

describe("Round 4 — trailing slash, API aliases, payroll endpoints & 4211 Bilan balance", () => {
  it("strips trailing slashes on /api/ledger/journals/ so Hono never returns 404", async () => {
    const token = "tok-r4-slash";
    const env = makeFullEnv(await sha256Hex(token));
    const headers = { Authorization: `Bearer ${token}`, "X-Kessef-Org-Id": "org-r4" };

    const resSlash = await worker.fetch(new Request("https://api.example/api/ledger/journals/", { headers }), env, dummyCtx);
    expect(resSlash.status).toBe(200);
    const dataSlash = (await resSlash.json()) as { items: Array<{ code: string }> };
    expect(Array.isArray(dataSlash.items)).toBe(true);
    expect(dataSlash.items.length).toBeGreaterThan(0);

    const resClean = await worker.fetch(new Request("https://api.example/api/ledger/journals", { headers }), env, dummyCtx);
    expect(resClean.status).toBe(200);
  });

  it("exposes /api/ledger, /api/grand-livre, /api/liasse/recalculate, and /api/liasse/export-simpl", async () => {
    const token = "tok-r4-aliases";
    const env = makeFullEnv(await sha256Hex(token));
    const headers = { Authorization: `Bearer ${token}`, "X-Kessef-Org-Id": "org-r4" };

    const ledgerRes = await worker.fetch(new Request("https://api.example/api/ledger", { headers }), env, dummyCtx);
    expect(ledgerRes.status).toBe(200);
    const ledgerJson = (await ledgerRes.json()) as { ok: boolean; endpoints: string[] };
    expect(ledgerJson.ok).toBe(true);
    expect(ledgerJson.endpoints).toContain("/api/ledger/payroll");

    const glRes = await worker.fetch(new Request("https://api.example/api/grand-livre", { headers }), env, dummyCtx);
    expect(glRes.status).toBe(200);

    const recalcRes = await worker.fetch(new Request("https://api.example/api/liasse/recalculate", { method: "POST", headers }), env, dummyCtx);
    expect(recalcRes.status).toBe(200);
    const recalcJson = (await recalcRes.json()) as { ok: boolean; checksPassed: number };
    expect(recalcJson.ok).toBe(true);
    expect(recalcJson.checksPassed).toBeGreaterThanOrEqual(20);

    const simplRes = await worker.fetch(new Request("https://api.example/api/liasse/export-simpl", { headers }), env, dummyCtx);
    expect(simplRes.status).toBe(200);
    expect(simplRes.headers.get("content-type")).toContain("xml");
  });

  it("supports full payroll lifecycle under /api/payroll and /api/ledger/payroll", async () => {
    const token = "tok-r4-payroll";
    const env = makeFullEnv(await sha256Hex(token));
    const headers = {
      Authorization: `Bearer ${token}`,
      "X-Kessef-Org-Id": "org-r4",
      "Content-Type": "application/json",
    };

    // Stateless calc
    const calcRes = await worker.fetch(
      new Request("https://api.example/api/payroll/calculate", {
        method: "POST",
        headers,
        body: JSON.stringify({
          salaireBaseCentimes: 800_000,
          nbEnfants: 2,
          employeeName: "Amina Benali",
        }),
      }),
      env,
      dummyCtx,
    );
    expect(calcRes.status).toBe(200);
    const calcJson = (await calcRes.json()) as { journalLines: Array<{ debitCentimes: number; creditCentimes: number }> };
    const debitSum = calcJson.journalLines.reduce((s, l) => s + l.debitCentimes, 0);
    const creditSum = calcJson.journalLines.reduce((s, l) => s + l.creditCentimes, 0);
    expect(debitSum).toBe(creditSum);
    expect(debitSum).toBeGreaterThan(800_000);

    // Create employee
    const empRes = await worker.fetch(
      new Request("https://api.example/api/payroll/employes", {
        method: "POST",
        headers,
        body: JSON.stringify({
          matricule: "MAT-001",
          nomPrenom: "Amina Benali",
          salaireBaseCentimes: 800_000,
          nbEnfants: 2,
        }),
      }),
      env,
      dummyCtx,
    );
    expect(empRes.status).toBe(201);
    const empJson = (await empRes.json()) as { id: string };

    // Save bulletin + etat_9421 via /api/ledger/payroll alias
    const bpRes = await worker.fetch(
      new Request("https://api.example/api/ledger/payroll/bulletins", {
        method: "POST",
        headers,
        body: JSON.stringify({
          employeId: empJson.id,
          exerciceId: "fy_2026",
          mois: 3,
          annee: 2026,
          salaireBaseCentimes: 800_000,
          nbEnfants: 2,
        }),
      }),
      env,
      dummyCtx,
    );
    expect(bpRes.status).toBe(201);

    const listBp = await worker.fetch(new Request("https://api.example/api/payroll/bulletins", { headers }), env, dummyCtx);
    expect(listBp.status).toBe(200);
    const listBpJson = (await listBp.json()) as { items: Array<{ nom_prenom: string }> };
    expect(listBpJson.items).toHaveLength(1);
    expect(listBpJson.items[0]!.nom_prenom).toBe("Amina Benali");

    const e9421Res = await worker.fetch(new Request("https://api.example/api/payroll/etat-9421?annee=2026", { headers }), env, dummyCtx);
    expect(e9421Res.status).toBe(200);
    const e9421Json = (await e9421Res.json()) as { items: unknown[]; totals: { col1: number; ir: number } };
    expect(e9421Json.items).toHaveLength(1);
    expect(e9421Json.totals.col1).toBe(800_000);
  });

  it("keeps bilan-equilibre OK when payroll net payable is posted on account 4211", () => {
    const balances = [
      { code: "6171", debitCentimes: 987_736, creditCentimes: 0 },
      { code: "4211", debitCentimes: 0, creditCentimes: 787_119 },
      { code: "4441", debitCentimes: 0, creditCentimes: 154_504 },
      { code: "44525", debitCentimes: 0, creditCentimes: 46_113 },
    ];
    const liasse = computeLiasse(balances);
    expect(liasse.bilan.ecartEquilibreCentimes).toBe(0);
    const checks = validateLiasseCrossChecks({
      liasse,
      liasse20: computeLiasse20({ balances, movements: balances }),
      balances,
    });
    expect(checks.find((c) => c.id === "bilan-equilibre")?.ok).toBe(true);
    expect(checks.every((c) => c.ok)).toBe(true);
  });
});
