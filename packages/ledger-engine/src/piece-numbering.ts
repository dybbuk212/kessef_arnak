/** Piece numbering: "<JOURNAL>-<YYYY>-<SEQ padded to 5>", e.g. VT-2026-00042. */

export function formatPieceNumber(journalCode: string, yearCode: string | number, seq: number): string {
  if (!Number.isSafeInteger(seq) || seq < 1) throw new TypeError(`Invalid piece sequence ${seq}`);
  return `${journalCode.toUpperCase()}-${yearCode}-${String(seq).padStart(5, "0")}`;
}

export type ParsedPiece = { journalCode: string; yearCode: string; seq: number } | null;

export function parsePieceNumber(piece: string): ParsedPiece {
  const m = piece.trim().match(/^([A-Z]{1,4})-(\d{4})-(\d{1,10})$/i);
  if (!m) return null;
  return { journalCode: m[1]!.toUpperCase(), yearCode: m[2]!, seq: Number(m[3]) };
}

/** Optimistic-concurrency helper: the UPDATE ... WHERE next_piece_seq = $expected
 *  must affect exactly 1 row, otherwise another writer took the number (409). */
export function isSequenceClaimWon(changes: number): boolean {
  return changes === 1;
}
