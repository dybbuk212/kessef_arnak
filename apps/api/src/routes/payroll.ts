import { Hono } from "hono";
import { z } from "zod";
import {
  buildPayrollJournalLines,
  computeEtat9421,
  computePayroll,
  type PayrollPrimeInput,
} from "@kessef/ma-payroll";
import { zodIssues, type AppEnv } from "../env";
import { requireRole } from "../middleware/auth";

export const payrollRoute = new Hono<AppEnv>();
const writeGuard = requireRole("owner", "accountant", "fiduciaire");

const primeSchema = z.object({
  name: z.string().min(1).max(200),
  amountCentimes: z.number().int().nonnegative(),
  exonereeCNSS: z.boolean().default(false),
  exonereeIR: z.boolean().default(false),
});

const calculateSchema = z.object({
  salaireBaseCentimes: z.number().int().positive(),
  primes: z.array(primeSchema).max(50).optional(),
  nbEnfants: z.number().int().min(0).max(20).default(0),
  dateEmbauche: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  referenceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  creditLogementMensuelCentimes: z.number().int().nonnegative().optional(),
  retraiteComplementaireCentimes: z.number().int().nonnegative().optional(),
  avantagesNatureCentimes: z.number().int().nonnegative().optional(),
  indemnitesFraisProCentimes: z.number().int().nonnegative().optional(),
  employeeName: z.string().max(120).optional(),
});

const createEmployeSchema = z.object({
  matricule: z.string().trim().min(1).max(40),
  nomPrenom: z.string().trim().min(1).max(160),
  cin: z.string().trim().max(30).optional().nullable(),
  cnssNum: z.string().trim().max(40).optional().nullable(),
  situationFamiliale: z.enum(["C", "M", "D", "V"]).optional().nullable(),
  nbEnfants: z.number().int().min(0).max(20).default(0),
  dateEmbauche: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  salaireBaseCentimes: z.number().int().nonnegative(),
});

const createBulletinSchema = calculateSchema.extend({
  employeId: z.string().min(1),
  exerciceId: z.string().min(1).optional().nullable(),
  mois: z.number().int().min(1).max(12),
  annee: z.number().int().min(2000).max(2100),
});

payrollRoute.get("/employes", async (c) => {
  const db = c.get("tenantDb");
  const res = await db
    .prepare(
      `SELECT id, matricule, nom_prenom, cin, cnss_num, situation_familiale,
              nb_enfants, date_embauche, salaire_base_centimes, created_at
       FROM employes
       ORDER BY nom_prenom ASC`,
    )
    .all<Record<string, unknown>>();
  return c.json({ items: res.results ?? [] });
});

