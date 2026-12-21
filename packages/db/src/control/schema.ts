import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

/** Control plane — ONE database for the whole SaaS (kessef-control). */
export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(), // scrypt via @noble/hashes
  fullName: text("full_name").notNull(),
  locale: text("locale", { enum: ["fr", "ar", "en"] }).notNull().default("fr"),
  createdAt: integer("created_at").notNull(),
});

export const organizations = sqliteTable(
  "organizations",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    legalName: text("legal_name").notNull(),
    legalForm: text("legal_form", { enum: ["SARL", "SARL_AU", "SA", "SNC", "AUTO_ENTREPRENEUR", "OTHER"] }).notNull(),
    ice: text("ice").notNull(), // 15 digits
    identifiantFiscal: text("identifiant_fiscal").notNull(),
    rcNumber: text("rc_number"),
    rcCity: text("rc_city"),
    taxeProfessionnelle: text("taxe_professionnelle"),
    cnssNumber: text("cnss_number"),
    d1DatabaseId: text("d1_database_id").notNull().unique(),
    d1BindingName: text("d1_binding_name").notNull(), // e.g. TENANT_DB_001 -> wrangler binding
    plan: text("plan", { enum: ["starter", "pro", "fiduciaire"] }).notNull().default("starter"),
    status: text("status", { enum: ["active", "suspended", "archived"] }).notNull().default("active"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("idx_orgs_ice").on(t.ice)],
);

export const memberships = sqliteTable(
  "memberships",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    orgId: text("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    role: text("role", { enum: ["owner", "accountant", "fiduciaire", "viewer"] }).notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [uniqueIndex("uq_membership_user_org").on(t.userId, t.orgId)],
);

export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    activeOrgId: text("active_org_id").references(() => organizations.id, { onDelete: "set null" }),
    tokenHash: text("token_hash").notNull().unique(), // SHA-256 of the opaque cookie token
    expiresAt: integer("expires_at").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("idx_sessions_user").on(t.userId)],
);

export const ediJobs = sqliteTable(
  "edi_jobs",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["SIMPL_IS", "SIMPL_TVA", "BALANCE_PDF"] }).notNull(),
    periodCode: text("period_code").notNull(),
    status: text("status", { enum: ["queued", "processing", "done", "failed"] }).notNull(),
    r2ObjectKey: text("r2_object_key"),
    errorMessage: text("error_message"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("idx_edi_jobs_org").on(t.orgId, t.createdAt)],
);

/** Bulk Excel/CSV import jobs (processed by the import Queue consumer). */
export const importJobs = sqliteTable(
  "import_jobs",
  {
    id: text("id").primaryKey(),
    orgId: text("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["EXCEL_JOURNAL", "CSV_JOURNAL"] }).notNull().default("EXCEL_JOURNAL"),
    fiscalYear: integer("fiscal_year").notNull(),
    defaultJournalCode: text("default_journal_code"),
    r2ObjectKey: text("r2_object_key").notNull(),
    status: text("status", { enum: ["queued", "processing", "done", "failed"] }).notNull(),
    rowCount: integer("row_count"),
    groupCount: integer("group_count"),
    createdGroupCount: integer("created_group_count"),
    errorCount: integer("error_count"),
    errorMessage: text("error_message"),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("idx_import_jobs_org").on(t.orgId, t.createdAt)],
);
