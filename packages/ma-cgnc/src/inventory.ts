// Valorisation des stocks — méthode CUMP (coût unitaire moyen pondéré).
// Quantités en milli-unités (1000 = 1 unité), montants en centimes entiers.
// Tables SQL : products / stock_movements (sql/console/09). La méthode
// FIFO/LIFO reste un choix d'organisation : seul le CUMP est calculé ici
// (méthode usuelle au Maroc, un seul CUMP par article et par entrepôt).

export interface StockState {
  /** Quantité en stock, en milli-unités. */
  stockMilli: number;
  /** Coût unitaire moyen pondéré, en centimes par unité. */
  cumpCentimesPerUnit: number;
}

export interface StockMovementResult {
  /** Nouvel état après le mouvement. */
  state: StockState;
  /** Valeur du mouvement en centimes (positive en entrée, négative en sortie). */
  valueCentimes: number;
}

const roundHalfUpDiv = (numerator: number, denom: number): number =>
  numerator >= 0
    ? Math.floor((numerator + denom / 2) / denom)
    : -Math.floor((-numerator + denom / 2) / denom);

/** CUMP après une entrée : (stock×CUMP + entrée×coût) / (stock + entrée), arrondi au centime. */
export function cumpAfterEntry(
  state: StockState,
  entryMilli: number,
  entryUnitCostCentimes: number,
): number {
  const totalMilli = state.stockMilli + entryMilli;
  if (totalMilli <= 0) return entryUnitCostCentimes;
  if (entryMilli <= 0) return state.cumpCentimesPerUnit;
  const weighted =
    state.stockMilli * state.cumpCentimesPerUnit + entryMilli * entryUnitCostCentimes;
  return roundHalfUpDiv(weighted, totalMilli);
}

/**
 * Applique un mouvement signé : entrée si `quantityMilli > 0` (recalcule le
 * CUMP), sortie si `< 0` (CUMP inchangé, valorisation au CUMP courant).
 * Lève une erreur si la sortie dépasse le stock disponible.
 */
export function applyStockMovement(
  state: StockState,
  quantityMilli: number,
  unitCostCentimes?: number,
): StockMovementResult {
  if (quantityMilli > 0) {
    if (unitCostCentimes == null) {
      throw new Error("applyStockMovement: unitCostCentimes requis pour une entrée en stock.");
    }
    const cump = cumpAfterEntry(state, quantityMilli, unitCostCentimes);
    return {
      state: { stockMilli: state.stockMilli + quantityMilli, cumpCentimesPerUnit: cump },
      valueCentimes: roundHalfUpDiv(quantityMilli * unitCostCentimes, 1000),
    };
  }
  if (quantityMilli < 0) {
    const outMilli = -quantityMilli;
    if (outMilli > state.stockMilli) {
      throw new Error(
        `Stock insuffisant : sortie de ${outMilli} milli-unités pour un stock de ${state.stockMilli}.`,
      );
    }
    return {
      state: { stockMilli: state.stockMilli - outMilli, cumpCentimesPerUnit: state.cumpCentimesPerUnit },
      valueCentimes: -roundHalfUpDiv(outMilli * state.cumpCentimesPerUnit, 1000),
    };
  }
  return { state: { ...state }, valueCentimes: 0 };
}

/** Valeur totale du stock en centimes (arrondie). */
export function stockValueCentimes(state: StockState): number {
  return roundHalfUpDiv(state.stockMilli * state.cumpCentimesPerUnit, 1000);
}
