import { useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Check, CircleCheck, Download, Lock, Printer, Search, ShoppingBag, Trash2 } from "lucide-react";
import {
  PRIMES_CATALOG, buildPayrollJournalLines, computeEtat9421, computePayroll,
  type PayrollPrimeCatalogEntry, type PayrollPrimeInput,
} from "@kessef/ma-payroll";
import { DEMO_ORG, type DemoEntry } from "../lib/demo-data";
import { frDateLabel, PageHeader, type PageKey } from "../components/layout/AppShell";

const nf2 = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const mad = (centimes: number) => `${nf2.format(centimes / 100)} MAD`;
const num = (centimes: number) => nf2.format(centimes / 100);
const nf0 = new Intl.NumberFormat("fr-FR");
const toCentimes = (v: string) => Math.round((Number(v.replace(",", ".")) || 0) * 100);

const STEPS = ["Société", "Employé", "Primes", "Déductions", "Bulletin"] as const;
const MONTHS_FR = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];

const inputCls = "w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm";
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-[13px] font-medium text-slate-600">
      {label}
      {children}
    </label>
  );
}

type AddedPrime = PayrollPrimeInput & { key: number };

type Props = {
  onPosted: (e: DemoEntry) => void | Promise<boolean>;
  onNavigate: (p: PageKey) => void;
  activeOrgName?: string | null;
};

