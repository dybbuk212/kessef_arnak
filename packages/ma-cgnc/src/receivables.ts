// Balance âgée clients (aging report) — restes à recouvrer par tranche
// d'ancienneté. Montants en centimes entiers ; dates ISO (YYYY-MM-DD).
// Source SQL : invoices + payment_allocations (sql/console/08-09).

export interface ReceivableInvoice {
  invoiceNumber: string;
  customerName?: string;
  /** Date d'échéance ISO (YYYY-MM-DD). */
  dueDate: string;
  /** Total général TTC + timbre éventuel, en centimes. */
  grandTotalCentimes: number;
  /** Total déjà payé/alloué, en centimes. */
  paidCentimes: number;
}

export interface AgingBuckets {
  /** Non échues (échéance >= aujourd'hui). */
  currentCentimes: number;
  /** 1 à 30 jours de retard. */
  days1to30Centimes: number;
  /** 31 à 60 jours. */
  days31to60Centimes: number;
  /** 61 à 90 jours. */
  days61to90Centimes: number;
  /** Plus de 90 jours. */
  over90Centimes: number;
  totalOutstandingCentimes: number;
  openInvoiceCount: number;
}

export function remainingCentimes(inv: ReceivableInvoice): number {
  return Math.max(0, inv.grandTotalCentimes - inv.paidCentimes);
}

const DAY_MS = 86_400_000;

function daysOverdue(dueDate: string, today: string): number {
  const due = new Date(`${dueDate}T00:00:00Z`).getTime();
  const now = new Date(`${today}T00:00:00Z`).getTime();
  return Math.floor((now - due) / DAY_MS);
}

/**
 * Répartit les restes à recouvrer des factures ouvertes (reste > 0) dans
 * les tranches d'ancienneté par rapport à `today` (ISO). Les factures
 * soldées ou trop-payées sont ignorées.
 */
export function agingReport(invoices: readonly ReceivableInvoice[], today: string): AgingBuckets {
  const out: AgingBuckets = {
    currentCentimes: 0,
    days1to30Centimes: 0,
    days31to60Centimes: 0,
    days61to90Centimes: 0,
    over90Centimes: 0,
    totalOutstandingCentimes: 0,
    openInvoiceCount: 0,
  };
  for (const inv of invoices) {
    const remaining = remainingCentimes(inv);
    if (remaining <= 0) continue;
    out.openInvoiceCount += 1;
    out.totalOutstandingCentimes += remaining;
    const d = daysOverdue(inv.dueDate, today);
    if (d <= 0) out.currentCentimes += remaining;
    else if (d <= 30) out.days1to30Centimes += remaining;
    else if (d <= 60) out.days31to60Centimes += remaining;
    else if (d <= 90) out.days61to90Centimes += remaining;
    else out.over90Centimes += remaining;
  }
  return out;
}
