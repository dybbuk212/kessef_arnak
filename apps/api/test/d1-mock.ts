/**
 * Lightweight, strict in-memory D1Database test double for `@kessef/api` route tests.
 * Handles Drizzle `drizzle-orm/d1` SELECT/UPDATE queries and raw parameterized SQL
 * used by `reports.ts`, `invoices.ts`, `exercices.ts`, and `treasury.ts`, including:
 *   - UNIQUE constraints (`uq_inv_org_seq`, `UNIQUE(org_id, invoice_number)`, `uq_journal_piece`)
 *   - `trg_block_unbalanced_post` trigger enforcement (>=2 lines, debit == credit)
 *   - Atomic `batch()` rollback on error
 */

type Row = Record<string, any>;

export interface MockDbState {
  organizations: Row[];
  fiscal_years: Row[];
  journals: Row[];
  accounts: Row[];
  journal_entries: Row[];
  entry_lines: Row[];
  invoices: Row[];
  invoice_items: Row[];
  vat_rates: Row[];
  customers: Row[];
  bank_accounts: Row[];
  bank_statement_lines: Row[];
  etat_9421: Row[];
  nextInvoiceId: number;
  nextInvoiceItemId: number;
}

export function createDefaultState(): MockDbState {
  return {
    organizations: [
      {
        id: "org-1",
        legal_name: "Atlas Négoce SARL",
        ice: "001234567000089",
        identifiant_fiscal: "12345678",
        rc_number: "98765",
        cnss_number: "4455667",
        regime_tva: "encaissement",
        fiscal_year_start_month: 1,
        city: "Casablanca",
        tenant_db_binding: "TENANT_DB_001",
        created_at: 1700000000000,
      },
    ],
    fiscal_years: [
      {
        id: "fy-2026",
        code: "2026",
        start_date: "2026-01-01",
        end_date: "2026-12-31",
        status: "open",
        closed_at: null,
      },
    ],
    journals: [
      {
        id: "j-vt",
        code: "VT",
        label_fr: "Ventes",
        type: "sales",
        next_piece_seq: 1,
        is_active: 1,
      },
      {
        id: "j-an",
        code: "AN",
        label_fr: "À-nouveaux",
        type: "opening",
        next_piece_seq: 1,
        is_active: 1,
      },
    ],
    accounts: [
      { code: "1111", label_fr: "Capital social", label_ar: null, cgnc_class: 1, normal_side: "credit", allow_direct_posting: 1, is_reconcilable: 0, vat_rate_bp: null },
      { code: "3421", label_fr: "Clients", label_ar: null, cgnc_class: 3, normal_side: "debit", allow_direct_posting: 1, is_reconcilable: 1, vat_rate_bp: null },
      { code: "4455", label_fr: "État TVA facturée", label_ar: null, cgnc_class: 4, normal_side: "credit", allow_direct_posting: 1, is_reconcilable: 0, vat_rate_bp: null },
      { code: "4456", label_fr: "État TVA due", label_ar: null, cgnc_class: 4, normal_side: "credit", allow_direct_posting: 1, is_reconcilable: 0, vat_rate_bp: null },
      { code: "4457", label_fr: "État - droits de timbre collectés", label_ar: null, cgnc_class: 4, normal_side: "credit", allow_direct_posting: 1, is_reconcilable: 0, vat_rate_bp: null },
      { code: "5141", label_fr: "Banques", label_ar: null, cgnc_class: 5, normal_side: "debit", allow_direct_posting: 1, is_reconcilable: 1, vat_rate_bp: null },
      { code: "7124", label_fr: "Ventes de services produits au Maroc", label_ar: null, cgnc_class: 7, normal_side: "credit", allow_direct_posting: 1, is_reconcilable: 0, vat_rate_bp: 2000 },
    ],
    journal_entries: [
      {
        id: "je-open-1",
        fiscal_year_id: "fy-2026",
        journal_id: "j-an",
        piece_number: "AN-2026-0001",
        entry_date: "2026-01-01",
        reference: "Capital",
        status: "posted",
        posted_at: 1735689600000,
        posted_by_user_id: "u-1",
        reversal_of_id: null,
        audit_hash: "abc",
        created_at: 1735689600000,
      },
    ],
    entry_lines: [
      { id: "el-1", entry_id: "je-open-1", line_order: 1, account_code: "5141", label: "Apport capital", debit_centimes: 10000000, credit_centimes: 0, tiers_id: null, due_date: null, lettrage_code: null },
      { id: "el-2", entry_id: "je-open-1", line_order: 2, account_code: "1111", label: "Capital social", debit_centimes: 0, credit_centimes: 10000000, tiers_id: null, due_date: null, lettrage_code: null },
    ],
    invoices: [],
    invoice_items: [],
    vat_rates: [
      { id: 1, code: "TVA20", rate_bp: 2000, label_fr: "Taux normal 20%", cgi_article: "Art. 98", regime: "NORMAL", cgnc_collected_account: "4455", is_active: 1 },
      { id: 2, code: "EXO", rate_bp: 0, label_fr: "Exonéré", cgi_article: "Art. 92", regime: "EXONERE", cgnc_collected_account: null, is_active: 1 },
    ],
    customers: [
      { id: "cust-1", org_id: "org-1", code: "CLI-001", name: "Rif Tech SARL", ice: "009988776000011", identifiant_fiscal: "99887766", city: "Tanger", email: "facture@riftech.ma", is_active: 1 },
    ],
    bank_accounts: [
      { id: "ba-1", code: "BQ-AWB-001", label: "Attijariwafa Bank MAD", bank_name: "Attijariwafa Bank", account_number_masked: "•••• 2345", gl_account_code: "5141", currency: "MAD", is_active: 1, created_at: 1735689600000 },
    ],
    bank_statement_lines: [
      { id: "bsl-1", bank_account_id: "ba-1", value_date: "2026-01-10", label: "Apport capital", amount_centimes: 10000000, reference: "EXT-1", external_id: "E1", import_batch_id: null, matched_ledger_line_id: "el-1", lettrage_code: "AA", created_at: 1736467200000 },
      { id: "bsl-2", bank_account_id: "ba-1", value_date: "2026-02-12", label: "Frais bancaires", amount_centimes: -15000, reference: "EXT-2", external_id: "E2", import_batch_id: null, matched_ledger_line_id: null, lettrage_code: null, created_at: 1739318400000 },
    ],
    etat_9421: [],
    nextInvoiceId: 1,
    nextInvoiceItemId: 1,
  };
}

