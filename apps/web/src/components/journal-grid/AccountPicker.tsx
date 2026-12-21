import { useMemo, useRef, useState } from "react";
import type { CgncAccountSeed } from "@kessef/ma-cgnc";

type Props = {
  accounts: readonly CgncAccountSeed[];
  value: string;
  onChange: (code: string) => void;
  inputRef?: (el: HTMLInputElement | null) => void;
  onAccountKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
};

/** CGNC account picker: type a code prefix or search the label; arrow keys + Enter, Tab to confirm. */
export function AccountPicker({ accounts, value, onChange, inputRef, onAccountKeyDown }: Props) {
  const [query, setQuery] = useState<string | null>(null);
  const [highlight, setHighlight] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const postable = useMemo(() => accounts.filter((a) => a.allowDirectPosting), [accounts]);
  const selected = postable.find((a) => a.code === value);

  const results = useMemo(() => {
    const q = (query ?? "").trim().toLowerCase();
    if (!q) return postable.slice(0, 8);
    return postable
      .filter((a) => a.code.includes(q) || a.labelFr.toLowerCase().includes(q))
      .slice(0, 8);
  }, [query, postable]);

  function pick(code: string) {
    onChange(code);
    setQuery(null);
  }

  return (
    <div className="relative">
      <input
        ref={inputRef}
        value={query ?? (selected ? `${selected.code} — ${selected.labelFr}` : value)}
        onChange={(e) => { setQuery(e.target.value); setHighlight(0); }}
        onFocus={(e) => { setQuery(e.target.value); e.target.select(); }}
        onBlur={() => setTimeout(() => setQuery(null), 150)}
        onKeyDown={(e) => {
          if (query !== null) {
            if (e.key === "ArrowDown") { e.preventDefault(); setHighlight((h) => Math.min(h + 1, results.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setHighlight((h) => Math.max(h - 1, 0)); }
            else if ((e.key === "Enter" || e.key === "Tab") && results[highlight]) {
              e.preventDefault(); pick(results[highlight]!.code); return;
            }
          }
          onAccountKeyDown?.(e);
        }}
        placeholder="3421, 4455, TVA…"
        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm focus:border-slate-900"
        autoComplete="off"
      />
      {query !== null && query.trim() !== "" && results.length > 0 && (
        <ul ref={listRef} className="scroll-thin absolute left-0 right-0 top-full z-30 mt-1 max-h-56 overflow-auto rounded-xl border border-slate-200 bg-white py-1 shadow-xl">
          {results.map((a, i) => (
            <li key={a.code}>
              <button
                type="button"
                onMouseDown={(e) => { e.preventDefault(); pick(a.code); }}
                className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] ${i === highlight ? "bg-[#eef9b8]" : "hover:bg-slate-50"}`}
              >
                <span className="font-mono font-semibold">{a.code}</span>
                <span className="truncate text-slate-600">{a.labelFr}</span>
                {a.vatRateBp != null && (
                  <span className="ml-auto shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                    TVA {a.vatRateBp / 100}%
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
