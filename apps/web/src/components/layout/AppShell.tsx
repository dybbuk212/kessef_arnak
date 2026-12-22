import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  Banknote, Bell, BookCopy, BookOpen, FileSpreadsheet, Files, FileUp, Landmark, LayoutGrid, ListTree,
  LogOut, Moon, Receipt, Scale, Search, Settings, ShoppingBasket, Sun, Wallet,
} from "lucide-react";
import { DEMO_ORG } from "../../lib/demo-data";
import { useTheme } from "../../lib/theme";

export type PageKey =
  | "dashboard"
  | "journal"
  | "factures"
  | "tresorerie"
  | "banque"
  | "balance"
  | "bilan"
  | "liasse"
  | "grand-livre"
  | "comptes"
  | "edi"
  | "paie"
  | "commerce";

const NAV: Array<{ key: PageKey; label: string; icon: typeof LayoutGrid }> = [
  { key: "dashboard", label: "Accueil", icon: LayoutGrid },
  { key: "journal", label: "Journal", icon: BookOpen },
  { key: "factures", label: "Factures", icon: Receipt },
  { key: "tresorerie", label: "Trésorerie", icon: Wallet },
  { key: "banque", label: "Banque", icon: Landmark },
  { key: "balance", label: "Balance", icon: Scale },
  { key: "bilan", label: "Bilan", icon: FileSpreadsheet },
  { key: "liasse", label: "Liasse 20", icon: Files },
  { key: "grand-livre", label: "Grand Livre", icon: BookCopy },
  { key: "comptes", label: "Plan", icon: ListTree },
  { key: "edi", label: "EDI", icon: FileUp },
  { key: "paie", label: "Paie", icon: Banknote },
  { key: "commerce", label: "Magasin", icon: ShoppingBasket },
];

