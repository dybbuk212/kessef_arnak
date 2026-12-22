import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { AlertCircle, Boxes, RefreshCw, Store } from "lucide-react";
import { apiJson, hasRealApi } from "../lib/api-client";
import { formatCentimesToMad } from "@kessef/ledger-engine";

type StoreRow = { id: string; code: string; name: string; address?: string | null; isActive: number | boolean };
type StockRow = { productId: string; sku: string; name: string; quantityMilli: number; minimumMilli: number; lastPurchaseHtCentimes: number };
type ClosingRow = { id: string; sourceKey: string; businessDate: string; zNumber: string; grossSalesCentimes: number; vatCentimes: number; status: string; registerCode: string; storeName: string };
type Tab = "stores" | "stock" | "closings";

const tabs: Array<{ id: Tab; title: string }> = [
  { id: "stores", title: "Magasins et caisses" },
  { id: "stock", title: "Produits et stock" },
  { id: "closings", title: "Clôtures Z" },
];

export function CommercePage() {
  const [tab, setTab] = useState<Tab>("stores");
  const [stores, setStores] = useState<StoreRow[]>([]);
  const [stock, setStock] = useState<StockRow[]>([]);
  const [closings, setClosings] = useState<ClosingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!hasRealApi) {
      setLoading(false);
      setError("Connectez cette page au Worker Kessef pour afficher les données réelles de l’entreprise.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [storeResult, stockResult, closingResult] = await Promise.all([
        apiJson<{ items: StoreRow[] }>("/api/commerce/stores"),
        apiJson<{ items: StockRow[] }>("/api/commerce/stock"),
        apiJson<{ items: ClosingRow[] }>("/api/commerce/pos/closings"),
      ]);
      setStores(storeResult.items);
      setStock(stockResult.items);
      setClosings(closingResult.items);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Chargement des données commerce impossible.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-lime-700">Même entreprise · même comptabilité</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">Commerce hypermarché</h1>
          <p className="mt-1 text-sm text-slate-500">Magasins, produits, stock et clôtures POS reliés au tenant et au grand livre Kessef.</p>
        </div>
        <button type="button" onClick={() => void refresh()} disabled={loading} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm disabled:opacity-50">
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Actualiser
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Summary icon={<Store className="h-4 w-4" />} label="Magasins" value={String(stores.length)} />
        <Summary icon={<Boxes className="h-4 w-4" />} label="Références stockables" value={String(stock.length)} />
        <Summary icon={<span className="text-sm font-black">Z</span>} label="Clôtures POS" value={String(closings.length)} />
      </div>

      {error && <div role="alert" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}

      <div className="card overflow-hidden">
        <div className="flex gap-1 overflow-x-auto border-b border-slate-100 p-2">
          {tabs.map((item) => <button key={item.id} type="button" onClick={() => setTab(item.id)} className={`rounded-lg px-3 py-2 text-sm font-semibold ${tab === item.id ? "bg-lime-100 text-lime-900" : "text-slate-500 hover:bg-slate-50"}`}>{item.title}</button>)}
        </div>
        {loading ? <p className="p-8 text-center text-sm text-slate-500">Chargement…</p> : (
          <div className="overflow-x-auto">
            {tab === "stores" && <table className="w-full min-w-[600px] text-left text-sm"><thead><tr><Th>Code</Th><Th>Magasin</Th><Th>Adresse</Th><Th>État</Th></tr></thead><tbody>{stores.map((row) => <tr key={row.id} className="border-t border-slate-100"><Td>{row.code}</Td><Td>{row.name}</Td><Td>{row.address || "—"}</Td><Td>{row.isActive ? "Actif" : "Inactif"}</Td></tr>)}</tbody></table>}
            {tab === "stock" && <table className="w-full min-w-[700px] text-left text-sm"><thead><tr><Th>SKU</Th><Th>Produit</Th><Th>Quantité</Th><Th>Minimum</Th><Th>Dernier achat HT</Th></tr></thead><tbody>{stock.map((row) => <tr key={row.productId} className="border-t border-slate-100"><Td>{row.sku}</Td><Td>{row.name}</Td><Td>{(row.quantityMilli / 1000).toLocaleString("fr-MA")}</Td><Td>{(row.minimumMilli / 1000).toLocaleString("fr-MA")}</Td><Td>{formatCentimesToMad(row.lastPurchaseHtCentimes)}</Td></tr>)}</tbody></table>}
            {tab === "closings" && <table className="w-full min-w-[760px] text-left text-sm"><thead><tr><Th>Date</Th><Th>Magasin</Th><Th>Caisse</Th><Th>N° Z</Th><Th>Ventes TTC</Th><Th>Statut</Th></tr></thead><tbody>{closings.map((row) => <tr key={row.id} className="border-t border-slate-100"><Td>{row.businessDate}</Td><Td>{row.storeName}</Td><Td>{row.registerCode}</Td><Td>{row.zNumber}</Td><Td>{formatCentimesToMad(row.grossSalesCentimes)}</Td><Td>{row.status}</Td></tr>)}</tbody></table>}
            {!error && (tab === "stores" ? stores.length === 0 : tab === "stock" ? stock.length === 0 : closings.length === 0) && <p className="p-8 text-center text-sm text-slate-500">Aucune donnée pour le moment.</p>}
          </div>
        )}
      </div>
      <p className="text-xs text-slate-500">Les données proviennent des API commerce du Worker et du D1 de l’entreprise active. La génération des écritures comptables reste soumise à revue humaine.</p>
    </section>
  );
}

function Summary({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return <div className="card flex items-center gap-3 p-4"><span className="flex h-9 w-9 items-center justify-center rounded-xl bg-lime-100 text-lime-800">{icon}</span><div><p className="text-xs text-slate-500">{label}</p><p className="text-xl font-bold text-slate-900">{value}</p></div></div>;
}
function Th({ children }: { children: ReactNode }) { return <th className="bg-slate-50 px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-500">{children}</th>; }
function Td({ children }: { children: ReactNode }) { return <td className="px-4 py-3 text-slate-700">{children}</td>; }
