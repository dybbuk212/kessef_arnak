import { useState } from "react";
import { Building2, LogOut, Plus, ShieldCheck } from "lucide-react";
import { apiCreateOrg, apiSwitchOrg, setActiveOrgId, type CreateOrgPayload, type MeResponse } from "../lib/api-client";

const ROLE_STYLES: Record<string, string> = {
  owner: "bg-purple-100 text-purple-700",
  accountant: "bg-blue-100 text-blue-700",
  fiduciaire: "bg-emerald-100 text-emerald-700",
  viewer: "bg-slate-100 text-slate-700",
};

function slugify(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export function SelectOrgPage({
  userName,
  memberships,
  activeOrgId,
  onSelected,
  onSignOut,
  onCancel,
}: {
  userName: string;
  memberships: MeResponse["memberships"];
  activeOrgId: string | null;
  onSelected: (orgId: string) => Promise<void>;
  onSignOut: () => void;
  onCancel?: () => void;
}) {
  const [showCreate, setShowCreate] = useState(memberships.length === 0);
  const [legalName, setLegalName] = useState("");
  const [slug, setSlug] = useState("");
  const [legalForm, setLegalForm] = useState<CreateOrgPayload["legalForm"]>("SARL");
  const [ice, setIce] = useState("");
  const [identifiantFiscal, setIdentifiantFiscal] = useState("");
  const [rcCity, setRcCity] = useState("Tanger");
  const [d1BindingName, setD1BindingName] = useState("TENANT_DB_001");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSelect(orgId: string) {
    setBusy(true);
    setError(null);
    try {
      await apiSwitchOrg(orgId);
      setActiveOrgId(orgId);
      await onSelected(orgId);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sélection impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const cleanSlug = (slug.trim() || slugify(legalName)).replace(/^-+|-+$/g, "");
      const created = await apiCreateOrg({
        slug: cleanSlug,
        legalName: legalName.trim(),
        legalForm,
        ice: ice.replace(/[^\d]/g, ""),
        identifiantFiscal: identifiantFiscal.replace(/[^\d]/g, ""),
        rcCity: rcCity.trim() || undefined,
        d1BindingName: d1BindingName.trim() || "TENANT_DB_001",
      });
      await apiSwitchOrg(created.id);
      setActiveOrgId(created.id);
      await onSelected(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Création de l'organisation impossible.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bg-dots flex min-h-screen items-center justify-center px-4 py-10">
      <div className="card w-full max-w-xl p-7">
        <div className="text-center">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#111111] text-[26px] font-black text-lime-brand shadow-md">
            K
          </span>
          <h1 className="mt-4 text-2xl font-extrabold text-slate-900">
            {memberships.length === 0 ? "Créer votre organisation" : "Sélectionnez votre organisation"}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Connecté en tant que <strong>{userName}</strong>
          </p>
        </div>

        {error && (
          <div className="mt-5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
            {error}
          </div>
        )}

        {memberships.length > 0 && (
          <div className="mt-6 space-y-2.5">
            {memberships.map((m) => {
              const isActive = m.organization.id === activeOrgId;
              return (
                <button
                  key={m.organization.id}
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSelect(m.organization.id)}
                  className={`flex w-full items-center gap-3 rounded-2xl border p-4 text-left transition ${
                    isActive
                      ? "border-emerald-400 bg-emerald-50 shadow-sm"
                      : "border-slate-200 bg-white hover:border-emerald-300 hover:bg-emerald-50/40"
                  }`}
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-navy text-xs font-bold text-white">
                    {m.organization.legalName.slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-slate-900">{m.organization.legalName}</p>
                    <p className="text-xs text-slate-500">
                      {m.organization.legalForm ? `${m.organization.legalForm} · ` : ""}
                      {m.organization.ice ? `ICE ${m.organization.ice} · ` : ""}
                      {m.organization.id}
                    </p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${ROLE_STYLES[m.role] ?? ROLE_STYLES.viewer}`}>
                    {m.role}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {memberships.length > 0 && !showCreate && (
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-300 py-3 text-sm font-semibold text-slate-600 transition hover:border-emerald-400 hover:text-emerald-700"
          >
            <Plus className="h-4 w-4" />
            Créer une nouvelle organisation
          </button>
        )}

        {showCreate && (
          <form onSubmit={(e) => void handleCreate(e)} className="mt-6 space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-5">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
              <Building2 className="h-4 w-4 text-emerald-600" />
              Nouvelle entité (D1 unique `kessef`)
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-semibold text-slate-600 sm:col-span-2">
                Raison sociale *
                <input
                  required
                  value={legalName}
                  onChange={(e) => {
                    setLegalName(e.target.value);
                    if (!slug) setSlug(slugify(e.target.value));
                  }}
                  placeholder="Atlas Négoce SARL"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-normal"
                />
              </label>

              <label className="text-xs font-semibold text-slate-600">
                Slug *
                <input
                  required
                  value={slug}
                  onChange={(e) => setSlug(slugify(e.target.value))}
                  placeholder="atlas-negoce"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-normal"
                />
              </label>

              <label className="text-xs font-semibold text-slate-600">
                Forme juridique
                <select
                  value={legalForm}
                  onChange={(e) => setLegalForm(e.target.value as CreateOrgPayload["legalForm"])}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-normal"
                >
                  <option value="SARL">SARL</option>
                  <option value="SARL_AU">SARL AU</option>
                  <option value="SA">SA</option>
                  <option value="SNC">SNC</option>
                  <option value="AUTO_ENTREPRENEUR">Auto-entrepreneur</option>
                  <option value="OTHER">Autre</option>
                </select>
              </label>

              <label className="text-xs font-semibold text-slate-600">
                ICE (15 chiffres) *
                <input
                  required
                  value={ice}
                  onChange={(e) => setIce(e.target.value)}
                  placeholder="001234567000089"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-normal"
                />
              </label>

              <label className="text-xs font-semibold text-slate-600">
                Identifiant Fiscal IF (7-8 chiffres) *
                <input
                  required
                  value={identifiantFiscal}
                  onChange={(e) => setIdentifiantFiscal(e.target.value)}
                  placeholder="12345678"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-normal"
                />
              </label>

              <label className="text-xs font-semibold text-slate-600">
                Ville RC
                <input
                  value={rcCity}
                  onChange={(e) => setRcCity(e.target.value)}
                  placeholder="Tanger"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-normal"
                />
              </label>

              <label className="text-xs font-semibold text-slate-600">
                Binding D1
                <input
                  required
                  value={d1BindingName}
                  onChange={(e) => setD1BindingName(e.target.value.toUpperCase())}
                  placeholder="TENANT_DB_001"
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-normal"
                />
              </label>
            </div>

            <div className="flex items-center gap-2 pt-2">
              <button
                type="submit"
                disabled={busy}
                className="flex flex-1 items-center justify-center gap-2 rounded-full bg-navy py-2.5 text-sm font-bold text-white transition hover:brightness-125 disabled:opacity-60"
              >
                <ShieldCheck className="h-4 w-4 text-lime-brand" />
                {busy ? "Création…" : "Créer et activer l'organisation"}
              </button>
              {memberships.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="rounded-full border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700"
                >
                  Annuler
                </button>
              )}
            </div>
          </form>
        )}

        <div className="mt-6 flex items-center justify-between border-t border-slate-200 pt-4 text-xs">
          {onCancel && memberships.length > 0 ? (
            <button type="button" onClick={onCancel} className="font-semibold text-slate-600 hover:text-slate-900">
              ← Retour au tableau de bord
            </button>
          ) : (
            <span className="text-slate-400">Multi-entités · isolation D1</span>
          )}
          <button type="button" onClick={onSignOut} className="flex items-center gap-1 font-semibold text-slate-600 hover:text-red-600">
            <LogOut className="h-3.5 w-3.5" />
            Se déconnecter
          </button>
        </div>
      </div>
    </div>
  );
}
