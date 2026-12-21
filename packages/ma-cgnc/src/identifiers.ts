/**
 * Moroccan identifiers.
 * ICE (Identifiant Commun de l'Entreprise): 15 digits.
 * IF (Identifiant Fiscal): 7 to 8 digits (some sectors 8).
 * RC (Registre de Commerce): digits, optionally suffixed by city in UI.
 */

export function normalizeDigits(raw: string): string {
  return raw.replace(/[^\d]/g, "");
}

export function isValidIce(raw: string | null | undefined): boolean {
  if (!raw) return false;
  return /^\d{15}$/.test(normalizeDigits(raw));
}

export function isValidIf(raw: string | null | undefined): boolean {
  if (!raw) return false;
  return /^\d{7,8}$/.test(normalizeDigits(raw));
}

export function isValidRc(raw: string | null | undefined): boolean {
  if (!raw) return false;
  return /^\d{1,10}([-\s ][A-Za-zÀ-ÿ]+)?$/.test(raw.trim());
}

export function assertIce(raw: string): string {
  const ice = normalizeDigits(raw);
  if (!/^\d{15}$/.test(ice)) throw new TypeError(`Invalid ICE "${raw}": expected exactly 15 digits.`);
  return ice;
}

export function assertIf(raw: string): string {
  const value = normalizeDigits(raw);
  if (!/^\d{7,8}$/.test(value)) throw new TypeError(`Invalid Identifiant Fiscal "${raw}": expected 7 or 8 digits.`);
  return value;
}

export type LegalForm = "SARL" | "SARL_AU" | "SA" | "SNC" | "AUTO_ENTREPRENEUR" | "OTHER";

export const LEGAL_FORMS: readonly LegalForm[] = ["SARL", "SARL_AU", "SA", "SNC", "AUTO_ENTREPRENEUR", "OTHER"];