payrollRoute.post("/employes", writeGuard, async (c) => {
  const parsed = createEmployeSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ code: "VALIDATION_ERROR", message: "Données employé invalides.", ...zodIssues(parsed.error) }, 400);
  }
  const d = parsed.data;
  const id = crypto.randomUUID();
  const db = c.get("tenantDb");
  try {
    await db
      .prepare(
        `INSERT INTO employes (
           id, matricule, nom_prenom, cin, cnss_num, situation_familiale,
           nb_enfants, date_embauche, salaire_base_centimes
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        d.matricule,
        d.nomPrenom,
        d.cin ?? null,
        d.cnssNum ?? null,
        d.situationFamiliale ?? null,
        d.nbEnfants,
        d.dateEmbauche ?? null,
        d.salaireBaseCentimes,
      )
      .run();
    return c.json({ id, ...d }, 201);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (msg.includes("UNIQUE")) {
      return c.json({ code: "DUPLICATE_EMPLOYE", message: "Un employé avec ce matricule ou CIN existe déjà." }, 409);
    }
    return c.json({ code: "EMPLOYE_CREATE_FAILED", message: msg || "Impossible de créer l'employé." }, 500);
  }
});

/** Stateless Moroccan payroll calculation (CNSS 4.48% capped, AMO 2.26%, IR 2026, État 9421). */
payrollRoute.post("/calculate", async (c) => {
  const parsed = calculateSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ code: "VALIDATION_ERROR", message: "Paramètres de paie invalides.", ...zodIssues(parsed.error) }, 400);
  }
  const d = parsed.data;
  const input = {
    salaireBaseCentimes: d.salaireBaseCentimes,
    primes: (d.primes ?? []) as PayrollPrimeInput[],
    nbEnfants: d.nbEnfants,
    dateEmbauche: d.dateEmbauche,
    referenceDate: d.referenceDate,
    creditLogementMensuelCentimes: d.creditLogementMensuelCentimes,
    retraiteComplementaireCentimes: d.retraiteComplementaireCentimes,
    avantagesNatureCentimes: d.avantagesNatureCentimes,
    indemnitesFraisProCentimes: d.indemnitesFraisProCentimes,
  };
  const result = computePayroll(input);
  const etat9421 = computeEtat9421(input);
  const journalLines = buildPayrollJournalLines(result, d.employeeName || "Salarié");
  return c.json({ result, etat9421, journalLines });
});

payrollRoute.get("/bulletins", async (c) => {
  const db = c.get("tenantDb");
  const anneeRaw = c.req.query("annee");
  const moisRaw = c.req.query("mois");
  const filters: string[] = [];
  const params: unknown[] = [];
  if (anneeRaw && /^\d{4}$/.test(anneeRaw)) {
    filters.push("b.annee = ?");
    params.push(Number(anneeRaw));
  }
  if (moisRaw && /^(?:[1-9]|1[0-2])$/.test(moisRaw)) {
    filters.push("b.mois = ?");
    params.push(Number(moisRaw));
  }
  const where = filters.length > 0 ? `WHERE ${filters.join(" AND ")}` : "";
  const res = await db
    .prepare(
      `SELECT b.*, e.nom_prenom, e.matricule
       FROM bulletins_paie b
       JOIN employes e ON e.id = b.employe_id
       ${where}
       ORDER BY b.annee DESC, b.mois DESC, e.nom_prenom ASC
       LIMIT 500`,
    )
    .bind(...params)
    .all<Record<string, unknown>>();
  return c.json({ items: res.results ?? [] });
});

/** Save a monthly payslip + synchronized État 9421 row in one atomic D1 batch(). */
payrollRoute.post("/bulletins", writeGuard, async (c) => {
  const parsed = createBulletinSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ code: "VALIDATION_ERROR", message: "Données bulletin invalides.", ...zodIssues(parsed.error) }, 400);
  }
  const d = parsed.data;
  const db = c.get("tenantDb");

  const emp = await db
    .prepare(`SELECT id, nom_prenom FROM employes WHERE id = ?`)
    .bind(d.employeId)
    .first<{ id: string; nom_prenom: string }>();
  if (!emp) {
    return c.json({ code: "EMPLOYE_NOT_FOUND", message: "Employé introuvable." }, 404);
  }

  const refDate = d.referenceDate ?? `${d.annee}-${String(d.mois).padStart(2, "0")}-28`;
  const etat = computeEtat9421({
    salaireBaseCentimes: d.salaireBaseCentimes,
    primes: (d.primes ?? []) as PayrollPrimeInput[],
    nbEnfants: d.nbEnfants,
    dateEmbauche: d.dateEmbauche,
    referenceDate: refDate,
    creditLogementMensuelCentimes: d.creditLogementMensuelCentimes,
    retraiteComplementaireCentimes: d.retraiteComplementaireCentimes,
    avantagesNatureCentimes: d.avantagesNatureCentimes,
    indemnitesFraisProCentimes: d.indemnitesFraisProCentimes,
  });
  const p = etat.payroll;
  const primesSum = (d.primes ?? []).reduce((s, x) => s + x.amountCentimes, 0);
  const cnssPatronal = Math.round((p.baseCnssCentimes * 898) / 10_000);
  const amoPatronal = Math.round((p.brutGlobalCentimes * 452) / 10_000);
  const tfp = Math.max(0, p.cotisationsPatronalesCentimes - cnssPatronal - amoPatronal);

  const bulletinId = `bp_${d.employeId}_${d.annee}_${String(d.mois).padStart(2, "0")}`;
  const e9421Id = `e9421_${d.employeId}_${d.annee}_${String(d.mois).padStart(2, "0")}`;
  const exerciceId = d.exerciceId ?? `fy_${d.annee}`;

  await db.batch([
    db
      .prepare(
        `INSERT OR REPLACE INTO bulletins_paie (
           id, employe_id, exercice_id, mois, annee,
           salaire_base_centimes, prime_anciennete_centimes, indemnites_centimes,
           avantages_nature_centimes, salaire_brut_centimes, salaire_brut_imposable_centimes,
           cnss_salarial_centimes, amo_salarial_centimes, frais_professionnels_centimes,
           cimr_centimes, ir_centimes, salaire_net_imposable_centimes, salaire_net_centimes,
           cnss_patronal_centimes, amo_patronal_centimes, tfp_centimes
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        bulletinId,
        d.employeId,
        exerciceId,
        d.mois,
        d.annee,
        d.salaireBaseCentimes,
        p.primeAncienneteCentimes,
        primesSum,
        etat.col2AvantagesNatureCentimes,
        p.brutGlobalCentimes,
        etat.col5RevenuBrutImposableCentimes,
        p.cnssSalarieCentimes,
        p.amoSalarieCentimes,
        p.fraisProCentimes,
        d.retraiteComplementaireCentimes ?? 0,
        p.irMensuelCentimes,
        p.rniMensuelCentimes,
        p.netPayerCentimes,
        cnssPatronal,
        amoPatronal,
        tfp,
      ),
    db
      .prepare(
        `INSERT OR REPLACE INTO etat_9421 (
           id, exercice_id, mois, annee, employe_id,
           col_1_montant_brut_centimes, col_2_avantages_nature_centimes,
           col_3_indemnites_frais_pro_centimes, col_4_elements_exoneres_centimes,
           col_5_revenu_brut_imposable_centimes, col_6_taux_frais_pro_bp,
           col_7_frais_professionnels_centimes, col_8_cotisations_retraite_centimes,
           col_9_autres_retenues_centimes, col_10_echeances_prelevees_centimes,
           col_11_revenu_net_imposable_centimes, nb_reductions_charges_famille,
           ir_preleve_centimes
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        e9421Id,
        exerciceId,
        d.mois,
        d.annee,
        d.employeId,
        etat.col1MontantBrutCentimes,
        etat.col2AvantagesNatureCentimes,
        etat.col3IndemnitesFraisProCentimes,
        etat.col4ElementsExoneresCentimes,
        etat.col5RevenuBrutImposableCentimes,
        etat.col6TauxFraisProBp,
        etat.col7FraisProfessionnelsCentimes,
        etat.col8CotisationsRetraiteCentimes,
        etat.col9AutresRetenuesCentimes,
        etat.col10EcheancesPreleveesCentimes,
        etat.col11RevenuNetImposableCentimes,
        etat.nbReductionsChargesFamille,
        etat.irPreleveCentimes,
      ),
  ]);

  const journalLines = buildPayrollJournalLines(p, emp.nom_prenom);
  return c.json({ id: bulletinId, etat9421Id: e9421Id, result: p, etat9421: etat, journalLines }, 201);
});

payrollRoute.get("/etat-9421", async (c) => {
  const db = c.get("tenantDb");
  const anneeRaw = c.req.query("annee");
  const hasYear = Boolean(anneeRaw && /^\d{4}$/.test(anneeRaw));
  const query = hasYear
    ? `SELECT e9.*, e.nom_prenom, e.matricule
       FROM etat_9421 e9
       JOIN employes e ON e.id = e9.employe_id
       WHERE e9.annee = ?
       ORDER BY e9.mois ASC, e.nom_prenom ASC`
    : `SELECT e9.*, e.nom_prenom, e.matricule
       FROM etat_9421 e9
       JOIN employes e ON e.id = e9.employe_id
       ORDER BY e9.annee DESC, e9.mois ASC, e.nom_prenom ASC`;
  const stmt = hasYear ? db.prepare(query).bind(Number(anneeRaw)) : db.prepare(query);
  const res = await stmt.all<Record<string, unknown>>();
  const items = res.results ?? [];
  const totals = items.reduce(
    (acc: { col1: number; col5: number; col11: number; ir: number }, r: Record<string, unknown>) => ({
      col1: acc.col1 + Number(r.col_1_montant_brut_centimes ?? 0),
      col5: acc.col5 + Number(r.col_5_revenu_brut_imposable_centimes ?? 0),
      col11: acc.col11 + Number(r.col_11_revenu_net_imposable_centimes ?? 0),
      ir: acc.ir + Number(r.ir_preleve_centimes ?? 0),
    }),
    { col1: 0, col5: 0, col11: 0, ir: 0 },
  );
  return c.json({ items, totals });
});
