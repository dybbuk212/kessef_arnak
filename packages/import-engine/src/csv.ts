/**
 * Delimited-text parser for Excel exports.
 * Moroccan Excel (FR) typically saves CSV with ";" as separator and ","
 * as decimal separator — the parser auto-detects ; , or tab from the header
 * line, and honours quoted fields ("...""...") and CRLF/BOM.
 */
export function detectDelimiter(firstLine: string): string {
  const candidates = [";", ",", "\t", "|"];
  let best = ",";
  let bestCount = -1;
  for (const d of candidates) {
    const count = firstLine.split(d).length - 1;
    if (count > bestCount) { best = d; bestCount = count; }
  }
  return best;
}

export function parseDelimitedText(text: string): string[][] {
  const clean = text.replace(/^﻿/, "");
  const lines = clean.split(/\r\n|\n|\r/).filter((l) => l.trim() !== "" || false);
  if (lines.length === 0) return [];
  const delimiter = detectDelimiter(lines[0]!);

  const rows: string[][] = [];
  for (const line of lines) {
    const cells: string[] = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]!;
      if (inQuotes) {
        if (ch === '"') {
          if (line[i + 1] === '"') { current += '"'; i++; }
          else inQuotes = false;
        } else current += ch;
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        cells.push(current.trim());
        current = "";
      } else current += ch;
    }
    cells.push(current.trim());
    rows.push(cells);
  }
  return rows;
}

export function rowsToObjects(rows: string[][]): Array<Record<string, string>> {
  if (rows.length === 0) return [];
  const headers = rows[0]!.map((h) => normalizeHeader(h));
  return rows.slice(1).map((cells) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => { obj[h] = cells[i] ?? ""; });
    return obj;
  });
}

export function normalizeHeader(raw: string): string {
  // Manual scan (no regex on uncontrolled input — CodeQL js/polynomial-redos):
  // lowercase, strip combining diacritics, collapse runs of non-alphanumerics
  // to a single "_", trim leading/trailing "_".
  let result = "";
  for (const ch of raw.trim().toLowerCase()) {
    for (const part of ch.normalize("NFD")) {
      const cp = part.codePointAt(0) ?? 0;
      if (cp >= 0x300 && cp <= 0x36f) continue; // combining diacritical mark
      const isAlnum = (cp >= 97 && cp <= 122) || (cp >= 48 && cp <= 57);
      if (isAlnum) result += part;
      else if (result !== "" && !result.endsWith("_")) result += "_";
    }
  }
  while (result.endsWith("_")) result = result.slice(0, -1);
  return result;
}