function normalizeSql(sql: string): string {
  return sql.replace(/\s+/g, " ").trim();
}

function extractSelectCols(sql: string): string[] {
  const m = sql.match(/^select\s+(.*?)\s+from\s+/i);
  if (!m) return [];
  const raw = m[1].trim();
  if (raw === "*") return [];
  return raw.split(",").map((part) => {
    const asMatch = part.match(/\bas\s+"?([a-zA-Z0-9_]+)"?$/i);
    if (asMatch) return asMatch[1];
    const clean = part.trim().replace(/^"|"$/g, "");
    const parts = clean.split(".");
    return parts[parts.length - 1].replace(/^"|"$/g, "");
  });
}

function projectRows(rows: Row[], cols: string[], table?: string): Row[] {
  if (cols.length === 0) return rows.map((r) => ({ ...r }));
  return rows.map((r) => {
    const out: Row = {};
    for (const c of cols) out[c] = r[c] ?? null;
    if (table === "organizations") return out;
    return out;
  });
}

function toRawRows(rows: Row[], cols: string[]): unknown[][] {
  if (cols.length === 0) return rows.map((r) => Object.values(r));
  return rows.map((r) => cols.map((c) => (r[c] === undefined ? null : r[c])));
}

function cloneState(s: MockDbState): MockDbState {
  return structuredClone(s);
}

function parseBoolOrNum(v: any) {
  if (typeof v === "boolean") return v ? 1 : 0;
  return v;
}

