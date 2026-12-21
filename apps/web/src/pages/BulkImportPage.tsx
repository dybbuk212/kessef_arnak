import { useMemo, useRef, useState } from "react";
// Excel parsing (ExcelJS) is loaded lazily in onFile() so it stays out of the initial bundle.
import { formatCentimesToMad, formatPieceNumber, parsePieceNumber } from "@kessef/ledger-engine";
import { IMPORT_TEMPLATE_CSV, parseImportCsv, type ImportParseResult } from "@kessef/import-engine";
import { FISCAL_YEAR, type DemoEntry } from "../lib/demo-data";
import { PageHeader } from "../components/layout/AppShell";

type Props = { existingEntries: DemoEntry[]; onImportEntries: (entries: DemoEntry[]) => void; embedded?: boolean };

function downloadTemplate() {
  const blob = new Blob([IMPORT_TEMPLATE_CSV], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = "kessef-modele-import.csv"; a.click();
  URL.revokeObjectURL(url);
}


/** ExcelJS cell value -> plain text (handles dates, formula results, rich text). */
function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  if (typeof value === "object") {
    const o = value as Record<string, unknown>;
    if (Array.isArray(o.richText)) return o.richText.map((seg) => cellText((seg as Record<string, unknown>)?.text)).join("");
    if ("result" in o) return cellText(o.result);
    if (typeof o.text === "string") return o.text;
  }
  return "";
}

function csvEscape(field: string): string {
  const needsQuotes = field.includes(";") || field.includes('"') || field.includes("\n") || field.includes("\r");
  return needsQuotes ? '"' + field.split('"').join('""') + '"' : field;
}

