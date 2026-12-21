import { formatCentimesToMad } from "@kessef/ledger-engine";

type Props = {
  totalDebitCentimes: number;
  totalCreditCentimes: number;
  isBalanced: boolean;
  activeLineCount: number;
  hasInvalidAmount: boolean;
};

export function BalanceFooter({ totalDebitCentimes, totalCreditCentimes, isBalanced, activeLineCount, hasInvalidAmount }: Props) {
  const diff = totalDebitCentimes - totalCreditCentimes;
  return (
    <div className={`flex flex-wrap items-center gap-x-6 gap-y-1 rounded-2xl px-4 py-3 ${isBalanced ? "bg-[#eef9b8]" : "bg-slate-100"}`}>
      <span className="text-sm text-slate-600">
        Débit <strong className="font-mono text-slate-900">{formatCentimesToMad(totalDebitCentimes)}</strong>
      </span>
      <span className="text-sm text-slate-600">
        Crédit <strong className="font-mono text-slate-900">{formatCentimesToMad(totalCreditCentimes)}</strong>
      </span>
      <span className="text-sm text-slate-600">
        Écart{" "}
        <strong className={`font-mono ${diff === 0 ? "text-emerald-700" : "text-red-600"}`}>
          {formatCentimesToMad(diff)}
        </strong>
      </span>
      <span className="ml-auto text-xs font-medium">
        {hasInvalidAmount ? (
          <span className="text-red-600">⚠ Montant invalide (2 décimales max)</span>
        ) : isBalanced ? (
          <span className="text-emerald-700">✓ Écriture équilibrée — prête à valider</span>
        ) : activeLineCount < 2 ? (
          <span className="text-slate-500">Ajoutez au moins 2 lignes avec compte + montant</span>
        ) : (
          <span className="text-amber-700">Écriture déséquilibrée — validation bloquée</span>
        )}
      </span>
    </div>
  );
}
