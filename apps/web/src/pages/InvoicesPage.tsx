import { useCallback, useEffect, useMemo, useState } from "react";
import {
  checkCashDeductibility,
  computeStampDutyCentimes,
  hashInvoicePayload,
} from "@kessef/ma-cgnc";
import { formatCentimesToMad, formatPieceNumber, parsePieceNumber } from "@kessef/ledger-engine";
import {
  AlertTriangle,
  CheckCircle2,
  FileCode,
  FileDown,
  Plus,
  Receipt,
  Rocket,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import {
  DEMO_INVOICES,
  DEMO_ORG,
  DEMO_VAT_RATES,
  type DemoEntry,
  type DemoInvoice,
} from "../lib/demo-data";
import { hasRealApi, ledgerApi, openAuthenticatedDocument, readApiError } from "../lib/api-client";
import type {
  EmitInvoiceResponse,
  InvoiceDto,
  PaymentMethod,
  VatRateDto,
} from "../lib/api-types";
import { frDateLabel, PageHeader } from "../components/layout/AppShell";

const fmt = (c: number) => formatCentimesToMad(c);

const STATUS_STYLE: Record<string, string> = {
  DRAFT: "bg-slate-100 text-slate-700",
  ISSUED: "bg-blue-100 text-blue-700",
  SENT: "bg-amber-100 text-amber-800",
  PARTIALLY_PAID: "bg-amber-100 text-amber-800",
  PAID: "bg-emerald-100 text-emerald-700",
  CANCELLED: "bg-red-100 text-red-700",
};

const STATUS_LABEL: Record<string, string> = {
  DRAFT: "Brouillon",
  ISSUED: "Émise",
  SENT: "Envoyée",
  PARTIALLY_PAID: "Partiel.",
  PAID: "Payée",
  CANCELLED: "Annulée",
};

type DraftLineForm = {
  itemNameFr: string;
  quantity: string;
  unitPriceMad: string;
  vatRateId: number;
  cgncRevenueAccount: string;
};

type Props = {
  entries: DemoEntry[];
  onPostedDemoEntry?: (entry: DemoEntry) => void;
  onRefreshLedger?: () => Promise<void>;
};

export function InvoicesPage({ entries, onPostedDemoEntry, onRefreshLedger }: Props) {
  const [invoices, setInvoices] = useState<InvoiceDto[]>(hasRealApi ? [] : DEMO_INVOICES);
  const [vatRates, setVatRates] = useState<VatRateDto[]>(DEMO_VAT_RATES);
  const [loading, setLoading] = useState(hasRealApi);
  const [emittingId, setEmittingId] = useState<number | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Create form state
  const [buyerName, setBuyerName] = useState("");
  const [buyerIce, setBuyerIce] = useState("");
  const [issueDate, setIssueDate] = useState("2026-12-21");
  const [dueDate, setDueDate] = useState("2027-01-20");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("VIREMENT");
  const [notesFr, setNotesFr] = useState("");
  const [lines, setLines] = useState<DraftLineForm[]>([
    { itemNameFr: "", quantity: "1", unitPriceMad: "1000", vatRateId: 1, cgncRevenueAccount: "7124" },
  ]);

  const loadInvoices = useCallback(async () => {
    if (!hasRealApi) return;
    setLoading(true);
    setError(null);
    try {
      const [invRes, vatRes] = await Promise.all([
        ledgerApi.listInvoices(),
        ledgerApi.listVatRates(),
      ]);
      if (!invRes.ok) throw new Error((await readApiError(invRes)).message);
      const invData = (await invRes.json()) as { items?: InvoiceDto[] };
      setInvoices(invData.items ?? []);
      if (vatRes.ok) {
        const vatData = (await vatRes.json()) as { items?: VatRateDto[] };
        if (vatData.items && vatData.items.length > 0) setVatRates(vatData.items);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur de chargement des factures.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInvoices();
  }, [loadInvoices]);

  const previewTotals = useMemo(() => {
    let ht = 0;
    let tva = 0;
    for (const l of lines) {
      const qtyMilli = Math.max(Math.round((Number(l.quantity.replace(",", ".")) || 0) * 1000), 0);
      const puCent = Math.max(Math.round((Number(l.unitPriceMad.replace(",", ".")) || 0) * 100), 0);
      const rate = vatRates.find((v) => v.id === l.vatRateId) ?? vatRates[0]!;
      const lineHt = Math.round((qtyMilli * puCent) / 1000);
      const lineTva = Math.round((lineHt * rate.rate_bp) / 10_000);
      ht += lineHt;
      tva += lineTva;
    }
    const ttc = ht + tva;
    const timbre = computeStampDutyCentimes(paymentMethod, ttc);
    const cashCheck = paymentMethod === "ESPECES" ? checkCashDeductibility(ttc) : { warning: false };
    return { ht, tva, ttc, timbre, grandTotal: ttc + timbre, cashWarning: cashCheck.message ?? null };
  }, [lines, paymentMethod, vatRates]);

  const kpis = useMemo(() => {
    const totalTtc = invoices.reduce((s, i) => s + i.grandTotalCentimes, 0);
    const draftCount = invoices.filter((i) => i.status === "DRAFT").length;
    const issuedCount = invoices.filter((i) => i.status === "ISSUED" || i.status === "PAID" || i.status === "SENT").length;
    const totalTva = invoices.reduce((s, i) => s + i.totalTvaCentimes, 0);
    return { totalTtc, draftCount, issuedCount, totalTva };
  }, [invoices]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!buyerName.trim()) {
      setError("Veuillez renseigner le nom du client.");
      return;
    }
    const payloadLines = lines.map((l) => {
      const rate = vatRates.find((v) => v.id === l.vatRateId) ?? vatRates[0]!;
      const cat: "S" | "Z" | "E" | "O" =
        rate.category_code ?? (rate.rate_bp > 0 ? "S" : rate.code === "EXO_EXPORT" ? "Z" : rate.code === "HORS_CHAMP" ? "O" : "E");
      return {
        itemNameFr: l.itemNameFr.trim() || "Prestation",
        quantityMilli: Math.max(Math.round((Number(l.quantity.replace(",", ".")) || 1) * 1000), 1),
        unitPriceHtCentimes: Math.max(Math.round((Number(l.unitPriceMad.replace(",", ".")) || 0) * 100), 0),
        vatRateId: rate.id,
        vatCode: rate.code,
        vatRateBp: rate.rate_bp,
        vatCategoryCode: cat,
        cgncRevenueAccount: l.cgncRevenueAccount.trim() || "7124",
      };
    });

    if (!hasRealApi) {
      const nextId = invoices.reduce((m, i) => Math.max(m, i.id), 0) + 1;
      const year = issueDate.slice(0, 4);
      const invNum = `FAC-${year}-${String(nextId).padStart(4, "0")}`;
      const newInv: DemoInvoice = {
        id: nextId,
        orgId: "demo",
        invoiceNumber: invNum,
        invoiceType: "380",
        status: "DRAFT",
        issueDate,
        issueSeq: null,
        dueDate: dueDate || null,
        sellerName: DEMO_ORG.legalName,
        sellerIce: DEMO_ORG.ice,
        sellerAddress: DEMO_ORG.city,
        buyerName: buyerName.trim(),
        buyerIce: buyerIce.trim() || null,
        currency: "MAD",
        totalHtCentimes: previewTotals.ht,
        totalTvaCentimes: previewTotals.tva,
        totalTtcCentimes: previewTotals.ttc,
        stampDutyCentimes: previewTotals.timbre,
        grandTotalCentimes: previewTotals.grandTotal,
        paymentMethod,
        einvUuid: null,
        einvFormat: "UBL_2.1",
        einvHashSha256: null,
        einvPreviousHash: null,
        einvDgiStatus: "PENDING",
        notesFr: notesFr.trim() || null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      setInvoices((prev) => [newInv, ...prev]);
      setNotice(`✓ Brouillon ${invNum} créé (mode démo).`);
      setShowCreate(false);
      setBuyerName("");
      setBuyerIce("");
      setNotesFr("");
      return;
    }

    try {
      const res = await ledgerApi.createInvoice({
        issueDate,
        dueDate: dueDate || undefined,
        buyerName: buyerName.trim(),
        buyerIce: buyerIce.trim() || undefined,
        paymentMethod,
        notesFr: notesFr.trim() || undefined,
        lines: payloadLines,
      });
      if (!res.ok) throw new Error((await readApiError(res)).message);
      const created = (await res.json()) as { invoiceNumber: string; cashWarning?: string | null };
      setNotice(
        `✓ Brouillon ${created.invoiceNumber} créé.${created.cashWarning ? ` ⚠ ${created.cashWarning}` : ""}`,
      );
      setShowCreate(false);
      setBuyerName("");
      setBuyerIce("");
      setNotesFr("");
      await loadInvoices();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Création impossible.");
    }
  }

  async function handleEmit(inv: InvoiceDto) {
    if (!window.confirm(`Émettre définitivement la facture ${inv.invoiceNumber} ? Cette action génère un hash SHA-256 chaîné et comptabilise l'écriture de vente.`)) {
      return;
    }
    setEmittingId(inv.id);
    setError(null);
    setNotice(null);

    if (!hasRealApi) {
      try {
        const issued = invoices
          .filter((i) => i.issueSeq !== null)
          .sort((a, b) => (b.issueSeq ?? 0) - (a.issueSeq ?? 0));
        const prevHash = issued[0]?.einvHashSha256 || "GENESIS";
        const nextSeq = (issued[0]?.issueSeq ?? 0) + 1;
        const hash = await hashInvoicePayload({
          id: inv.id,
          invoiceNumber: inv.invoiceNumber,
          issueDate: inv.issueDate,
          totalHtCentimes: inv.totalHtCentimes,
          totalTvaCentimes: inv.totalTvaCentimes,
          totalTtcCentimes: inv.totalTtcCentimes,
          grandTotalCentimes: inv.grandTotalCentimes,
          previousHash: prevHash,
        });
        const uuid = crypto.randomUUID();
        setInvoices((prev) =>
          prev.map((x) =>
            x.id === inv.id
              ? {
                  ...x,
                  status: "ISSUED",
                  issueSeq: nextSeq,
                  einvUuid: uuid,
                  einvHashSha256: hash,
                  einvPreviousHash: prevHash,
                  einvDgiStatus: "SUBMITTED",
                }
              : x,
          ),
        );
        if (onPostedDemoEntry) {
          let max = 0;
          for (const e of entries) {
            if (e.journalCode !== "VT") continue;
            const p = parsePieceNumber(e.pieceNumber);
            if (p) max = Math.max(max, p.seq);
          }
          const linesOut = [
            { id: crypto.randomUUID(), accountCode: "3421", label: `Facture ${inv.invoiceNumber} — ${inv.buyerName ?? "Client"}`, debitCentimes: inv.grandTotalCentimes, creditCentimes: 0 },
            { id: crypto.randomUUID(), accountCode: "7124", label: `Ventes ${inv.invoiceNumber}`, debitCentimes: 0, creditCentimes: inv.totalHtCentimes },
          ];
          if (inv.totalTvaCentimes > 0) {
            linesOut.push({ id: crypto.randomUUID(), accountCode: "4455", label: `TVA facturée ${inv.invoiceNumber}`, debitCentimes: 0, creditCentimes: inv.totalTvaCentimes });
          }
          if (inv.stampDutyCentimes > 0) {
            linesOut.push({ id: crypto.randomUUID(), accountCode: "4456", label: `Droit de timbre ${inv.invoiceNumber}`, debitCentimes: 0, creditCentimes: inv.stampDutyCentimes });
          }
          onPostedDemoEntry({
            id: crypto.randomUUID(),
            journalCode: "VT",
            pieceNumber: formatPieceNumber("VT", inv.issueDate.slice(0, 4), max + 1),
            entryDate: inv.issueDate,
            reference: inv.invoiceNumber,
            status: "posted",
            lines: linesOut,
          });
        }
        setNotice(`✓ Facture ${inv.invoiceNumber} émise (séquence #${nextSeq}, hash ${hash.slice(0, 12)}…) et écriture VT générée.`);
      } finally {
        setEmittingId(null);
      }
      return;
    }

    try {
      const res = await ledgerApi.emitInvoice(inv.id);
      if (!res.ok) throw new Error((await readApiError(res)).message);
      const data = (await res.json()) as EmitInvoiceResponse;
      setNotice(
        `✓ Facture ${data.invoiceNumber} émise — Seq #${data.seq} · Hash ${data.hash.slice(0, 12)}… · Pièce ${data.pieceNumber}`,
      );
      await loadInvoices();
      if (onRefreshLedger) await onRefreshLedger();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Émission impossible.");
    } finally {
      setEmittingId(null);
    }
  }

  async function handleDelete(inv: InvoiceDto) {
    if (!window.confirm(`Supprimer le brouillon ${inv.invoiceNumber} ?`)) return;
    setError(null);
    if (!hasRealApi) {
      setInvoices((prev) => prev.filter((x) => x.id !== inv.id));
      setNotice(`Brouillon ${inv.invoiceNumber} supprimé.`);
      return;
    }
    try {
      const res = await ledgerApi.deleteInvoice(inv.id);
      if (!res.ok) throw new Error((await readApiError(res)).message);
      setNotice(`Brouillon ${inv.invoiceNumber} supprimé.`);
      await loadInvoices();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Suppression impossible.");
    }
  }

  return (
    <div>
      <PageHeader
        title="Facturation"
        subtitle={`${frDateLabel()} · ${DEMO_ORG.legalName} · Conforme Art. 145 CGI · Hash chaîné DGI SHA-256`}
        right={
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="flex items-center gap-1.5 rounded-full bg-[#8fe14a] px-5 py-2.5 text-sm font-medium text-slate-900 shadow-[0_4px_16px_rgba(120,200,40,0.35)] transition hover:brightness-95"
          >
            <Plus className="h-4 w-4" />
            Nouvelle facture
          </button>
        }
      />

      {notice && (
        <div className="mb-4 rounded-2xl bg-lime-soft px-5 py-3 text-sm font-medium text-slate-800">{notice}</div>
      )}
      {error && (
        <div className="mb-4 rounded-2xl border border-red-200 bg-red-50 px-5 py-3 text-sm text-red-800" role="alert">
          {error}
        </div>
      )}

      {/* KPIs */}
      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="card p-5">
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-slate-600">Total Facturé TTC</span>
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f1f2f4] text-slate-600"><Receipt className="h-4 w-4" /></span>
          </div>
          <p className="mt-2 font-mono text-[26px] font-medium text-slate-900">{fmt(kpis.totalTtc)}</p>
          <p className="mt-1 text-xs text-slate-500">MAD ({invoices.length} facture(s))</p>
        </div>
        <div className="card p-5">
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-slate-600">Émises (Chaînées DGI)</span>
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"><ShieldCheck className="h-4 w-4" /></span>
          </div>
          <p className="mt-2 font-mono text-[26px] font-medium text-emerald-700">{kpis.issuedCount}</p>
          <p className="mt-1 text-xs text-slate-500">SHA-256 immuables</p>
        </div>
        <div className="card p-5">
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-slate-600">Brouillons à émettre</span>
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-amber-50 text-amber-600"><CheckCircle2 className="h-4 w-4" /></span>
          </div>
          <p className="mt-2 font-mono text-[26px] font-medium text-slate-900">{kpis.draftCount}</p>
          <p className="mt-1 text-xs text-slate-500">Écriture auto à l'émission</p>
        </div>
        <div className="card p-5">
          <div className="flex items-center justify-between">
            <span className="text-[13px] text-slate-600">TVA Collectée</span>
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f1f2f4] text-slate-600"><Receipt className="h-4 w-4" /></span>
          </div>
          <p className="mt-2 font-mono text-[26px] font-medium text-slate-900">{fmt(kpis.totalTva)}</p>
          <p className="mt-1 text-xs text-slate-500">Compte 4455</p>
        </div>
      </div>

      {/* Create draft panel */}
      {showCreate && (
        <form onSubmit={(e) => void handleCreate(e)} className="card mb-5 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-[17px] font-semibold text-slate-900">Créer une facture brouillon</h2>
            <button type="button" onClick={() => setShowCreate(false)} className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Fermer">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 lg:col-span-2">
              Client
              <input value={buyerName} onChange={(e) => setBuyerName(e.target.value)} required placeholder="Al Manar Distribution"
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900" />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              ICE Client
              <input value={buyerIce} onChange={(e) => setBuyerIce(e.target.value)} placeholder="001234567890123"
                className="rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900" />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              Date d'émission
              <input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} required
                className="rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900" />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              Mode de règlement
              <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900">
                <option value="VIREMENT">Virement</option>
                <option value="CHEQUE">Chèque</option>
                <option value="LCN">LCN</option>
                <option value="CARTE_CMI">Carte CMI</option>
                <option value="PRELEVEMENT">Prélèvement</option>
                <option value="ESPECES">Espèces (+0,25 % timbre)</option>
              </select>
            </label>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Lignes de facture</span>
              <button
                type="button"
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    { itemNameFr: "", quantity: "1", unitPriceMad: "0", vatRateId: 1, cgncRevenueAccount: "7124" },
                  ])
                }
                className="text-xs font-semibold text-emerald-700 hover:underline"
              >
                + Ajouter une ligne
              </button>
            </div>
            {lines.map((line, idx) => (
              <div key={idx} className="grid gap-2 sm:grid-cols-12 items-center">
                <input
                  value={line.itemNameFr}
                  onChange={(e) => setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, itemNameFr: e.target.value } : x)))}
                  placeholder="Désignation produit / service"
                  required
                  className="sm:col-span-4 rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <input
                  value={line.quantity}
                  onChange={(e) => setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, quantity: e.target.value } : x)))}
                  placeholder="Qté"
                  aria-label="Quantité"
                  className="sm:col-span-2 rounded-xl border border-slate-300 px-3 py-2 text-right font-mono text-sm"
                />
                <input
                  value={line.unitPriceMad}
                  onChange={(e) => setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, unitPriceMad: e.target.value } : x)))}
                  placeholder="PU HT (MAD)"
                  aria-label="Prix unitaire HT"
                  className="sm:col-span-2 rounded-xl border border-slate-300 px-3 py-2 text-right font-mono text-sm"
                />
                <select
                  value={line.vatRateId}
                  onChange={(e) => setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, vatRateId: Number(e.target.value) } : x)))}
                  aria-label="Taux TVA"
                  className="sm:col-span-2 rounded-xl border border-slate-300 px-2 py-2 text-xs"
                >
                  {vatRates.map((r) => (
                    <option key={r.id} value={r.id}>{(r.rate_bp / 100).toFixed(0)}% ({r.code})</option>
                  ))}
                </select>
                <div className="sm:col-span-2 flex items-center gap-1">
                  <input
                    value={line.cgncRevenueAccount}
                    onChange={(e) => setLines((prev) => prev.map((x, i) => (i === idx ? { ...x, cgncRevenueAccount: e.target.value } : x)))}
                    placeholder="7124"
                    aria-label="Compte produit CGNC"
                    className="w-full rounded-xl border border-slate-300 px-2 py-2 font-mono text-xs"
                  />
                  {lines.length > 1 && (
                    <button type="button" onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))} className="p-1.5 text-slate-400 hover:text-red-600" aria-label="Retirer">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 items-end">
            <label className="flex flex-col gap-1 text-xs font-medium text-slate-600">
              Échéance / Note
              <div className="flex gap-2">
                <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm" />
                <input value={notesFr} onChange={(e) => setNotesFr(e.target.value)} placeholder="Notes (optionnel)"
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm" />
              </div>
            </label>
            <div className="rounded-2xl bg-slate-50 px-4 py-3 text-xs space-y-1">
              <div className="flex justify-between"><span>HT</span><span className="font-mono">{fmt(previewTotals.ht)} MAD</span></div>
              <div className="flex justify-between"><span>TVA</span><span className="font-mono">{fmt(previewTotals.tva)} MAD</span></div>
              {previewTotals.timbre > 0 && (
                <div className="flex justify-between text-amber-700"><span>Droit de timbre (0,25 %)</span><span className="font-mono">{fmt(previewTotals.timbre)} MAD</span></div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-1 font-bold text-slate-900">
                <span>Net à payer</span><span className="font-mono">{fmt(previewTotals.grandTotal)} MAD</span>
              </div>
            </div>
          </div>

          {previewTotals.cashWarning && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {previewTotals.cashWarning}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="rounded-full border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700">
              Annuler
            </button>
            <button type="submit" className="rounded-full bg-[#141414] px-5 py-2 text-sm font-semibold text-white hover:bg-black">
              Enregistrer le brouillon
            </button>
          </div>
        </form>
      )}

      {/* Invoice list */}
      <section className="card overflow-hidden">
        <div className="scroll-thin overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 font-semibold">N° Facture</th>
                <th className="px-4 py-3 font-semibold">Client</th>
                <th className="px-4 py-3 font-semibold">Date</th>
                <th className="px-4 py-3 text-right font-semibold">HT</th>
                <th className="px-4 py-3 text-right font-semibold">Net à payer</th>
                <th className="px-4 py-3 text-center font-semibold">Statut</th>
                <th className="px-4 py-3 text-center font-semibold">DGI</th>
                <th className="px-4 py-3 text-center font-semibold">Hash SHA-256</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={9} className="p-10 text-center text-slate-400">Chargement…</td></tr>
              ) : invoices.length === 0 ? (
                <tr><td colSpan={9} className="p-10 text-center text-slate-400">Aucune facture. Cliquez sur « Nouvelle facture » pour commencer.</td></tr>
              ) : (
                invoices.map((inv) => (
                  <tr key={inv.id} className="border-t border-slate-100 hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900">{inv.invoiceNumber}</td>
                    <td className="px-4 py-3">
                      <span className="font-medium text-slate-800">{inv.buyerName || "—"}</span>
                      {inv.buyerIce && <span className="block font-mono text-[11px] text-slate-400">ICE {inv.buyerIce}</span>}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">{inv.issueDate}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-600">{fmt(inv.totalHtCentimes)}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900">
                      {fmt(inv.grandTotalCentimes)}
                      {inv.stampDutyCentimes > 0 && (
                        <span className="block text-[10px] font-normal text-amber-700">incl. timbre {fmt(inv.stampDutyCentimes)}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${STATUS_STYLE[inv.status] ?? "bg-slate-100 text-slate-700"}`}>
                        {STATUS_LABEL[inv.status] ?? inv.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        inv.einvDgiStatus === "VALIDATED"
                          ? "bg-emerald-100 text-emerald-700"
                          : inv.einvDgiStatus === "SUBMITTED"
                            ? "bg-blue-100 text-blue-700"
                            : "bg-slate-100 text-slate-500"
                      }`}>
                        {inv.einvDgiStatus}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center font-mono text-[11px] text-slate-500" title={inv.einvHashSha256 ?? "Non émise"}>
                      {inv.einvHashSha256 ? `${inv.einvHashSha256.slice(0, 10)}…` : "—"}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {inv.status === "DRAFT" && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleEmit(inv)}
                              disabled={emittingId === inv.id}
                              className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                            >
                              <Rocket className="h-3 w-3" />
                              {emittingId === inv.id ? "…" : "Émettre"}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDelete(inv)}
                              className="rounded-full p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                              title="Supprimer le brouillon"
                              aria-label="Supprimer le brouillon"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                        {hasRealApi && (
                          <>
                            <button
                              type="button"
                              onClick={() => void openAuthenticatedDocument(`/api/invoices/${inv.id}/pdf`)}
                              className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                              title="Aperçu PDF / Imprimer"
                              aria-label="Aperçu PDF"
                            >
                              <FileDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void openAuthenticatedDocument(`/api/invoices/${inv.id}/ubl`, `${inv.invoiceNumber}.xml`)}
                              className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                              title="Télécharger XML UBL 2.1"
                              aria-label="Télécharger UBL XML"
                            >
                              <FileCode className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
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