export function createMockD1(state: MockDbState): D1Database {
  function exec(sqlRaw: string, params: any[], target: MockDbState): {
    results: Row[];
    cols: string[];
    meta: { changes: number; last_row_id: number };
  } {
    const sql = normalizeSql(sqlRaw);
    const low = sql.toLowerCase();
    const bindVals = params.map(parseBoolOrNum);

    // ---- Drizzle SELECTs ----
    if (low.startsWith("select ") && low.includes('from "organizations"')) {
      const id = bindVals[0];
      const rows = target.organizations.filter((o) => o.id === id);
      const cols = extractSelectCols(sql);
      return { results: projectRows(rows, cols, "organizations"), cols, meta: { changes: 0, last_row_id: 0 } };
    }

    if (low.startsWith("select ") && low.includes('from "fiscal_years"')) {
      let rows = [...target.fiscal_years];
      if (low.includes('where "fiscal_years"."id" = ?') || low.includes("where id = ?")) {
        rows = rows.filter((r) => r.id === bindVals[0]);
      }
      if (low.includes("order by") && low.includes("desc")) {
        rows.sort((a, b) => b.start_date.localeCompare(a.start_date));
      }
      const cols = extractSelectCols(sql);
      return { results: projectRows(rows, cols), cols, meta: { changes: 0, last_row_id: 0 } };
    }

    if (low.startsWith("select ") && low.includes('from "accounts"')) {
      const cols = extractSelectCols(sql);
      return { results: projectRows(target.accounts, cols), cols, meta: { changes: 0, last_row_id: 0 } };
    }

    if (low.startsWith("select ") && low.includes('from "bank_accounts"')) {
      let rows = [...target.bank_accounts];
      const wherePart = low.split(" where ")[1] ?? "";
      if (wherePart.includes("is_active")) {
        rows = rows.filter((r) => Number(r.is_active) === Number(bindVals[0] ?? 1));
      }
      const cols = extractSelectCols(sql);
      return { results: projectRows(rows, cols), cols, meta: { changes: 0, last_row_id: 0 } };
    }

    if (low.startsWith("select ") && low.includes('from "bank_statement_lines"')) {
      let rows = [...target.bank_statement_lines];
      const wherePart = low.split(" where ")[1] ?? "";
      let pi = 0;
      if (wherePart.includes("bank_account_id")) {
        const baId = bindVals[pi++];
        rows = rows.filter((r) => r.bank_account_id === baId);
      }
      if (low.includes("order by") && low.includes("value_date")) {
        rows.sort((a, b) => b.value_date.localeCompare(a.value_date));
      }
      if (low.includes("limit ?")) {
        rows = rows.slice(0, Number(bindVals[bindVals.length - 1]));
      }
      const cols = extractSelectCols(sql);
      return { results: projectRows(rows, cols), cols, meta: { changes: 0, last_row_id: 0 } };
    }

    if (low.startsWith("select ") && low.includes('from "entry_lines"') && low.includes('inner join "journal_entries"')) {
      // postedLinesInRange or treasury GL balance
      let statusFilter: string | null = null;
      let gteDate: string | null = null;
      let lteDate: string | null = null;
      let pi = 0;
      if (low.includes('"status" = ?')) statusFilter = bindVals[pi++];
      if (low.includes('"entry_date" >= ?')) gteDate = bindVals[pi++];
      if (low.includes('"entry_date" <= ?')) lteDate = bindVals[pi++];

      const jeById = new Map(target.journal_entries.map((j) => [j.id, j]));
      const joined: Row[] = [];
      for (const el of target.entry_lines) {
        const je = jeById.get(el.entry_id);
        if (!je) continue;
        if (statusFilter && je.status !== statusFilter) continue;
        if (gteDate && je.entry_date < gteDate) continue;
        if (lteDate && je.entry_date > lteDate) continue;
        joined.push({
          ...el,
          entry_date: je.entry_date,
          piece_number: je.piece_number,
          journal_id: je.journal_id,
        });
      }
      if (low.includes("order by")) {
        joined.sort((a, b) => a.entry_date.localeCompare(b.entry_date) || a.line_order - b.line_order);
      }
      const cols = extractSelectCols(sql);
      return { results: projectRows(joined, cols), cols, meta: { changes: 0, last_row_id: 0 } };
    }

    // ---- Drizzle UPDATE fiscal_years ----
    if (low.startsWith('update "fiscal_years" set')) {
      const [status, closedAt, id] = bindVals;
      let changes = 0;
      for (const fy of target.fiscal_years) {
        if (fy.id === id) {
          fy.status = status;
          fy.closed_at = closedAt;
          changes++;
        }
      }
      return { results: [], cols: [], meta: { changes, last_row_id: 0 } };
    }

    // ---- Raw SQL: vat_rates / customers ----
    if (low.includes("from vat_rates")) {
      const rows = target.vat_rates.filter((r) => r.is_active === 1).sort((a, b) => b.rate_bp - a.rate_bp);
      return { results: rows, cols: [], meta: { changes: 0, last_row_id: 0 } };
    }
    if (low.startsWith("select ") && low.includes("from customers") && low.includes("where id = ?")) {
      const [id, orgId] = bindVals;
      return {
        results: target.customers.filter((c) => c.id === id && c.org_id === orgId),
        cols: [],
        meta: { changes: 0, last_row_id: 0 },
      };
    }
    if (low.startsWith("select ") && low.includes("from customers")) {
      const [orgId] = bindVals;
      return {
        results: target.customers.filter((c) => c.org_id === orgId && c.is_active === 1),
        cols: [],
        meta: { changes: 0, last_row_id: 0 },
      };
    }
    if (low.startsWith("insert into customers")) {
      const [id, org_id, code, name, ice, identifiant_fiscal, city, email] = bindVals;
      if (target.customers.some((c) => c.org_id === org_id && c.code === code)) {
        throw new Error("UNIQUE constraint failed: customers.org_id, customers.code");
      }
      target.customers.push({ id, org_id, code, name, ice, identifiant_fiscal, city, email, is_active: 1 });
      return { results: [], cols: [], meta: { changes: 1, last_row_id: target.customers.length } };
    }

    // ---- Raw SQL: SIMPL TVA invoice_items aggregation ----
    if (low.includes("from invoice_items ii join invoices i on i.id = ii.invoice_id")) {
      const [orgId, likePattern] = bindVals;
      const prefix = String(likePattern).replace(/%$/, "");
      const validStatuses = new Set(["ISSUED", "SENT", "PARTIALLY_PAID", "PAID"]);
      const matchingIds = new Set(
        target.invoices
          .filter((inv) => inv.org_id === orgId && validStatuses.has(inv.status) && inv.issue_date.startsWith(prefix))
          .map((inv) => inv.id),
      );
      const groups = new Map<string, { category: string; rate_bp: number; base_ht_centimes: number; tva_centimes: number }>();
      for (const ii of target.invoice_items) {
        if (!matchingIds.has(ii.invoice_id)) continue;
        const key = `${ii.vat_category_code}:${ii.vat_rate_bp}`;
        const cur = groups.get(key) ?? { category: ii.vat_category_code, rate_bp: ii.vat_rate_bp, base_ht_centimes: 0, tva_centimes: 0 };
        cur.base_ht_centimes += ii.line_total_ht_centimes;
        cur.tva_centimes += ii.vat_amount_centimes;
        groups.set(key, cur);
      }
      const rows = [...groups.values()].sort((a, b) => b.rate_bp - a.rate_bp);
      return { results: rows, cols: [], meta: { changes: 0, last_row_id: 0 } };
    }

    // ---- Raw SQL: etat_9421 checks ----
    if (low.includes("from etat_9421")) {
      const [exId] = bindVals;
      const rows = target.etat_9421.filter((r) => r.exercice_id === exId);
      let anomalies = 0;
      if (low.includes("col_5_revenu_brut_imposable_centimes - (col_1_montant_brut_centimes")) {
        anomalies = rows.filter(
          (r) =>
            Math.abs(
              r.col_5_revenu_brut_imposable_centimes -
                (r.col_1_montant_brut_centimes +
                  r.col_2_avantages_nature_centimes +
                  r.col_3_indemnites_frais_pro_centimes -
                  r.col_4_elements_exoneres_centimes),
            ) > 1,
        ).length;
      } else {
        anomalies = rows.filter(
          (r) =>
            Math.abs(
              r.col_11_revenu_net_imposable_centimes -
                (r.col_5_revenu_brut_imposable_centimes -
                  r.col_7_frais_professionnels_centimes -
                  r.col_8_cotisations_retraite_centimes -
                  r.col_9_autres_retenues_centimes -
                  r.col_10_echeances_prelevees_centimes),
            ) > 1,
        ).length;
      }
      return { results: [{ n: anomalies }], cols: [], meta: { changes: 0, last_row_id: 0 } };
    }

    // ---- Raw SQL: invoices ----
    if (low.includes("coalesce(max(cast(substr(invoice_number, 10) as integer)), 0)")) {
      const [orgId, likePattern] = bindVals;
      const prefix = String(likePattern).replace(/%$/, "");
      let maxN = 0;
      for (const inv of target.invoices) {
        if (inv.org_id === orgId && inv.invoice_number.startsWith(prefix)) {
          const n = Number(inv.invoice_number.slice(9)) || 0;
          if (n > maxN) maxN = n;
        }
      }
      return { results: [{ n: maxN }], cols: [], meta: { changes: 0, last_row_id: 0 } };
    }
    if (low.includes("select coalesce(max(issue_seq), 0) + 1 as next_seq from invoices")) {
      const [orgId] = bindVals;
      let maxSeq = 0;
      for (const inv of target.invoices) {
        if (inv.org_id === orgId && inv.issue_seq != null && inv.issue_seq > maxSeq) maxSeq = inv.issue_seq;
      }
      return { results: [{ next_seq: maxSeq + 1 }], cols: [], meta: { changes: 0, last_row_id: 0 } };
    }
    if (low.includes("select einv_hash_sha256 from invoices")) {
      const [orgId] = bindVals;
      const issued = target.invoices
        .filter((inv) => inv.org_id === orgId && inv.issue_seq != null)
        .sort((a, b) => b.issue_seq - a.issue_seq);
      return { results: issued.slice(0, 1).map((i) => ({ einv_hash_sha256: i.einv_hash_sha256 })), cols: [], meta: { changes: 0, last_row_id: 0 } };
    }
    if (low.startsWith("select * from invoices where id = ? and org_id = ? and status = 'draft'")) {
      const [id, orgId] = bindVals;
      return {
        results: target.invoices.filter((i) => i.id === Number(id) && i.org_id === orgId && i.status === "DRAFT"),
        cols: [],
        meta: { changes: 0, last_row_id: 0 },
      };
    }
    if (low.startsWith("select * from invoices where id = ? and org_id = ?")) {
      const [id, orgId] = bindVals;
      return {
        results: target.invoices.filter((i) => i.id === Number(id) && i.org_id === orgId),
        cols: [],
        meta: { changes: 0, last_row_id: 0 },
      };
    }
    if (low.startsWith("select * from invoices where org_id = ?")) {
      let rows = target.invoices.filter((i) => i.org_id === bindVals[0]);
      if (low.includes("and status = ?")) rows = rows.filter((i) => i.status === bindVals[1]);
      rows.sort((a, b) => b.issue_date.localeCompare(a.issue_date) || b.id - a.id);
      return { results: rows, cols: [], meta: { changes: 0, last_row_id: 0 } };
    }
    if (low.startsWith("insert into invoices")) {
      const [
        org_id, invoice_number, invoice_type, issue_date, due_date,
        seller_name, seller_ice, seller_address, buyer_name, buyer_ice,
        total_ht_centimes, total_tva_centimes, total_ttc_centimes,
        stamp_duty_centimes, grand_total_centimes, payment_method, notes_fr,
      ] = bindVals;
      if (target.invoices.some((i) => i.org_id === org_id && i.invoice_number === invoice_number)) {
        throw new Error("UNIQUE constraint failed: invoices.org_id, invoices.invoice_number");
      }
      const id = target.nextInvoiceId++;
      target.invoices.push({
        id,
        org_id,
        invoice_number,
        invoice_type,
        status: "DRAFT",
        issue_date,
        issue_seq: null,
        due_date,
        seller_name,
        seller_ice,
        seller_address,
        buyer_name,
        buyer_ice,
        currency: "MAD",
        total_ht_centimes,
        total_tva_centimes,
        total_ttc_centimes,
        stamp_duty_centimes,
        grand_total_centimes,
        payment_method,
        einv_uuid: null,
        einv_format: "UBL_2.1",
        einv_hash_sha256: null,
        einv_previous_hash: null,
        einv_dgi_status: "PENDING",
        notes_fr,
      });
      return { results: [], cols: [], meta: { changes: 1, last_row_id: id } };
    }
    if (low.startsWith("delete from invoices where id = ? and org_id = ? and status = 'draft'")) {
      const [id, orgId] = bindVals;
      const before = target.invoices.length;
      target.invoices = target.invoices.filter((i) => !(i.id === Number(id) && i.org_id === orgId && i.status === "DRAFT"));
      const deleted = before - target.invoices.length;
      if (deleted > 0) target.invoice_items = target.invoice_items.filter((it) => it.invoice_id !== Number(id));
      return { results: [], cols: [], meta: { changes: deleted, last_row_id: 0 } };
    }
    if (low.startsWith("update invoices set status = 'issued'")) {
      const [issue_seq, einv_uuid, einv_hash_sha256, einv_previous_hash, id, org_id] = bindVals;
      const inv = target.invoices.find((i) => i.id === Number(id) && i.org_id === org_id && i.status === "DRAFT");
      if (!inv) return { results: [], cols: [], meta: { changes: 0, last_row_id: 0 } };
      if (target.invoices.some((i) => i.org_id === org_id && i.issue_seq === issue_seq)) {
        throw new Error("UNIQUE constraint failed: uq_inv_org_seq");
      }
      inv.status = "ISSUED";
      inv.issue_seq = issue_seq;
      inv.einv_uuid = einv_uuid;
      inv.einv_hash_sha256 = einv_hash_sha256;
      inv.einv_previous_hash = einv_previous_hash;
      inv.einv_dgi_status = "SUBMITTED";
      return { results: [], cols: [], meta: { changes: 1, last_row_id: 0 } };
    }

    // ---- Raw SQL: invoice_items ----
    if (low.startsWith("insert into invoice_items")) {
      const [
        invoice_id, line_number, item_code, item_name_fr, quantity_milli,
        unit_price_ht_centimes, line_total_ht_centimes, vat_rate_id, vat_code,
        vat_rate_bp, vat_category_code, vat_amount_centimes, line_total_ttc_centimes,
        cgnc_revenue_account, cgnc_collected_account, tax_exemption_reason_fr,
      ] = bindVals;
      const id = target.nextInvoiceItemId++;
      target.invoice_items.push({
        id, invoice_id, line_number, item_code, item_name_fr, quantity_milli,
        unit_price_ht_centimes, line_total_ht_centimes, vat_rate_id, vat_code,
        vat_rate_bp, vat_category_code, vat_amount_centimes, line_total_ttc_centimes,
        cgnc_revenue_account, cgnc_collected_account, tax_exemption_reason_fr,
      });
      return { results: [], cols: [], meta: { changes: 1, last_row_id: id } };
    }
    if (low.includes("from invoice_items where invoice_id = ?")) {
      const [invId] = bindVals;
      const rows = target.invoice_items
        .filter((it) => it.invoice_id === Number(invId))
        .sort((a, b) => a.line_number - b.line_number);
      return { results: rows, cols: [], meta: { changes: 0, last_row_id: 0 } };
    }

    // ---- Raw SQL: fiscal_years / journals / accounts lookups in invoices.ts ----
    if (low.includes("from fiscal_years where start_date <= ? and end_date >= ? and status = 'open'")) {
      const [d1, d2] = bindVals;
      return {
        results: target.fiscal_years.filter((f) => f.start_date <= d1 && f.end_date >= d2 && f.status === "open"),
        cols: [],
        meta: { changes: 0, last_row_id: 0 },
      };
    }
    if (low.includes("from journals where (type = 'sales' or code = 'vt')")) {
      return {
        results: target.journals.filter((j) => (j.type === "sales" || j.code === "VT") && j.is_active === 1),
        cols: [],
        meta: { changes: 0, last_row_id: 0 },
      };
    }
    if (low.includes("from accounts where code in ('4457', '4456', '7127')")) {
      const order = ["4457", "4456", "7127"];
      const matches = target.accounts
        .filter((a) => order.includes(a.code))
        .sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code));
      return { results: matches.slice(0, 1).map((a) => ({ code: a.code })), cols: [], meta: { changes: 0, last_row_id: 0 } };
    }

    // ---- Raw SQL: journal_entries / entry_lines / journals updates ----
    if (low.startsWith("insert into journal_entries")) {
      const [id, fiscal_year_id, journal_id, piece_number, entry_date, reference, created_at] = bindVals;
      if (target.journal_entries.some((e) => e.fiscal_year_id === fiscal_year_id && e.journal_id === journal_id && e.piece_number === piece_number)) {
        throw new Error("UNIQUE constraint failed: uq_journal_piece");
      }
      target.journal_entries.push({
        id, fiscal_year_id, journal_id, piece_number, entry_date, reference, status: "draft",
        posted_at: null, posted_by_user_id: null, reversal_of_id: null, audit_hash: null, created_at,
      });
      return { results: [], cols: [], meta: { changes: 1, last_row_id: 0 } };
    }
    if (low.startsWith("insert into entry_lines")) {
      const [id, entry_id, line_order, account_code, label, debit_centimes, credit_centimes] = bindVals;
      target.entry_lines.push({
        id, entry_id, line_order, account_code, label, debit_centimes, credit_centimes,
        tiers_id: null, due_date: null, lettrage_code: null,
      });
      return { results: [], cols: [], meta: { changes: 1, last_row_id: 0 } };
    }
    if (low.startsWith("update journals set next_piece_seq = next_piece_seq + 1")) {
      const [id, expectedSeq] = bindVals;
      const j = target.journals.find((x) => x.id === id && Number(x.next_piece_seq) === Number(expectedSeq));
      if (!j) return { results: [], cols: [], meta: { changes: 0, last_row_id: 0 } };
      j.next_piece_seq = Number(j.next_piece_seq) + 1;
      return { results: [], cols: [], meta: { changes: 1, last_row_id: 0 } };
    }
    if (low.startsWith("update journal_entries set status = 'posted'")) {
      const [posted_at, posted_by_user_id, audit_hash, id] = bindVals;
      const je = target.journal_entries.find((e) => e.id === id);
      if (!je) return { results: [], cols: [], meta: { changes: 0, last_row_id: 0 } };
      if (je.status === "draft") {
        // Enforce trg_block_unbalanced_post!
        const lines = target.entry_lines.filter((l) => l.entry_id === id);
        if (lines.length < 2) throw new Error("ENTRY_REQUIRES_AT_LEAST_TWO_LINES");
        const diff = lines.reduce((s, l) => s + l.debit_centimes - l.credit_centimes, 0);
        if (diff !== 0) throw new Error("ENTRY_UNBALANCED");
      }
      je.status = "posted";
      je.posted_at = posted_at;
      je.posted_by_user_id = posted_by_user_id;
      je.audit_hash = audit_hash;
      return { results: [], cols: [], meta: { changes: 1, last_row_id: 0 } };
    }

    throw new Error(`Unsupported mock SQL query: ${sql}`);
  }

  function makeStmt(sql: string, params: any[] = []): D1PreparedStatement & { _sql: string; _params: any[] } {
    const stmt: any = {
      _sql: sql,
      _params: params,
      bind(...args: any[]) {
        return makeStmt(sql, args);
      },
      async first(col?: string) {
        const res = exec(sql, params, state);
        const row = res.results[0] ?? null;
        if (!row) return null;
        return col ? row[col] : row;
      },
      async all() {
        const res = exec(sql, params, state);
        return { success: true, results: res.results, meta: res.meta };
      },
      async raw() {
        const res = exec(sql, params, state);
        return toRawRows(res.results, res.cols);
      },
      async run() {
        const res = exec(sql, params, state);
        return { success: true, results: res.results, meta: res.meta };
      },
    };
    return stmt;
  }

  const mock: any = {
    prepare(sql: string) {
      return makeStmt(sql);
    },
    async batch(statements: Array<{ _sql: string; _params: any[] }>) {
      const snapshot = cloneState(state);
      try {
        const out = [];
        for (const st of statements) {
          const res = exec(st._sql, st._params, snapshot);
          out.push({ success: true, results: res.results, meta: res.meta });
        }
        // Commit snapshot back to state
        Object.assign(state, snapshot);
        return out;
      } catch (err) {
        // Atomic rollback: leave state untouched
        throw err;
      }
    },
    async exec() {
      return { count: 0, duration: 0 };
    },
    async dump() {
      return new ArrayBuffer(0);
    },
  };

  return mock as D1Database;
}
