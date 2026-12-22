import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

/**
 * Tenant plane — ONE D1 database per company, containing that company's books.
 * Every money field is an INTEGER number of centimes (100 = 1,00 MAD).
 */

export const fiscalYears = sqliteTable("fiscal_years", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(), // "2026"
  startDate: text("start_date").notNull(),
  endDate: text("end_date").notNull(),
  status: text("status", { enum: ["open", "closing", "closed"] }).notNull().default("open"),
  closedAt: integer("closed_at"),
});

export const journals = sqliteTable("journals", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(), // AC, VT, BQ, CA, OD, AN
  label: text("label").notNull(),
  type: text("type", { enum: ["purchase", "sales", "bank", "cash", "misc", "opening"] }).notNull(),
  defaultAccountCode: text("default_account_code"),
  nextPieceSeq: integer("next_piece_seq").notNull().default(1),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
});

export const accounts = sqliteTable(
  "accounts",
  {
    code: text("code").primaryKey(), // CGNC, e.g. "3421", "4455", "7126"
    labelFr: text("label_fr").notNull(),
    labelAr: text("label_ar"),
    cgncClass: integer("cgnc_class").notNull(), // 1..9
    normalSide: text("normal_side", { enum: ["debit", "credit"] }).notNull(),
    allowDirectPosting: integer("allow_direct_posting", { mode: "boolean" }).notNull().default(true),
    isReconcilable: integer("is_reconcilable", { mode: "boolean" }).notNull().default(false),
    vatRateBp: integer("vat_rate_bp"), // 2000 = 20%, 1000 = 10%, 700 = 7%, 0 = export
  },
  (t) => [
    check("chk_cgnc_class", sql`${t.cgncClass} BETWEEN 1 AND 9`),
    index("idx_accounts_class").on(t.cgncClass),
  ],
);

export const tiers = sqliteTable(
  "tiers",
  {
    id: text("id").primaryKey(),
    kind: text("kind", { enum: ["client", "supplier", "both"] }).notNull(),
    name: text("name").notNull(),
    ice: text("ice"),
    identifiantFiscal: text("identifiant_fiscal"),
    accountCode: text("account_code").notNull().references(() => accounts.code),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("idx_tiers_ice").on(t.ice)],
);

export const journalEntries = sqliteTable(
  "journal_entries",
  {
    id: text("id").primaryKey(),
    fiscalYearId: text("fiscal_year_id").notNull().references(() => fiscalYears.id),
    journalId: text("journal_id").notNull().references(() => journals.id),
    pieceNumber: text("piece_number").notNull(),
    entryDate: text("entry_date").notNull(), // ISO YYYY-MM-DD (UI accepts JJMM)
    reference: text("reference"),
    attachmentR2Key: text("attachment_r2_key"),
    reversesEntryId: text("reverses_entry_id"),
    status: text("status", { enum: ["draft", "posted"] }).notNull().default("draft"),
    postedAt: integer("posted_at"),
    postedByUserId: text("posted_by_user_id"),
    auditHash: text("audit_hash"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("uq_journal_piece").on(t.fiscalYearId, t.journalId, t.pieceNumber),
    index("idx_entries_date").on(t.entryDate),
    index("idx_entries_status").on(t.status),
    uniqueIndex("uq_journal_entry_reversal").on(t.reversesEntryId),
  ],
);

export const entryLines = sqliteTable(
  "entry_lines",
  {
    id: text("id").primaryKey(),
    entryId: text("entry_id").notNull().references(() => journalEntries.id, { onDelete: "cascade" }),
    lineOrder: integer("line_order").notNull(),
    accountCode: text("account_code").notNull().references(() => accounts.code),
    tiersId: text("tiers_id").references(() => tiers.id),
    label: text("label").notNull(),
    debitCentimes: integer("debit_centimes").notNull().default(0),
    creditCentimes: integer("credit_centimes").notNull().default(0),
    lettrageCode: text("lettrage_code"),
    vatCode: text("vat_code"),
    dueDate: text("due_date"),
  },
  (t) => [
    check(
      "chk_one_sided_positive",
      sql`(${t.debitCentimes} > 0 AND ${t.creditCentimes} = 0) OR (${t.creditCentimes} > 0 AND ${t.debitCentimes} = 0)`,
    ),
    index("idx_lines_entry").on(t.entryId, t.lineOrder),
    index("idx_lines_account").on(t.accountCode),
    index("idx_lines_lettrage").on(t.accountCode, t.lettrageCode),
  ],
);

/** Bank reconciliation: one row per bank/cash account (GL 5141/5161/5541…). */
export const bankAccounts = sqliteTable("bank_accounts", {
  id: text("id").primaryKey(),
  code: text("code").notNull().unique(), // e.g. "BQ-ATLAS-001"
  label: text("label").notNull(),
  bankName: text("bank_name"),
  accountNumberMasked: text("account_number_masked"), // e.g. "•••• 4832" — never store full PAN in v1
  glAccountCode: text("gl_account_code")
    .notNull()
    .references(() => accounts.code),
  currency: text("currency").notNull().default("MAD"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at").notNull(),
});

/** One imported statement line. amountCentimes is SIGNED from the bank point of view (+ in / − out). */
export const bankStatementLines = sqliteTable(
  "bank_statement_lines",
  {
    id: text("id").primaryKey(),
    bankAccountId: text("bank_account_id")
      .notNull()
      .references(() => bankAccounts.id, { onDelete: "cascade" }),
    valueDate: text("value_date").notNull(), // ISO YYYY-MM-DD
    label: text("label").notNull(),
    amountCentimes: integer("amount_centimes").notNull(), // signed, never absolute-valued here
    reference: text("reference"),
    externalId: text("external_id"), // bank's own id when provided (dedupe on re-import)
    importBatchId: text("import_batch_id"),
    matchedLedgerLineId: text("matched_ledger_line_id").references(() => entryLines.id, {
      onDelete: "set null",
    }),
    lettrageCode: text("lettrage_code"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [
    index("idx_bank_lines_unmatched").on(t.bankAccountId, t.matchedLedgerLineId),
    index("idx_bank_lines_date").on(t.valueDate),
    uniqueIndex("uq_bank_external").on(t.bankAccountId, t.externalId),
  ],
);
