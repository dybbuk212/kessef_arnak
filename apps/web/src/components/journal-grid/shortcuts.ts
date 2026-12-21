/**
 * Web re-exports of the pure keyboard helpers from @kessef/ledger-engine
 * (JJMM completion, centime parsing, piece preview) so the grid stays thin.
 * The implementations live in packages/ledger-engine/src/date-shortcuts.ts
 * and balance.ts — tested there, reused here and in the API.
 */
export {
  completeJjmmDate,
  parseMadToCentimes,
  formatCentimesToMad,
  repeatedLabel,
  shouldAutoPieceNumber,
} from "@kessef/ledger-engine";

import { formatPieceNumber } from "@kessef/ledger-engine";

export function formatNextPiecePreview(journalCode: string, fiscalYear: number, nextSeq: number): string {
  return formatPieceNumber(journalCode, fiscalYear, nextSeq);
}