export function BulkImportPage({ existingEntries, onImportEntries, embedded = false }: Props) {
  const [csvText, setCsvText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const result: ImportParseResult | null = useMemo(() => {
    if (!csvText.trim()) return null;
    try { return parseImportCsv(csvText, { fiscalYear: FISCAL_YEAR, defaultJournalCode: "OD" }); }
    catch (err) { return { groups: [], rowErrors: [], fatalErrors: [err instanceof Error ? err.message : String(err)], summary: { rowCount: 0, groupCount: 0, balancedGroupCount: 0, errorGroupCount: 0, validRowCount: 0 } }; }
  }, [csvText]);

  async function onFile(file: File) {
    setFileName(file.name);
    try {
      if (/\.csv$/i.test(file.name) || file.type === "text/csv") {
        setCsvText(await file.text());
      } else {
        // .xlsx: read the first sheet with ExcelJS in the browser, convert it
        // to CSV text, then feed the exact same parser the Queue consumer uses.
        // (exceljs replaces the vulnerable SheetJS `xlsx` npm package — see SECURITY.md)
        const buf = await file.arrayBuffer();
        const mod = (await import("exceljs")) as unknown as { default?: unknown; Workbook?: unknown };
        const WorkbookCtor = (mod.default ?? mod.Workbook) as new () => {
          xlsx: { load(data: ArrayBuffer): Promise<unknown> };
          worksheets: Array<{ eachRow(options: { includeEmpty: boolean }, cb: (row: { values: unknown }) => void): void }>;
        };
        const wb = new WorkbookCtor();
        await wb.xlsx.load(buf);
        const ws = wb.worksheets[0];
        if (!ws) throw new Error("Aucune feuille dans le classeur.");
        const lines: string[] = [];
        ws.eachRow({ includeEmpty: false }, (row) => {
          const vals = ((row.values as unknown[]) ?? []).slice(1).map(cellText);
          while (vals.length > 0 && vals[vals.length - 1] === "") vals.pop();
          lines.push(vals.map(csvEscape).join(";"));
        });
        setCsvText(lines.join("\n"));
      }
      setNotice(null);
    } catch (err) {
      setNotice(`⚠ Fichier illisible : ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  function nextSeq(journalCode: string): number {
    let max = 0;
    for (const e of existingEntries) {
      if (e.journalCode !== journalCode) continue;
      const p = parsePieceNumber(e.pieceNumber);
      if (p) max = Math.max(max, p.seq);
    }
    return max + 1;
  }

  function doImport() {
    if (!result || result.groups.length === 0) return;
    // Sequential numbering per journal for this batch (mirrors the API consumer).
    const seq = new Map<string, number>();
    const entries: DemoEntry[] = result.groups.map((g) => {
      const cur = seq.get(g.journalCode) ?? nextSeq(g.journalCode);
      seq.set(g.journalCode, cur + 1);
      const parsedPiece = g.pieceNumber ? parsePieceNumber(g.pieceNumber) : null;
      return {
        id: crypto.randomUUID(),
        journalCode: g.journalCode,
        pieceNumber: parsedPiece ? g.pieceNumber! : formatPieceNumber(g.journalCode, FISCAL_YEAR, cur),
        entryDate: g.entryDate,
        reference: parsedPiece ? g.reference : (g.pieceNumber ?? g.reference),
        status: "draft" as const, // imports are NEVER posted automatically
        lines: g.lines.map((l) => ({
          id: crypto.randomUUID(), accountCode: l.accountCode, label: l.label,
          debitCentimes: l.debitCentimes, creditCentimes: l.creditCentimes, lettrageCode: null,
        })),
      };
    });
    onImportEntries(entries);
    const balanced = entries.length;
    setNotice(`✓ ${balanced} écriture(s) importée(s) en BROUILLON — relisez-les au Journal avant validation. (En production : upload R2 + Queue kessef-import-jobs, même parser.)`);
  }

  return (
    <div>
      {!embedded && (<PageHeader
        title="Import en masse Excel / CSV"
        subtitle="1) Téléchargez le modèle et remplissez-le dans Excel  ·  2) Déposez le fichier ici  ·  3) Contrôlez l'aperçu puis importez en brouillons. Les lignes sont regroupées en écritures (Date + Journal + Pièce/Référence) et chaque écriture est vérifiée débit = crédit par packages/import-engine."
        right={
          <button onClick={downloadTemplate} className="rounded-full bg-[#d9ff3f] px-5 py-2.5 text-sm font-semibold text-[#141414]">
            ⬇ Modèle CSV
          </button>
        }
      />)}

      <div className="card p-5">
        <div
          className="rounded-3xl border-2 border-dashed border-slate-300 bg-slate-50 px-6 py-10 text-center hover:border-slate-900"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void onFile(f); }}
        >
          <div className="text-4xl">📊</div>
          <p className="mt-2 font-medium">Glissez votre fichier Excel (.xlsx) ou CSV ici</p>
          <p className="mt-1 text-sm text-slate-500">Colonnes : Date · Journal · Pièce · Compte · Libellé · Débit · Crédit · Référence · Tiers</p>
          <button onClick={() => fileRef.current?.click()} className="mt-4 rounded-full bg-[#141414] px-6 py-2.5 text-sm font-semibold text-white">
            Choisir un fichier
          </button>
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); }} />
          {fileName && <p className="mt-3 font-mono text-xs text-slate-500">{fileName}</p>}
          <button onClick={() => { setCsvText(IMPORT_TEMPLATE_CSV); setFileName("modèle intégré (aperçu)"); }}
            className="mt-2 text-[13px] font-medium text-slate-600 underline-offset-2 hover:underline">
            ou charger le modèle intégré pour tester
          </button>
        </div>

        <label className="mt-4 block text-xs font-medium text-slate-600">
          Contenu CSV détecté (modifiable)
          <textarea value={csvText} onChange={(e) => setCsvText(e.target.value)} rows={5}
            placeholder="Date;Journal;Piece;Compte;Libelle;Debit;Credit;Reference"
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-[12.5px]" />
        </label>
        {notice && <div className="mt-3 rounded-2xl bg-[#eef9b8] px-4 py-3 text-sm font-medium text-slate-800">{notice}</div>}
      </div>

      {result && (
        <>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { v: String(result.summary.rowCount), l: "Lignes lues" },
              { v: String(result.summary.groupCount), l: "Écritures détectées" },
              { v: String(result.summary.balancedGroupCount), l: "Équilibrées ✓" },
              { v: String(result.rowErrors.length + result.summary.errorGroupCount), l: "Erreurs à corriger" },
            ].map((k) => (
              <div key={k.l} className="card p-5">
                <div className="text-3xl font-semibold">{k.v}</div>
                <div className="mt-1 text-[13px] text-slate-500">{k.l}</div>
              </div>
            ))}
          </div>

          {result.fatalErrors.map((f) => (
            <div key={f} className="mt-3 rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">⚠ {f}</div>
          ))}
          {result.rowErrors.length > 0 && (
            <div className="card mt-4 border-red-200 p-5">
              <h2 className="font-semibold text-red-700">Lignes rejetées ({result.rowErrors.length})</h2>
              <ul className="mt-2 space-y-1 text-sm text-slate-600">
                {result.rowErrors.slice(0, 20).map((e, i) => (
                  <li key={i}><span className="font-mono font-medium">Ligne {e.rowNumber}</span> — {e.message}</li>
                ))}
              </ul>
            </div>
          )}

          <section className="card mt-4 p-5">
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <h2 className="text-lg font-semibold">Aperçu des écritures</h2>
              <span className="text-xs text-slate-400">importées en brouillon, jamais postées automatiquement</span>
              <button onClick={doImport} disabled={result.groups.length === 0}
                className="ml-auto rounded-full bg-[#141414] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-40">
                Importer {result.groups.length} écriture(s) en brouillon
              </button>
            </div>
            <div className="space-y-3">
              {result.groups.map((g) => (
                <div key={g.key} className={`rounded-2xl border px-4 py-3 ${g.isBalanced ? "border-slate-200 bg-white" : "border-amber-300 bg-amber-50"}`}>
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-mono font-semibold">{g.journalCode} · {g.entryDate}</span>
                    {g.pieceNumber && <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-xs">{g.pieceNumber}</span>}
                    {g.reference && <span className="text-slate-500">réf. {g.reference}</span>}
                    <span className="ml-auto font-mono text-xs">
                      D {formatCentimesToMad(g.totalDebitCentimes)} / C {formatCentimesToMad(g.totalCreditCentimes)}
                    </span>
                    <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${g.isBalanced ? "bg-[#d9ff3f]" : "bg-amber-500 text-white"}`}>
                      {g.isBalanced ? "Équilibrée" : "Déséquilibrée"}
                    </span>
                  </div>
                  <ul className="mt-2 space-y-0.5 text-[13px] text-slate-600">
                    {g.lines.map((l, i) => (
                      <li key={i} className="font-mono">
                        <span className="font-semibold">{l.accountCode}</span> {l.label}
                        <span className="float-right">{l.debitCentimes ? formatCentimesToMad(l.debitCentimes) : ""} {l.creditCentimes ? formatCentimesToMad(l.creditCentimes) : ""}</span>
                      </li>
                    ))}
                  </ul>
                  {!g.isBalanced && g.errors.length > 0 && (
                    <p className="mt-2 text-xs font-medium text-amber-800">{g.errors.join(" · ")}</p>
                  )}
                </div>
              ))}
              {result.groups.length === 0 && <p className="py-4 text-center text-slate-400">Aucune écriture détectée — vérifiez les en-têtes du fichier.</p>}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