/** Lime dome swooping OVER the active nav item (reference design). */
function NavSwoosh({ activeIndex, total }: { activeIndex: number; total: number }) {
  const center = ((activeIndex + 0.5) / total) * 100;
  const start = Math.max(center - 6.5, 0.5);
  const end = Math.min(center + 6.5, 99.5);
  return (
    <svg className="pointer-events-none absolute -top-[14px] left-0 h-[20px] w-full overflow-visible" viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true">
      <path
        d={`M ${start} 19 Q ${center} -3 ${end} 19`}
        fill="none" stroke="#a3e635" strokeWidth="2.2" strokeLinecap="round" vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

const FR_WEEKDAYS = ["DIM.", "LUN.", "MAR.", "MER.", "JEU.", "VEN.", "SAM."];
export const FR_MONTHS = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août", "Septembre", "Octobre", "Novembre", "Décembre"];

/** "LUN. 21 Décembre 2026" — page subtitle prefix used across the app (reference). */
export function frDateLabel(d: Date = new Date()): string {
  return `${FR_WEEKDAYS[d.getDay()]} ${d.getDate()} ${FR_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

type OrgMembership = {
  role: string;
  organization: { id: string; legalName: string };
};

type Props = {
  page: PageKey;
  onNavigate: (p: PageKey) => void;
  onSignOut?: () => void;
  activeOrgId?: string | null;
  activeOrgName?: string | null;
  memberships?: OrgMembership[];
  onSwitchOrg?: (orgId: string) => void;
  onManageOrgs?: () => void;
  children: ReactNode;
};

export function AppShell({
  page,
  onNavigate,
  onSignOut,
  activeOrgId,
  activeOrgName,
  memberships = [],
  onSwitchOrg,
  onManageOrgs,
  children,
}: Props) {
  const { theme, toggle } = useTheme();
  const [query, setQuery] = useState("");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  // Ctrl+Shift+F focuses the search pill (like the reference).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchRef.current?.focus();
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const matches = useMemo(
    () => NAV.filter((n) => n.label.toLowerCase().includes(query.trim().toLowerCase())),
    [query],
  );
  const activeIndex = Math.max(NAV.findIndex((n) => n.key === page), 0);

  const go = (key: PageKey) => {
    onNavigate(key);
    setPaletteOpen(false);
    setQuery("");
  };

  return (
    <div className="bg-dots min-h-screen">
      <div className="w-full px-4 pb-20 pt-4 sm:px-6">
        {/* Top bar — black K logo, white pill nav (icon over label), grey search */}
        <header className="no-print flex flex-nowrap items-center gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#111111] text-[22px] font-black leading-none text-lime-brand shadow-sm" aria-hidden="true">
              K
            </span>
            <span className="text-[21px] font-bold tracking-tight text-slate-900">Kessef</span>
          </div>

          <div className="relative min-w-0 flex-1 overflow-x-auto pb-1 pt-[16px]">
          <nav
            className="relative mx-auto flex w-max items-stretch gap-0.5 rounded-full border border-slate-200/80 bg-white px-2 py-1.5 shadow-[0_2px_16px_rgba(16,24,60,0.06)]"
            aria-label="Principal"
          >
            {NAV.map((item) => {
              const Icon = item.icon;
              const active = page === item.key;
              return (
                <button
                  key={item.key}
                  onClick={() => go(item.key)}
                  className={`relative flex shrink-0 flex-col items-center gap-1 rounded-full px-2.5 py-1.5 transition sm:px-3 ${
                    active ? "text-slate-900" : "text-slate-500 hover:text-slate-900"
                  }`}
                  aria-current={active ? "page" : undefined}
                >
                  <Icon className={`h-4 w-4 ${active ? "fill-[#84cc16] text-[#65a30d]" : ""}`} strokeWidth={active ? 2.3 : 1.9} />
                  <span className={`whitespace-nowrap text-[10.5px] leading-none ${active ? "font-bold" : "font-medium"}`}>{item.label}</span>
                </button>
              );
            })}
            <NavSwoosh activeIndex={activeIndex} total={NAV.length} />
          </nav>
          </div>

          <div className="flex shrink-0 items-center gap-3.5">
            {memberships.length > 0 && onSwitchOrg && (
              <div className="hidden items-center gap-1 md:flex">
                <select
                  value={activeOrgId ?? memberships[0]?.organization.id ?? ""}
                  onChange={(e) => onSwitchOrg(e.target.value)}
                  aria-label="Organisation active"
                  title={activeOrgName ? `Organisation active : ${activeOrgName}` : "Sélectionner une organisation"}
                  className="max-w-[155px] truncate rounded-full border border-slate-200/80 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm"
                >
                  {memberships.map((m) => (
                    <option key={m.organization.id} value={m.organization.id}>
                      {m.organization.legalName}
                    </option>
                  ))}
                </select>
                {onManageOrgs && (
                  <button
                    type="button"
                    onClick={onManageOrgs}
                    title="Gérer / créer une organisation"
                    aria-label="Gérer les organisations"
                    className="rounded-full border border-slate-200/80 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-600 shadow-sm transition hover:bg-slate-50"
                  >
                    +
                  </button>
                )}
              </div>
            )}
            {/* Grey search pill with page palette */}
            <div className="relative hidden lg:block">
              <div className="flex w-48 items-center gap-2 rounded-full bg-[#eceef1] py-2 pl-4 pr-3 xl:w-64">
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => { setQuery(e.target.value); setPaletteOpen(true); }}
                  onFocus={() => setPaletteOpen(true)}
                  onBlur={() => window.setTimeout(() => setPaletteOpen(false), 120)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && matches[0]) go(matches[0].key);
                    if (e.key === "Escape") setPaletteOpen(false);
                  }}
                  placeholder="Rechercher Ctrl+Shift+F"
                  className="search-pill-input w-full text-[13px] text-slate-700"
                  aria-label="Rechercher une page"
                />
                <Search className="h-4 w-4 shrink-0 text-slate-500" />
              </div>
              {paletteOpen && (
                <div className="absolute right-0 top-full z-30 mt-2 w-64 overflow-hidden rounded-2xl border border-slate-100 bg-white p-1.5 shadow-xl">
                  {matches.length === 0 && <p className="px-3 py-2 text-sm text-slate-500">Aucune page trouvée</p>}
                  {matches.map((m) => {
                    const Icon = m.icon;
                    return (
                      <button
                        key={m.key}
                        onMouseDown={() => go(m.key)}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Icon className="h-4 w-4 text-slate-400" /> {m.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <button
              onClick={toggle}
              className="text-slate-600 transition hover:text-slate-900"
              title={theme === "dark" ? "Passer en mode clair" : "Passer en mode sombre"}
              aria-label="Basculer le thème clair/sombre"
            >
              {theme === "dark" ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
            </button>
            <button
              onClick={() => go("balance")}
              className="relative text-slate-600 transition hover:text-slate-900"
              title="Points à traiter"
              aria-label="Notifications — points à traiter"
            >
              <Bell className="h-5 w-5" />
              <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-red-500" />
            </button>
            <button
              onClick={() => go("comptes")}
              className="hidden text-slate-600 transition hover:text-slate-900 sm:block"
              title="Paramètres du plan comptable"
              aria-label="Paramètres"
            >
              <Settings className="h-5 w-5" />
            </button>

            {/* Avatar stack (photos in the reference → gradient initials here) */}
            <div className="hidden items-center xl:flex" title="Yasmine Ramadan — Comptable">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-amber-300 to-rose-400 text-xs font-bold text-white ring-2 ring-white">S</span>
              <span className="-ml-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-sky-400 to-indigo-500 text-xs font-bold text-white ring-2 ring-white">M</span>
              <span className="-ml-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-emerald-300 to-teal-500 text-xs font-bold text-white ring-2 ring-white">A</span>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-xs font-bold text-slate-600 ring-1 ring-slate-200" title="Yasmine Ramadan — Comptable">
              YR
            </div>
          </div>
        </header>

        <main className="mt-7">{children}</main>

        <footer className="no-print mt-14 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <span>Kessef — comptabilité marocaine (CGNC) · montants en centimes, jamais en flottants</span>
          <span>{DEMO_ORG.legalName} · ICE {DEMO_ORG.ice} · {DEMO_ORG.city}</span>
        </footer>
      </div>

      {/* Floating user chip (bottom-left) */}
      <div className="card no-print fixed bottom-4 left-4 z-40 hidden items-center gap-3 rounded-full py-2 pl-2 pr-3 lg:flex">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-violet-400 to-fuchsia-500 text-xs font-bold text-white">YR</span>
        <span className="leading-tight">
          <span className="block text-[13px] font-bold text-slate-900">Yasmine Ramadan</span>
          <span className="block text-[11px] font-medium text-slate-500">Comptable</span>
        </span>
        <button onClick={() => go("comptes")} className="rounded-full p-1.5 text-slate-500 transition hover:bg-slate-50 hover:text-slate-900" title="Paramètres" aria-label="Paramètres">
          <Settings className="h-4 w-4" />
        </button>
        {onSignOut && (
          <button onClick={onSignOut} className="rounded-full p-1.5 text-slate-500 transition hover:bg-slate-50 hover:text-slate-900" title="Se déconnecter" aria-label="Se déconnecter">
            <LogOut className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}

export function PageHeader({ title, subtitle, right }: { title: string; subtitle?: string; right?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start gap-3">
      <div>
        <h1 className="text-[32px] font-extrabold leading-tight tracking-tight text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-slate-500">{subtitle}</p>}
      </div>
      {right && <div className="no-print ml-auto flex items-center gap-2">{right}</div>}
    </div>
  );
}

export function OrgPills() {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2">
      <span className="rounded-full bg-white px-3.5 py-1.5 text-[13px] font-medium text-slate-700 shadow-sm">
        {DEMO_ORG.legalName} ▾
      </span>
      <span className="rounded-full bg-lime-brand px-3.5 py-1.5 text-[13px] font-semibold text-ink">Maroc · MAD</span>
      <span className="rounded-full bg-white px-3.5 py-1.5 text-[13px] font-medium text-slate-700 shadow-sm">Décembre 2026 ▾</span>
      <span className="ml-auto hidden text-right text-[13px] leading-tight text-slate-500 sm:block">
        <span className="font-semibold text-slate-800">21 déc. 2026</span>
        <br />Tanger · Afrique/Casablanca
      </span>
    </div>
  );
}
