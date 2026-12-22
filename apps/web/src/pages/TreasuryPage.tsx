import { useCallback, useEffect, useMemo, useState } from "react";
import { formatCentimesToMad } from "@kessef/ledger-engine";
import { summarizeReconciliation } from "@kessef/reconciliation";
import { ArrowRight, CheckCircle2, Landmark, Plus, Wallet } from "lucide-react";
import { DEMO_BANK_ACCOUNT, DEMO_ORG, type DemoBankLine, type DemoEntry } from "../lib/demo-data";
import { hasRealApi, ledgerApi, readApiError } from "../lib/api-client";
import type { BankTransactionDto, ReconciliationDto, TreasuryAccountDto } from "../lib/api-types";
import { frDateLabel, PageHeader, type PageKey } from "../components/layout/AppShell";

const fmt = (c: number) => formatCentimesToMad(c);

type Props = {
  entries: DemoEntry[];
  bankLines: DemoBankLine[];
  onNavigate: (p: PageKey) => void;
};

export function TreasuryPage({ entries, bankLines, onNavigate }: Props) {
  const [accounts, setAccounts] = useState<TreasuryAccountDto[]>([]);
  const [transactions, setTransactions] = useState<BankTransactionDto[]>([]);
  const [reconciliation, setReconciliation] = useState<ReconciliationDto | null>(null);
  const [selectedAccountId, setSelectedAccountId] = useState<string>("");
  const [loading, setLoading] = useState(hasRealApi);
  const [error, setError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({ code: "BQ-002", label: "", bankName: "", glAccountCode: "5141" });

  const localBalance = useMemo(
    () =>
      entries
        .filter((e) => e.status === "posted")
        .flatMap((e) => e.lines)
        .filter((l) => l.accountCode === DEMO_BANK_ACCOUNT.glAccountCode)
        .reduce((s, l) => s + l.debitCentimes - l.creditCentimes, 0),
    [entries],
  );

  const localAccounts = useMemo<TreasuryAccountDto[]>(
    () => [
      {
        id: DEMO_BANK_ACCOUNT.id,
        code: DEMO_BANK_ACCOUNT.code,
        label: DEMO_BANK_ACCOUNT.label,
        bankName: "Banque Atlas",
        accountNumberMasked: "•••• 4832",
        glAccountCode: DEMO_BANK_ACCOUNT.glAccountCode,
        currency: "MAD",
        isActive: true,
        currentBalanceCentimes: localBalance,
      },
    ],
    [localBalance],
  );

  const localReconciliation = useMemo<ReconciliationDto>(() => {
    const s = summarizeReconciliation(bankLines);
    return {
      bankAccountId: DEMO_BANK_ACCOUNT.id,
      matchedCount: s.matchedCount,
      unmatchedCount: s.unmatchedCount,
      matchedPercent: s.matchedPercent,
      unmatchedAmountCentimes: s.unmatchedAmountCentimes,
      total: s.bankLineCount,
    };
  }, [bankLines]);

  const localTransactions = useMemo<BankTransactionDto[]>(
    () =>
      bankLines.map((b) => ({
        id: b.id,
        bankAccountId: DEMO_BANK_ACCOUNT.id,
        valueDate: b.valueDate,
        label: b.label,
        amountCentimes: b.amountCentimes,
        reference: b.reference ?? null,
        matchedLedgerLineId: b.matchedLedgerLineId ?? null,
        lettrageCode: b.lettrageCode ?? null,
      })),
    [bankLines],
  );

  const loadAccountDetails = useCallback(async (accId: string) => {
    if (!hasRealApi) return;
    try {
      const [txRes, recRes] = await Promise.all([
        ledgerApi.treasuryTransactions(accId || undefined, 100),
        ledgerApi.treasuryReconciliation(accId || undefined),
      ]);
      if (txRes.ok) {
        const data = (await txRes.json()) as { items?: BankTransactionDto[] };
        setTransactions(data.items ?? []);
      }
      if (recRes.ok) {
        setReconciliation((await recRes.json()) as ReconciliationDto);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur de chargement des mouvements.");
    }
  }, []);

  const loadAccounts = useCallback(async () => {
    if (!hasRealApi) return;
    setLoading(true);
    setError(null);
    try {
      const res = await ledgerApi.treasuryAccounts();
      if (!res.ok) throw new Error((await readApiError(res)).message);
      const data = (await res.json()) as { items?: TreasuryAccountDto[] };
      const list = data.items ?? [];
      setAccounts(list);
      const activeId = selectedAccountId && list.some((a) => a.id === selectedAccountId)
        ? selectedAccountId
        : (list[0]?.id ?? "");
      setSelectedAccountId(activeId);
      await loadAccountDetails(activeId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur de chargement de la trésorerie.");
    } finally {
      setLoading(false);
    }
  }, [loadAccountDetails, selectedAccountId]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const activeAccounts = hasRealApi ? accounts : localAccounts;
  const activeTransactions = hasRealApi ? transactions : localTransactions;
  const activeReconciliation = hasRealApi ? reconciliation : localReconciliation;
  const selectedId = hasRealApi ? selectedAccountId : DEMO_BANK_ACCOUNT.id;
  const totalBalance = activeAccounts.reduce((s, a) => s + a.currentBalanceCentimes, 0);

  async function handleAddAccount(e: React.FormEvent) {
    e.preventDefault();
    if (!hasRealApi) return;
    setError(null);
    try {
      const res = await ledgerApi.createBankAccount({
        code: form.code.trim(),
        label: form.label.trim(),
        bankName: form.bankName.trim() || undefined,
        glAccountCode: form.glAccountCode.trim() || "5141",
      });
      if (!res.ok) throw new Error((await readApiError(res)).message);
      setShowAdd(false);
      setForm({ code: "BQ-002", label: "", bankName: "", glAccountCode: "5141" });
      await loadAccounts();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Création du compte impossible.");
    }
  }

  return (
    <div>
      <PageHeader
        title="Trésorerie"
        subtitle={`${frDateLabel()} · ${DEMO_ORG.legalName} · Comptes bancaires (classe 5), soldes & rapprochement`}
        right={
          <>
            {hasRealApi && (
              <button
                type="button"
                onClick={() => setShowAdd((v) => !v)}
                className="flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
              >
                <Plus className="h-4 w-4" />
                Compte bancaire
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate("banque")}
              className="flex items-center gap-1.5 rounded-full bg-[#8fe14a] px-5 py-2.5 text-sm font-medium text-slate-900 shadow-[0_4px_16px_rgba(120,200,40,0.35)] transition hover:brightness-95"
            >
              Rapprochement &amp; Import CSV
              <ArrowRight className="h-4 w-4" />
            </button>
          </>
        }
      />

      {error && (
        <div className="mb-4 rounded-2xl border border-red-200 bg-red-50 px-5 py-3 text-sm text-red-800" role="alert">
          {error}
        </div>
      )}

      {showAdd && hasRealApi && (
        <form onSubmit={(e) => void handleAddAccount(e)} className="card mb-5 grid gap-3 p-5 sm:grid-cols-5 items-end">
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
            Code
            <input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required className="rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm" />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
            Libellé
            <input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} required placeholder="Compte courant MAD" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
            Banque
            <input value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} placeholder="Attijariwafa / BMCE" className="rounded-xl border border-slate-300 px-3 py-2 text-sm" />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
            Compte CGNC
            <input value={form.glAccountCode} onChange={(e) => setForm({ ...form, glAccountCode: e.target.value })} required className="rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm" />
          </label>
          <button type="submit" className="rounded-full bg-[#141414] px-5 py-2.5 text-sm font-semibold text-white hover:bg-black">
            Ajouter
          </button>
        </form>
      )}

      {/* Bank Account Cards + Total Card */}
      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {activeAccounts.map((acc) => {
          const selected = acc.id === selectedId;
          return (
            <button
              key={acc.id}
              type="button"
              onClick={() => {
                setSelectedAccountId(acc.id);
                void loadAccountDetails(acc.id);
              }}
              className={`rounded-[1.6rem] p-5 text-left text-white transition ${
                selected
                  ? "bg-gradient-to-br from-emerald-500 to-teal-600 shadow-lg"
                  : "bg-gradient-to-br from-slate-700 to-slate-800 hover:brightness-105"
              }`}
            >
              <div className="flex items-center justify-between text-xs opacity-85">
                <span>{acc.bankName || "Banque"} · {acc.code}</span>
                <Landmark className="h-4 w-4" />
              </div>
              <p className="mt-3 font-mono text-2xl font-bold">{fmt(acc.currentBalanceCentimes)}</p>
              <p className="mt-1 text-xs opacity-85">
                {acc.label} · CGNC {acc.glAccountCode}
                {acc.accountNumberMasked ? ` · ${acc.accountNumberMasked}` : ""}
              </p>
            </button>
          );
        })}

        <div className="card p-5">
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-slate-600">Trésorerie totale</span>
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f1f2f4] text-slate-600">
              <Wallet className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 font-mono text-2xl font-bold text-slate-900">{fmt(totalBalance)}</p>
          <p className="mt-1 text-xs text-slate-500">Soldes comptables validés (MAD)</p>
        </div>

        {activeReconciliation && (
          <div className="card p-5">
            <div className="flex items-center justify-between">
              <span className="text-[13px] text-slate-600">Taux de rapprochement</span>
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
                <CheckCircle2 className="h-4 w-4" />
              </span>
            </div>
            <p className="mt-2 font-mono text-2xl font-bold text-emerald-700">{activeReconciliation.matchedPercent}%</p>
            <svg viewBox="0 0 100 8" className="mt-2 h-2 w-full" aria-hidden="true">
              <rect width="100" height="8" rx="4" fill="#e2e8f0" />
              <rect width={Math.min(100, Math.max(0, activeReconciliation.matchedPercent))} height="8" rx="4" fill="#10b981" />
            </svg>
            <p className="mt-1.5 text-xs text-slate-500">
              {activeReconciliation.matchedCount} / {activeReconciliation.total} lignes · Non rapproché : {fmt(activeReconciliation.unmatchedAmountCentimes)}
            </p>
          </div>
        )}
      </div>

      {/* Transactions table */}
      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-[16px] font-semibold text-slate-900">Mouvements bancaires récents</h2>
          <span className="text-xs text-slate-500">{activeTransactions.length} ligne(s)</span>
        </div>
        <div className="scroll-thin overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-[13px]">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-2.5 font-semibold">Date valeur</th>
                <th className="px-5 py-2.5 font-semibold">Libellé</th>
                <th className="px-5 py-2.5 font-semibold">Référence</th>
                <th className="px-5 py-2.5 text-right font-semibold">Montant (MAD)</th>
                <th className="px-5 py-2.5 text-center font-semibold">Rapprochement</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={5} className="p-10 text-center text-slate-400">Chargement…</td></tr>
              ) : activeTransactions.length === 0 ? (
                <tr><td colSpan={5} className="p-10 text-center text-slate-400">Aucun mouvement importé pour ce compte.</td></tr>
              ) : (
                activeTransactions.map((tx) => (
                  <tr key={tx.id} className="border-t border-slate-100 hover:bg-slate-50/70">
                    <td className="px-5 py-2.5 font-mono text-xs text-slate-600">{tx.valueDate}</td>
                    <td className="px-5 py-2.5 text-slate-800">{tx.label}</td>
                    <td className="px-5 py-2.5 font-mono text-xs text-slate-500">{tx.reference || "—"}</td>
                    <td className={`px-5 py-2.5 text-right font-mono font-semibold ${tx.amountCentimes >= 0 ? "text-emerald-700" : "text-slate-900"}`}>
                      {fmt(tx.amountCentimes)}
                    </td>
                    <td className="px-5 py-2.5 text-center">
                      {tx.matchedLedgerLineId ? (
                        <span className="rounded-full bg-lime-soft px-2.5 py-0.5 text-[11px] font-semibold text-slate-800">
                          Lettrée{tx.lettrageCode ? ` · ${tx.lettrageCode}` : ""}
                        </span>
                      ) : (
                        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                          En attente
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
