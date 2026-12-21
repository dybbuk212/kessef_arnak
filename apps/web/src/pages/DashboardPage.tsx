import { useMemo, useState } from "react";
import {
  ArrowRight, ChevronDown, CircleCheck, Download, Lock, Plus, ShoppingBag,
} from "lucide-react";
import { ATTENTION_ITEMS, DEMO_ORG, entryTotals, type DemoEntry } from "../lib/demo-data";
import { frDateLabel, type PageKey } from "../components/layout/AppShell";

const nf2 = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (centimes: number) => nf2.format(centimes / 100);
const mad = (centimes: number) => `${num(centimes)} MAD`;

const WEEKDAYS_FR = ["Dim.", "Lun.", "Mar.", "Mer.", "Jeu.", "Ven.", "Sam."];
const MONTHS_FR = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];

const AVATAR_GRADIENTS = [
  "from-amber-300 to-rose-400",
  "from-sky-400 to-indigo-500",
  "from-emerald-300 to-teal-500",
];

function initialsOf(text: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return (((words[0]?.[0] ?? "") + (words[1]?.[0] ?? "")).toUpperCase() || "•");
}

/** Smooth SVG path through points (midpoint quadratics). */
function smoothPath(pts: Array<{ x: number; y: number }>): string {
  if (pts.length < 2) return "";
  let d = `M ${pts[0]!.x.toFixed(1)} ${pts[0]!.y.toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i]!.x + pts[i + 1]!.x) / 2;
    const my = (pts[i]!.y + pts[i + 1]!.y) / 2;
    d += ` Q ${pts[i]!.x.toFixed(1)} ${pts[i]!.y.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
  }
  const last = pts[pts.length - 1]!;
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

/** Sine-loop sparkline (KPI 2 in the reference). */
function WaveSpark() {
  let d = "M 1 14";
  for (let i = 0; i < 5; i++) d += ` q 6 -13 12 0 q 6 13 12 0`;
  return (
    <svg viewBox="0 0 122 28" className="h-6 w-[104px]" aria-hidden="true">
      <path d={d} fill="none" stroke="#374151" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** Mini bar sparkline (KPI 1 in the reference). */
function BarSpark({ values }: { values: number[] }) {
  const max = Math.max(...values.map((v) => Math.abs(v)), 1);
  const w = Math.max(values.length * 7, 28);
  return (
    <svg viewBox={`0 0 ${w} 28`} className="h-7" aria-hidden="true">
      {values.map((v, i) => {
        const h = Math.max(4, (Math.abs(v) / max) * 24);
        return <rect key={i} x={i * 7} y={28 - h} width="3.5" height={h} rx="1.75" fill="#334155" />;
      })}
    </svg>
  );
}

type KpiDef = {
  icon: typeof Lock;
  label: string;
  value: string;
  meta: string;
  visual: React.ReactNode;
};

type Props = {
  entries: DemoEntry[];
  onNavigate: (p: PageKey) => void;
};

export function DashboardPage({ entries, onNavigate }: Props) {
  const [month, setMonth] = useState("2026-12");

  const stats = useMemo(() => {
    const posted = entries.filter((e) => e.status === "posted");
    const drafts = entries.filter((e) => e.status === "draft");
    const totalDebitValidated = posted.reduce((s, e) => s + entryTotals(e).debit, 0);
    const attentionTotal = ATTENTION_ITEMS.reduce((s, a) => s + a.amountCentimes, 0);
    const draftLines = drafts.reduce((s, e) => s + e.lines.length, 0);
    const pctValidated = entries.length ? Math.round((posted.length / entries.length) * 100) : 100;

    // TVA du mois (SIMPL-TVA): 4455 facturée − 34552 récupérable (mouvements validés).
    let tvaFacturee = 0, tvaRecuperable = 0;
    for (const e of posted) {
      for (const l of e.lines) {
        if (l.accountCode.startsWith("4455")) tvaFacturee += l.creditCentimes - l.debitCentimes;
        if (l.accountCode.startsWith("34552")) tvaRecuperable += l.debitCentimes - l.creditCentimes;
      }
    }

    const dayOf = (e: DemoEntry) => Number(e.entryDate.slice(8, 10)) || 1;
    const dailyDebit: number[] = [];
    const cumPct: number[] = [];
    for (let day = 1; day <= 21; day++) {
      dailyDebit.push(posted.filter((e) => dayOf(e) === day).reduce((s, e) => s + entryTotals(e).debit, 0));
      const validated = posted.filter((e) => dayOf(e) <= day).length;
      cumPct.push(entries.length ? (validated / entries.length) * 100 : 100);
    }
    return { posted, drafts, totalDebitValidated, attentionTotal, draftLines, pctValidated, tva: tvaFacturee - tvaRecuperable, dailyDebit, cumPct };
  }, [entries]);

  const dateLabel = frDateLabel();

  // Main wave chart geometry (% validated cumulative by day 1→21).
  const chartPts = stats.cumPct.map((v, i) => ({
    x: 24 + (i * 512) / 20,
    y: 150 - (v / 100) * 104,
  }));
  const sparkPts = stats.cumPct.filter((_, i) => i % 3 === 0 || i === 20).map((v, i, arr) => ({
    x: 2 + (i * 76) / Math.max(arr.length - 1, 1),
    y: 24 - (v / 100) * 18,
  }));

  const kpis: KpiDef[] = [
    {
      icon: Lock, label: "Total Débit validé", value: num(stats.totalDebitValidated), meta: "MAD",
      visual: <BarSpark values={stats.dailyDebit} />,
    },
    {
      icon: Download, label: "Points à traiter", value: num(stats.attentionTotal), meta: `${ATTENTION_ITEMS.length} éléments`,
      visual: <WaveSpark />,
    },
    {
      icon: CircleCheck, label: "Écritures validées", value: `${stats.pctValidated}%`, meta: `${stats.posted.length} / ${entries.length}`,
      visual: (
        <svg viewBox="0 0 80 28" className="h-6 w-[84px]" aria-hidden="true">
          <path d={smoothPath(sparkPts)} fill="none" stroke="#374151" strokeWidth="1.6" strokeLinecap="round" />
          {sparkPts.filter((_, i) => i % 2 === 0).map((p, i) => (
            <circle key={i} cx={p.x} cy={p.y} r="2.4" fill="#111827" />
          ))}
        </svg>
      ),
    },
    {
      icon: ShoppingBag, label: "Brouillons", value: `${stats.drafts.length}`, meta: `${stats.draftLines} lignes`,
      visual: (
        <span className="flex items-center gap-1.5" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((i) => (
            <span key={i} className={`h-2.5 w-2.5 rounded-full border ${stats.drafts.length > 0 && i === 3 ? "border-slate-800 bg-slate-800" : "border-slate-400 bg-transparent"}`} />
          ))}
        </span>
      ),
    },
  ];

  const activitySubs: Record<string, string> = {
    a1: "Solde fournisseur ouvert",
    a2: "Écriture en brouillon",
  };

  return (
    <div>
      {/* Header */}
      <div className="mb-6 flex flex-wrap items-start gap-3">
        <div>
          <h1 className="text-[34px] font-normal leading-tight tracking-tight text-slate-900">Tableau de bord</h1>
          <p className="mt-1 text-[13px] font-normal text-slate-500">
            {dateLabel} · {DEMO_ORG.legalName} · MAD
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2.5">
          <div className="relative">
            <select
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="appearance-none rounded-full border border-slate-200/70 bg-white py-2.5 pl-5 pr-10 text-sm font-medium text-slate-800 shadow-[0_2px_14px_rgba(16,24,60,0.05)]"
              aria-label="Période"
            >
              <option value="2026-10">Octobre 2026</option>
              <option value="2026-11">Novembre 2026</option>
              <option value="2026-12">Décembre 2026</option>
            </select>
            <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          </div>
          <button
            onClick={() => onNavigate("journal")}
            className="rounded-full bg-[#8fe14a] px-5 py-2.5 text-sm font-medium text-slate-900 shadow-[0_4px_16px_rgba(120,200,40,0.35)] transition hover:brightness-95"
          >
            Saisir une écriture
          </button>
        </div>
      </div>

      {/* KPI row */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => {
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

      <div className="mt-4 grid gap-4 xl:grid-cols-[1.18fr_1fr]">
        {/* Pastel gradient card — points à traiter + progression */}
        <section className="relative overflow-hidden rounded-[2rem] bg-[linear-gradient(165deg,#ede9fb_0%,#f5e9f7_48%,#fbd7ee_100%)] p-7 text-slate-900 shadow-[0_10px_36px_rgba(203,160,230,0.35)]">
          <span className="pointer-events-none absolute -top-20 left-1/4 h-44 w-72 rounded-full bg-white/50 blur-2xl" aria-hidden="true" />
          <div className="relative">
            <p className="text-[15px] font-semibold">Points à traiter — MAD</p>
            <div className="mt-6 flex flex-wrap items-end gap-3">
              <p className="text-[34px] font-medium leading-none tracking-tight">
                {num(stats.attentionTotal)}
                <span className="ml-2 align-middle text-sm font-normal text-slate-500">Total</span>
              </p>
              <div className="ml-auto w-48">
                <div className="flex items-baseline justify-between">
                  <span className="text-[13px] text-slate-600">Progression</span>
                  <span className="text-[13px] font-semibold">{stats.pctValidated}%</span>
                </div>
                <svg viewBox="0 0 100 3" preserveAspectRatio="none" className="mt-1.5 h-[3px] w-full" aria-hidden="true">
                  <rect width="100" height="3" rx="1.5" fill="#0f172a" opacity="0.1" />
                  <rect width={stats.pctValidated} height="3" rx="1.5" fill="#a3e635" />
                </svg>
              </div>
            </div>

            <svg viewBox="0 0 560 175" className="mt-3 h-44 w-full" role="img" aria-label={`Progression des écritures validées : ${stats.pctValidated}%`}>
              <line x1="14" y1="152" x2="546" y2="152" stroke="#b9a8d9" strokeWidth="1.4" strokeDasharray="5 5" opacity="0.7" />
              <path d={smoothPath(chartPts)} fill="none" stroke="#9b7ed0" strokeWidth="1.8" strokeLinecap="round" />
              {chartPts.map((p, i) => (
                <circle key={i} cx={p.x} cy={p.y} r={i % 4 === 0 ? 4 : 2.8} fill={i % 4 === 0 ? "#1f2430" : "#b5e048"} />
              ))}
              <text x="392" y="62" fill="#1f2430" fontSize="30" fontWeight="600">{stats.pctValidated}%</text>
            </svg>
            <div className="flex justify-between px-2 text-[11px] font-normal text-slate-500">
              <span>01/12</span><span>05/12</span><span>08/12</span><span>12/12</span><span>16/12</span><span>21/12</span>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <div className="flex items-center">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-amber-300 to-rose-400 text-xs font-bold text-white ring-2 ring-white/80">S</span>
                <span className="-ml-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-sky-400 to-indigo-500 text-xs font-bold text-white ring-2 ring-white/80">M</span>
                <span className="mx-1.5 text-base font-bold text-slate-500">»</span>
                <button
                  onClick={() => onNavigate("journal")}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-[#b5e048] text-slate-900 shadow-sm transition hover:brightness-95"
                  title="Saisir une écriture"
                  aria-label="Saisir une écriture"
                >
                  <Plus className="h-4.5 w-4.5" strokeWidth={2.6} />
                </button>
              </div>
              <button onClick={() => onNavigate("journal")} className="ml-auto flex items-center gap-1.5 text-sm font-medium text-slate-800 transition hover:gap-2.5">
                Voir les détails <ArrowRight className="h-4 w-4" strokeWidth={2.2} />
              </button>
            </div>
          </div>
        </section>

        {/* Right card: TVA forecast + activity (single card, like the reference) */}
        <section className="card p-6 sm:p-7">
          <h2 className="text-[17px] font-semibold text-slate-900">Prévision TVA</h2>
          <p className="mt-1 text-[13px] text-slate-500">TVA décembre · SIMPL-TVA · À déclarer avant le 31/12</p>
          <p className="mt-2 text-[26px] font-medium tracking-tight text-slate-900">
            {num(stats.tva)} <span className="text-[15px] font-semibold text-slate-700">MAD</span>
          </p>

          <svg viewBox="0 0 560 118" className="mt-1 w-full" role="img" aria-label="Échéancier TVA de juillet à décembre">
            <line x1="12" y1="84" x2="548" y2="84" stroke="#e3e6eb" strokeWidth="1.6" />
            <path d="M 152 84 A 46 46 0 0 1 244 84" fill="none" stroke="#9aa3ad" strokeWidth="2" />
            <path d="M 244 84 A 46 46 0 0 1 336 84" fill="none" stroke="#4b5563" strokeWidth="2" />
            <path d="M 336 84 A 46 46 0 0 1 428 84" fill="none" stroke="#9aa3ad" strokeWidth="2" strokeDasharray="5 5" />
            <path d="M 428 84 A 46 46 0 0 1 520 84" fill="none" stroke="#c3cad4" strokeWidth="2" strokeDasharray="5 5" />
            {[
              { x: 60, c: "#cfd4dc", label: "Juil." },
              { x: 152, c: "#b5e048", label: "Août" },
              { x: 244, c: "#b5e048", label: "Sept." },
              { x: 336, c: "#111827", label: "Oct." },
              { x: 428, c: "#b5e048", label: "Nov." },
              { x: 520, c: "#cfd4dc", label: "Déc." },
            ].map((d) => (
              <g key={d.label}>
                <circle cx={d.x} cy={84} r={d.label === "Oct." ? 5.5 : 4} fill={d.c} />
                <text x={d.x} y={106} textAnchor="middle" fontSize="11" fill={d.label === "Oct." ? "#374151" : "#9aa3ad"}>{d.label}</text>
              </g>
            ))}
          </svg>

          <h3 className="mt-5 text-[17px] font-semibold text-slate-900">Activité</h3>
          <ul className="mt-2">
            {ATTENTION_ITEMS.slice(0, 2).map((item, i) => (
              <li key={item.id}>
                <button onClick={() => onNavigate("journal")} className="flex w-full items-center gap-3 py-3 text-left">
                  <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br text-xs font-bold text-white ${AVATAR_GRADIENTS[i % AVATAR_GRADIENTS.length]}`}>
                    {initialsOf(item.title)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-semibold text-slate-900">{item.title}</span>
                    <span className="block text-[12px] font-normal text-slate-500">
                      {activitySubs[item.id] ?? item.detail.split(" : ")[0]}
                    </span>
                  </span>
                  <span className="shrink-0 text-[14px] font-semibold text-slate-900">{mad(item.amountCentimes)}</span>
                </button>
              </li>
            ))}
          </ul>
          <button onClick={() => onNavigate("edi")} className="mt-1 flex items-center gap-1.5 text-sm font-medium text-slate-700 transition hover:gap-2.5">
            Générer le fichier SIMPL-TVA <ArrowRight className="h-4 w-4" strokeWidth={2.2} />
          </button>
        </section>
      </div>
    </div>
  );
}