export function PayrollPage({ onPosted, onNavigate, activeOrgName }: Props) {
  const [step, setStep] = useState(0);
  const orgDisplay = activeOrgName || DEMO_ORG.legalName;

  // Étape 1 — Société (pré-remplie avec l'organisation active)
  const [company, setCompany] = useState({
    raisonSociale: orgDisplay,
    ice: DEMO_ORG.ice,
    if_: DEMO_ORG.identifiantFiscal,
    rc: `${DEMO_ORG.rcNumber} ${DEMO_ORG.rcCity}`,
    cnssEmployeur: "—",
    adresse: DEMO_ORG.city,
    moisPaiement: "2026-12",
  });

  // Étape 2 — Employé (valeurs par défaut du programme source)
  const [employee, setEmployee] = useState({
    nom: "EL AOUINA",
    prenom: "Haytam",
    matricule: "003",
    dateEmbauche: "2021-03-01",
    cnssSalarie: "",
    mutuelle: "",
    situationFamiliale: "Marié(e)",
    nbEnfants: "2",
    cadre: "Employé",
    typeSalaire: "Mensuel",
    salaireBase: "8000",
    tauxHoraire: "",
    heuresMensuelles: "",
  });

  // Étape 3 — Primes
  const [primeQuery, setPrimeQuery] = useState("");
  const [selectedPrime, setSelectedPrime] = useState<PayrollPrimeCatalogEntry | null>(null);
  const [primeAmount, setPrimeAmount] = useState("");
  const [addedPrimes, setAddedPrimes] = useState<AddedPrime[]>([]);

  // Étape 4 — Déductions
  const [creditLogementMensuel, setCreditLogementMensuel] = useState("");
  const [retraiteComplementaire, setRetraiteComplementaire] = useState("");

  const [postedConfirmation, setPostedConfirmation] = useState<string | null>(null);
  const [posting, setPosting] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);

  const salaireBaseCentimes = toCentimes(employee.salaireBase);
  const result = useMemo(
    () => computePayroll({
      salaireBaseCentimes,
      primes: addedPrimes,
      nbEnfants: Number(employee.nbEnfants) || 0,
      dateEmbauche: employee.dateEmbauche || undefined,
      creditLogementMensuelCentimes: toCentimes(creditLogementMensuel),
      retraiteComplementaireCentimes: toCentimes(retraiteComplementaire),
    }),
    [salaireBaseCentimes, addedPrimes, employee.nbEnfants, employee.dateEmbauche, creditLogementMensuel, retraiteComplementaire],
  );

  const etat9421 = useMemo(
    () => computeEtat9421({
      salaireBaseCentimes,
      primes: addedPrimes,
      nbEnfants: Number(employee.nbEnfants) || 0,
      dateEmbauche: employee.dateEmbauche || undefined,
      creditLogementMensuelCentimes: toCentimes(creditLogementMensuel),
      retraiteComplementaireCentimes: toCentimes(retraiteComplementaire),
    }),
    [salaireBaseCentimes, addedPrimes, employee.nbEnfants, employee.dateEmbauche, creditLogementMensuel, retraiteComplementaire],
  );

  const downloadPdf = async () => {
    const { generatePayrollPdf } = await import("../lib/payroll-pdf");
    generatePayrollPdf({
      company,
      employee: {
        fullName: employeeFullName,
        matricule: employee.matricule,
        dateEmbauche: employee.dateEmbauche,
        cnssSalarie: employee.cnssSalarie,
        cadre: employee.cadre,
        situationFamiliale: employee.situationFamiliale,
        nbEnfants: Number(employee.nbEnfants) || 0,
      },
      moisLabel,
      moisPaiement: company.moisPaiement,
      salaireBaseCentimes,
      primes: addedPrimes,
      result,
      etat9421,
    });
  };

  const primeSuggestions = useMemo(() => {
    const q = primeQuery.trim().toLowerCase();
    const pool = q ? PRIMES_CATALOG.filter((p) => p.name.toLowerCase().includes(q)) : PRIMES_CATALOG.slice(0, 8);
    return pool.slice(0, 8);
  }, [primeQuery]);

  const addPrime = () => {
    if (!selectedPrime) return;
    const amount = toCentimes(primeAmount);
    if (amount <= 0) return;
    setAddedPrimes((prev) => [...prev, {
      key: Date.now() + prev.length,
      name: selectedPrime.name,
      amountCentimes: amount,
      exonereeCNSS: selectedPrime.exonereeCNSS,
      exonereeIR: selectedPrime.exonereeIR,
    }]);
    setPrimeAmount("");
    setSelectedPrime(null);
    setPrimeQuery("");
  };

  const [yearStr, monthStr] = company.moisPaiement.split("-");
  const moisLabel = `${MONTHS_FR[(Number(monthStr) || 1) - 1]} ${yearStr}`;
  const employeeFullName = `${employee.prenom} ${employee.nom}`.trim();

  const postToJournal = async () => {
    setPosting(true);
    setPostError(null);
    const entryId = crypto.randomUUID();
    const lines = buildPayrollJournalLines(result, employeeFullName);
    const entry: DemoEntry = {
      id: entryId,
      journalCode: "OD",
      pieceNumber: `PAIE-${company.moisPaiement}`,
      entryDate: `${company.moisPaiement}-${String(new Date(Number(yearStr), Number(monthStr), 0).getDate()).padStart(2, "0")}`,
      reference: `Paie ${moisLabel}`,
      status: "posted",
      lines: lines.map((l, i) => ({ id: `${entryId}-l${i}`, ...l })),
    };
    try {
      const ok = await onPosted(entry);
      if (ok === false) {
        setPostError("Écriture non comptabilisée — vérifiez le bandeau d'erreur en haut de la page.");
        return;
      }
      setPostedConfirmation(entry.pieceNumber);
    } catch (err) {
      setPostError(err instanceof Error ? err.message : "Erreur lors de la comptabilisation.");
    } finally {
      setPosting(false);
    }
  };

  const canContinue = step !== 1 || salaireBaseCentimes > 0;

  return (
    <div>
      <PageHeader
        title="Gestion de la paie"
        subtitle={`${frDateLabel()} · ${orgDisplay} · CNSS 4,48 % plafonnée · AMO 2,26 % · Comptabilisation 6171 / 4211 / 4441 / 44525`}
        right={step === 4 ? (
          <>
            <button type="button" onClick={() => window.print()}
              className="flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50">
              <Printer className="h-4 w-4" /> Imprimer
            </button>
            <button type="button" onClick={downloadPdf}
              className="flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50">
              <Download className="h-4 w-4" /> PDF bulletin + 9421
            </button>
            <button type="button" onClick={() => void postToJournal()} disabled={posting || postedConfirmation !== null}
              className="flex items-center gap-1.5 rounded-full bg-[#8fe14a] px-5 py-2.5 text-sm font-bold text-slate-900 shadow-[0_4px_16px_rgba(120,200,40,0.35)] transition hover:brightness-95 disabled:opacity-60">
              <Check className="h-4 w-4" strokeWidth={3} /> {posting ? "Comptabilisation…" : postedConfirmation ? "Comptabilisée ✓" : "Comptabiliser dans le journal"}
            </button>
          </>
        ) : undefined}
      />
      {postError && (
        <div className="no-print mb-4 rounded-2xl border border-red-200 bg-red-50 px-5 py-3 text-sm text-red-800" role="alert">
          {postError}
        </div>
      )}

      {/* Step progress */}
      <div className="no-print mb-5 flex flex-wrap items-center gap-1.5">
        {STEPS.map((label, i) => {
          const state = i < step ? "done" : i === step ? "active" : "todo";
          return (
            <div key={label} className="flex items-center gap-1.5">
              <button
                onClick={() => i < step && setStep(i)}
                className={`flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition ${
                  state === "active" ? "bg-white text-slate-900 shadow-sm ring-1 ring-slate-200" : state === "done" ? "bg-[#8fe14a] text-slate-900 hover:brightness-95" : "bg-white text-slate-500 shadow-sm"
                }`}
              >
                <span className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${state === "active" ? "bg-lime-brand text-ink" : state === "done" ? "bg-ink text-lime-brand" : "bg-slate-100 text-slate-500"}`}>
                  {state === "done" ? <Check className="h-3 w-3" strokeWidth={3.5} /> : i + 1}
                </span>
                {label}
              </button>
              {i < STEPS.length - 1 && <span className="h-px w-4 bg-slate-300" aria-hidden="true" />}
            </div>
          );
        })}
      </div>

      <div className={step === 4 ? "" : "card p-6 sm:p-7"}>
        {step === 0 && (
          <div className="no-print">
            <h2 className="text-lg font-bold text-slate-900">1 · Informations de la société</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Raison sociale"><input className={inputCls} value={company.raisonSociale} onChange={(e) => setCompany({ ...company, raisonSociale: e.target.value })} placeholder="Ex: SOCIÉTÉ ATLAS SARL" /></Field>
              <Field label="ICE (15 chiffres)"><input className={inputCls} value={company.ice} onChange={(e) => setCompany({ ...company, ice: e.target.value })} placeholder="002949681000075" /></Field>
              <Field label="Identifiant fiscal"><input className={inputCls} value={company.if_} onChange={(e) => setCompany({ ...company, if_: e.target.value })} placeholder="123901" /></Field>
              <Field label="Registre de commerce"><input className={inputCls} value={company.rc} onChange={(e) => setCompany({ ...company, rc: e.target.value })} placeholder="51609669" /></Field>
              <Field label="N° CNSS employeur"><input className={inputCls} value={company.cnssEmployeur} onChange={(e) => setCompany({ ...company, cnssEmployeur: e.target.value })} placeholder="2934290" /></Field>
              <Field label="Adresse"><input className={inputCls} value={company.adresse} onChange={(e) => setCompany({ ...company, adresse: e.target.value })} placeholder="15 Rue Senhaja, Tanger" /></Field>
              <Field label="Mois de paiement">
                <select className={inputCls} value={company.moisPaiement} onChange={(e) => setCompany({ ...company, moisPaiement: e.target.value })}>
                  {MONTHS_FR.map((m, i) => (
                    <option key={m} value={`2026-${String(i + 1).padStart(2, "0")}`}>{m} 2026</option>
                  ))}
                </select>
              </Field>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="no-print">
            <h2 className="text-lg font-bold text-slate-900">2 · Informations de l'employé</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Nom"><input className={inputCls} value={employee.nom} onChange={(e) => setEmployee({ ...employee, nom: e.target.value })} placeholder="EL AOUINA" /></Field>
              <Field label="Prénom"><input className={inputCls} value={employee.prenom} onChange={(e) => setEmployee({ ...employee, prenom: e.target.value })} placeholder="Haytam" /></Field>
              <Field label="Matricule"><input className={inputCls} value={employee.matricule} onChange={(e) => setEmployee({ ...employee, matricule: e.target.value })} placeholder="003" /></Field>
              <Field label="Date d'embauche"><input type="date" className={inputCls} value={employee.dateEmbauche} onChange={(e) => setEmployee({ ...employee, dateEmbauche: e.target.value })} /></Field>
              <Field label="N° CNSS salarié"><input className={inputCls} value={employee.cnssSalarie} onChange={(e) => setEmployee({ ...employee, cnssSalarie: e.target.value })} placeholder="172314911" /></Field>
              <Field label="Mutuelle"><input className={inputCls} value={employee.mutuelle} onChange={(e) => setEmployee({ ...employee, mutuelle: e.target.value })} placeholder="189748530" /></Field>
              <Field label="Situation familiale">
                <select className={inputCls} value={employee.situationFamiliale} onChange={(e) => setEmployee({ ...employee, situationFamiliale: e.target.value })}>
                  <option>Célibataire</option>
                  <option>Marié(e)</option>
                  <option>Divorcé(e)</option>
                  <option>Veuf/Veuve</option>
                </select>
              </Field>
              <Field label="Nombre d'enfants à charge"><input type="number" min="0" className={inputCls} value={employee.nbEnfants} onChange={(e) => setEmployee({ ...employee, nbEnfants: e.target.value })} /></Field>
              <Field label="Catégorie / cadre"><input className={inputCls} value={employee.cadre} onChange={(e) => setEmployee({ ...employee, cadre: e.target.value })} placeholder="Manager Senior" /></Field>
              <Field label="Type de salaire">
                <select className={inputCls} value={employee.typeSalaire} onChange={(e) => setEmployee({ ...employee, typeSalaire: e.target.value })}>
                  <option>Mensuel</option>
                  <option>Horaire</option>
                </select>
              </Field>
              <Field label="Salaire de base (MAD)"><input inputMode="decimal" className={inputCls} value={employee.salaireBase} onChange={(e) => setEmployee({ ...employee, salaireBase: e.target.value })} placeholder="5600" /></Field>
              {employee.typeSalaire === "Horaire" && (
                <>
                  <Field label="Taux horaire (MAD)"><input inputMode="decimal" className={inputCls} value={employee.tauxHoraire} onChange={(e) => setEmployee({ ...employee, tauxHoraire: e.target.value })} placeholder="1.5" /></Field>
                  <Field label="Heures mensuelles"><input inputMode="decimal" className={inputCls} value={employee.heuresMensuelles} onChange={(e) => setEmployee({ ...employee, heuresMensuelles: e.target.value })} /></Field>
                </>
              )}
            </div>
            <p className="mt-4 rounded-2xl bg-lime-soft px-4 py-3 text-[13px] text-slate-700">
              Ancienneté calculée automatiquement : <strong>{result.ancienneteAns} an(s)</strong> → prime d'ancienneté{" "}
              <strong>{mad(result.primeAncienneteCentimes)}</strong> ({(result.ancienneteBp / 100).toLocaleString("fr-FR")}% du salaire de base), ajoutée au brut à l'étape Primes.
            </p>
          </div>
        )}

        {step === 2 && (
          <div className="no-print">
            <h2 className="text-lg font-bold text-slate-900">3 · Primes et indemnités</h2>
            <p className="mt-1 text-sm text-slate-500">Catalogue de 95 primes marocaines 2026 — les exonérations CNSS/IR sont appliquées automatiquement au calcul.</p>
            <div className="mt-4 grid gap-3 lg:grid-cols-[1fr_220px_auto]">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input className={`${inputCls} pl-10`} value={primeQuery} onChange={(e) => { setPrimeQuery(e.target.value); setSelectedPrime(null); }} placeholder="Rechercher une prime..." />
                {primeQuery && primeSuggestions.length > 0 && (
                  <div className="absolute z-20 mt-1.5 max-h-64 w-full overflow-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
                    {primeSuggestions.map((p) => (
                      <button key={p.name} type="button" onClick={() => { setSelectedPrime(p); setPrimeQuery(p.name); }}
                        className="block w-full rounded-xl px-3 py-2 text-left text-sm hover:bg-slate-50">
                        <span className="font-medium text-slate-800">{p.name}</span>
                        <span className="block text-[11px] text-slate-400">
                          Plafond : {String(p.plafond)}{p.par ? ` / ${p.par}` : ""} · {p.exonereeCNSS ? "Exo CNSS" : "Soumis CNSS"} · {p.exonereeIR ? "Exo IR" : "Soumis IR"}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <input inputMode="decimal" className={inputCls} value={primeAmount} onChange={(e) => setPrimeAmount(e.target.value)} placeholder="Montant (MAD)" />
              <button type="button" onClick={addPrime} disabled={!selectedPrime || toCentimes(primeAmount) <= 0}
                className="rounded-full bg-navy px-5 py-2.5 text-sm font-bold text-white transition hover:brightness-150 disabled:opacity-40">
                + Ajouter
              </button>
            </div>

            <ul className="mt-4 divide-y divide-slate-100">
              {result.primeAncienneteCentimes > 0 && (
                <li className="flex items-center gap-3 py-3">
                  <span className="flex-1">
                    <span className="text-sm font-semibold text-slate-800">Prime d'ancienneté ({result.ancienneteAns} ans)</span>
                    <span className="block text-[11px] text-slate-400">Automatique · Soumis CNSS · Soumis IR</span>
                  </span>
                  <span className="font-mono text-sm font-semibold">{mad(result.primeAncienneteCentimes)}</span>
                </li>
              )}
              {addedPrimes.map((p) => (
                <li key={p.key} className="flex items-center gap-3 py-3">
                  <span className="flex-1">
                    <span className="text-sm font-semibold text-slate-800">{p.name}</span>
                    <span className="block text-[11px] text-slate-400">
                      {p.exonereeCNSS ? "Exonérée CNSS" : "Soumise CNSS"} · {p.exonereeIR ? "Exonérée IR" : "Soumise IR"}
                    </span>
                  </span>
                  <span className="font-mono text-sm font-semibold">{mad(p.amountCentimes)}</span>
                  <button type="button" onClick={() => setAddedPrimes((prev) => prev.filter((x) => x.key !== p.key))}
                    className="rounded-lg p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-600" title="Retirer la prime" aria-label="Retirer la prime">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
              {addedPrimes.length === 0 && result.primeAncienneteCentimes === 0 && (
                <li className="py-3 text-sm text-slate-400">Aucune prime ajoutée — le brut sera égal au salaire de base.</li>
              )}
            </ul>
          </div>
        )}

        {step === 3 && (
          <div className="no-print">
            <h2 className="text-lg font-bold text-slate-900">4 · Déductions et retenues</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Intérêts crédit logement — part mensuelle déductible (MAD)">
                <input inputMode="decimal" className={inputCls} value={creditLogementMensuel} onChange={(e) => setCreditLogementMensuel(e.target.value)} placeholder="0,00" />
              </Field>
              <Field label="Retraite complémentaire mensuelle (MAD)">
                <input inputMode="decimal" className={inputCls} value={retraiteComplementaire} onChange={(e) => setRetraiteComplementaire(e.target.value)} placeholder="0,00" />
              </Field>
            </div>
            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              {[
                { label: "CNSS Salarié (4,48 %)", value: result.cnssSalarieCentimes },
                { label: "AMO Salarié (2,26 %)", value: result.amoSalarieCentimes },
                { label: "Total Retenues Sociales", value: result.totalCotisationsSalarieCentimes },
              ].map((r) => (
                <div key={r.label} className="rounded-2xl bg-slate-50 px-4 py-3">
                  <p className="text-[12px] font-medium text-slate-500">{r.label}</p>
                  <p className="mt-0.5 font-mono text-base font-bold text-slate-900">{mad(r.value)}</p>
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs text-slate-400">
              Frais professionnels déduits : {mad(result.fraisProCentimes)} (20 % plafonné à 2 916,67 MAD) · Charges de famille : {mad(result.deductionFamilialeCentimes)} · RNI mensuel : {mad(result.rniMensuelCentimes)}.
            </p>
          </div>
        )}

        {step === 4 && (
          <div>
            {postedConfirmation && (
              <div className="no-print mb-4 flex flex-wrap items-center gap-3 rounded-2xl bg-lime-soft px-4 py-3 text-sm font-medium text-slate-800">
                <span>Écriture <strong className="font-mono">{postedConfirmation}</strong> comptabilisée (6171 / 4211 / 4441 / 44525, équilibrée).</span>
                <button type="button" onClick={() => onNavigate("journal")} className="ml-auto flex items-center gap-1 font-bold hover:gap-2">
                  Voir dans le Journal <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            )}

            <div className="no-print mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {[
                {
                  icon: Lock, label: "Total brut global", value: num(result.brutGlobalCentimes),
                  meta: `Base ${nf0.format(Math.round(salaireBaseCentimes / 100))} + ${nf0.format(Math.round((result.brutGlobalCentimes - salaireBaseCentimes) / 100))}`,
                  visual: (
                    <svg viewBox="0 0 70 28" className="h-7" aria-hidden="true">
                      {[salaireBaseCentimes, result.primeAncienneteCentimes, ...addedPrimes.map((pr) => pr.amountCentimes)].map((v, i) => {
                        const h = Math.max(4, Math.min(24, (v / Math.max(result.brutGlobalCentimes, 1)) * 100));
                        return <rect key={i} x={i * 7} y={28 - h} width="3.5" height={h} rx="1.75" fill="#334155" />;
                      })}
                    </svg>
                  ),
                },
                {
                  icon: Download, label: "Retenues sociales", value: num(result.totalCotisationsSalarieCentimes), meta: "CNSS + AMO",
                  visual: (<svg viewBox="0 0 122 28" className="h-6 w-[104px]" aria-hidden="true"><path d="M 1 14 q 6 -11 12 0 q 6 11 12 0 q 6 -11 12 0 q 6 11 12 0 q 6 -11 12 0 q 6 11 12 0 q 6 -11 12 0" fill="none" stroke="#374151" strokeWidth="1.6" strokeLinecap="round" /></svg>),
                },
                {
                  icon: CircleCheck, label: "IR retenu à la source", value: num(result.irMensuelCentimes), meta: "Barème 2026",
                  visual: (
                    <svg viewBox="0 0 80 28" className="h-6 w-[84px]" aria-hidden="true">
                      <path d="M 2 20 Q 16 8 30 15 T 58 10 T 78 14" fill="none" stroke="#374151" strokeWidth="1.6" strokeLinecap="round" />
                      <circle cx="30" cy="13" r="2.4" fill="#111827" /><circle cx="58" cy="10" r="2.4" fill="#111827" />
                    </svg>
                  ),
                },
                {
                  icon: ShoppingBag, label: "NET À PAYER", value: num(result.netPayerCentimes), meta: `MAD · ${moisLabel}`,
                  visual: (
                    <span className="flex items-center gap-1.5">
                      {[0, 1, 2, 3].map((i) => (
                        <span key={i} className="h-2.5 w-2.5 rounded-full border border-slate-400 bg-transparent" />
                      ))}
                      <span className="h-2.5 w-2.5 rounded-full border border-slate-800 bg-slate-800" />
                    </span>
                  ),
                },
              ].map((kpi) => {
                const Icon = kpi.icon;
                return (
                  <div key={kpi.label} className="card p-5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[13px] font-normal text-slate-600">{kpi.label}</p>
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#f1f2f4] text-slate-600">
                        <Icon className="h-4 w-4" strokeWidth={2} />
                      </span>
                    </div>
                    <p className="mt-1 text-[27px] font-medium leading-tight tracking-tight text-slate-900">{kpi.value}</p>
                    <div className="mt-4 flex items-end justify-between gap-2">
                      <div className="flex h-7 items-end">{kpi.visual}</div>
                      <p className="text-[12px] font-normal text-slate-500">{kpi.meta}</p>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="grid items-start gap-4 xl:grid-cols-[1.35fr_1fr]">
              <section className="rounded-[2rem] bg-[linear-gradient(160deg,#ede9fb_0%,#f5e9f7_48%,#fbd7ee_100%)] p-[6px] shadow-[0_10px_36px_rgba(203,160,230,0.30)]">
                <div className="card !rounded-[1.65rem] p-6">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-[17px] font-semibold text-slate-900">5 · Bulletin de paie — {moisLabel}</h3>
                    <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Bulletin de paie · {moisLabel}</p>
                  </div>

                  <div className="mt-4 grid gap-3 rounded-2xl border border-slate-200 p-4 text-[13px] sm:grid-cols-2">
                    <div>
                      <p className="font-bold text-slate-900">{company.raisonSociale}</p>
                      <p className="mt-0.5 text-slate-500">ICE {company.ice} · IF {company.if_} · RC {company.rc}</p>
                      <p className="text-slate-500">{company.adresse}</p>
                    </div>
                    <div className="text-slate-600 sm:border-l sm:border-slate-200 sm:pl-4">
                      <p>Salarié : <strong className="text-slate-900">{employeeFullName}</strong> · Matricule : {employee.matricule} · Embauche : {employee.dateEmbauche}</p>
                      <p className="mt-0.5">Catégorie : {employee.cadre} · Situation : {employee.situationFamiliale} · Enfants à charge : {employee.nbEnfants}</p>
                    </div>
                  </div>

                  <table className="mt-3 w-full text-sm">
                    <tbody>
                      <tr className="border-b border-slate-100">
                        <td className="py-2">Salaire de base</td>
                        <td className="py-2 text-right font-mono">{mad(salaireBaseCentimes)}</td>
                      </tr>
                      {addedPrimes.map((pr) => (
                        <tr key={pr.key} className="border-b border-slate-100">
                          <td className="py-2">{pr.name}</td>
                          <td className="py-2 text-right font-mono">{mad(pr.amountCentimes)}</td>
                        </tr>
                      ))}
                      {result.primeAncienneteCentimes > 0 && (
                        <tr className="border-b border-slate-100">
                          <td className="py-2">Prime d'ancienneté ({result.ancienneteAns} ans — {(result.ancienneteBp / 100).toLocaleString("fr-FR")}%)</td>
                          <td className="py-2 text-right font-mono">{mad(result.primeAncienneteCentimes)}</td>
                        </tr>
                      )}
                      <tr className="border-b border-slate-200 font-bold">
                        <td className="py-2.5">Total brut global</td>
                        <td className="py-2.5 text-right font-mono">{mad(result.brutGlobalCentimes)}</td>
                      </tr>
                      <tr>
                        <td className="py-2">CNSS salarié (4,48 % — base plafonnée {mad(result.baseCnssCentimes)})</td>
                        <td className="py-2 text-right font-mono text-red-700">- {mad(result.cnssSalarieCentimes)}</td>
                      </tr>
                      <tr>
                        <td className="py-2">AMO salarié (2,26 %)</td>
                        <td className="py-2 text-right font-mono text-red-700">- {mad(result.amoSalarieCentimes)}</td>
                      </tr>
                      <tr className="border-b border-slate-100">
                        <td className="py-2">IR retenu à la source (barème 2026)</td>
                        <td className="py-2 text-right font-mono text-red-700">- {mad(result.irMensuelCentimes)}</td>
                      </tr>
                      <tr>
                        <td className="py-2.5 text-base font-extrabold text-slate-900">NET À PAYER</td>
                        <td className="py-2.5 text-right font-mono text-base font-extrabold text-slate-900">{mad(result.netPayerCentimes)}</td>
                      </tr>
                    </tbody>
                  </table>
                  <p className="mt-3 text-[12px] text-slate-500">
                    Charges patronales (CNSS 8,98 % + AMO 4,52 % + formation 1,60 %) : {mad(result.cotisationsPatronalesCentimes)} · Coût total pour l'employeur : {mad(result.coutTotalCentimes)}
                  </p>
                </div>
              </section>

              <aside className="card no-print p-6">
                <h3 className="text-[17px] font-semibold text-slate-900">Paramètres du calcul</h3>
                <div className="mt-4 space-y-4 text-[13px]">
                  <div>
                    <p className="font-semibold text-slate-800">1 · Société</p>
                    <p className="mt-0.5 text-slate-500">{company.raisonSociale} · RC {company.rc}</p>
                  </div>
                  <div>
                    <p className="font-semibold text-slate-800">2 · Employé</p>
                    <p className="mt-0.5 text-slate-500">{employeeFullName} · CNSS {employee.cnssSalarie || "—"} · Mutuelle {employee.mutuelle || "—"}</p>
                  </div>
                  <div>
                    <p className="font-semibold text-slate-800">3 · Primes (95 au catalogue)</p>
                    <p className="mt-0.5 text-slate-500">
                      {addedPrimes.length === 0 && result.primeAncienneteCentimes === 0
                        ? "Aucune prime ajoutée"
                        : [...addedPrimes.map((pr) => `${pr.name} : ${mad(pr.amountCentimes)}`), ...(result.primeAncienneteCentimes > 0 ? [`Prime d'ancienneté (${result.ancienneteAns} ans) : ${mad(result.primeAncienneteCentimes)}`] : [])].join(" · ")}
                    </p>
                  </div>
                  <div>
                    <p className="font-semibold text-slate-800">4 · Déductions</p>
                    <p className="mt-0.5 text-slate-500">
                      Frais pro. {mad(result.fraisProCentimes)} · Charges de famille {mad(result.deductionFamilialeCentimes)} · RNI {mad(result.rniMensuelCentimes)}
                    </p>
                  </div>
                  <div>
                    <p className="font-semibold text-slate-800">5 · État 9421</p>
                    <p className="mt-0.5 text-slate-500">
                      Brut (1) {mad(etat9421.col1MontantBrutCentimes)} · Exonérés (4) {mad(etat9421.col4ElementsExoneresCentimes)} · RBI (5) {mad(etat9421.col5RevenuBrutImposableCentimes)} · RNI (11) {mad(etat9421.col11RevenuNetImposableCentimes)} · IR prélevé {mad(etat9421.irPreleveCentimes)}
                    </p>
                  </div>
                </div>
                <div className="mt-5 flex items-center gap-3 border-t border-slate-100 pt-4">
                  <button type="button" onClick={() => setStep(3)}
                    className="flex items-center gap-1.5 rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50">
                    <ArrowLeft className="h-4 w-4" /> Retour
                  </button>
                  <span className="text-sm font-medium text-slate-500">Étape 5 / 5 — Bulletin</span>
                </div>
              </aside>
            </div>
          </div>
        )}
      </div>

      {/* Navigation wizard */}
      <div className={`no-print mt-5 flex items-center gap-2 ${step === 4 ? "hidden" : ""}`}>
        <button type="button" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}
          className="flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-40">
          <ArrowLeft className="h-4 w-4" /> Retour
        </button>
        <span className="text-sm font-medium text-slate-400">Étape {step + 1} / {STEPS.length} — {STEPS[step]}</span>
        {step < STEPS.length - 1 && (
          <button type="button" onClick={() => canContinue && setStep((s) => Math.min(STEPS.length - 1, s + 1))} disabled={!canContinue}
            className="ml-auto flex items-center gap-1.5 rounded-full bg-navy px-5 py-2.5 text-sm font-bold text-white transition hover:brightness-150 disabled:opacity-40">
            Suivant <ArrowRight className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
