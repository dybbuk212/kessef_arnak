import type { BilanLiasse, LiasseSheet } from "@kessef/ma-cgnc";

export type FiscalYearDto = {
  id: string;
  code: string;
  startDate: string;
  endDate: string;
  status: "open" | "closing" | "closed";
  closedAt: number | null;
};

export type BilanApiResponse = {
  exerciceId: string | null;
  exercice: number;
  closingDate: string | null;
  previousClosingDate: string | null;
  bilan: BilanLiasse;
  cpc: {
    produitsCentimes: number;
    chargesCentimes: number;
    resultatNetCentimes: number;
  };
  equilibre: boolean;
  generatedAt: string;
};

export type LiasseTabMeta = {
  tabNumber: number;
  tabName: string;
  sheetNames: readonly string[];
  count: number;
};

export type LiasseTabsResponse = {
  exerciceId: string | null;
  exercice: number;
  closingDate: string;
  resultatNetCentimes: number;
  cafCentimes: number;
  ecartEquilibreCentimes: number;
  tabs: LiasseTabMeta[];
  generatedAt: string;
};

export type LiasseTabResponse = {
  tabNumber: number;
  tabName: string;
  exerciceId: string | null;
  exercice: number;
  closingDate: string;
  title: string;
  headers: string[];
  rows: Array<Array<string | number | null>>;
  sections: LiasseSheet[];
  count: number;
  generatedAt: string;
};

export type RecalculerResponse = {
  ok: boolean;
  message: string;
  exerciceId: string | null;
  exercice: number;
  closingDate: string;
  equilibre: boolean;
  ecartCentimes: number;
  resultatNetCentimes: number;
  cafCentimes: number;
  checksPassed: number;
  checksFailed: number;
  canClose: boolean;
  generatedAt: string;
};

export type ClosingCheckDto = {
  id: string;
  label: string;
  actualCentimes: number;
  expectedCentimes: number;
  ecartCentimes: number;
  ok: boolean;
};

export type ClosingReportDto = {
  exerciceId: string;
  code: string;
  status: string;
  endDate: string;
  checks: ClosingCheckDto[];
  passed: number;
  failed: number;
  total: number;
  readyToClose: boolean;
  blocking: ClosingCheckDto[];
};

export type InvoiceStatus =
  | "DRAFT"
  | "ISSUED"
  | "SENT"
  | "PARTIALLY_PAID"
  | "PAID"
  | "CANCELLED";

export type PaymentMethod =
  | "VIREMENT"
  | "CHEQUE"
  | "LCN"
  | "ESPECES"
  | "CARTE_CMI"
  | "PRELEVEMENT";

export type InvoiceDto = {
  id: number;
  orgId: string;
  invoiceNumber: string;
  invoiceType: string;
  status: InvoiceStatus;
  issueDate: string;
  issueSeq: number | null;
  dueDate: string | null;
  sellerName: string;
  sellerIce: string;
  sellerAddress: string;
  buyerName: string | null;
  buyerIce: string | null;
  currency: string;
  totalHtCentimes: number;
  totalTvaCentimes: number;
  totalTtcCentimes: number;
  stampDutyCentimes: number;
  grandTotalCentimes: number;
  paymentMethod: PaymentMethod | null;
  einvUuid: string | null;
  einvFormat: string;
  einvHashSha256: string | null;
  einvPreviousHash: string | null;
  einvDgiStatus: string;
  notesFr: string | null;
  createdAt: string;
  updatedAt: string;
};

export type InvoiceItemDto = {
  id: number;
  invoiceId: number;
  lineNumber: number;
  itemCode: string | null;
  itemNameFr: string;
  quantityMilli: number;
  unitPriceHtCentimes: number;
  lineTotalHtCentimes: number;
  vatRateId: number;
  vatCode: string;
  vatRateBp: number;
  vatCategoryCode: "S" | "Z" | "E" | "O" | "K" | "G" | "L" | "M";
  vatAmountCentimes: number;
  lineTotalTtcCentimes: number;
  cgncRevenueAccount: string;
  cgncCollectedAccount: string | null;
  taxExemptionReasonFr: string | null;
};

export type InvoiceDetailDto = InvoiceDto & {
  items: InvoiceItemDto[];
  cashWarning: string | null;
};

export type CreateInvoiceLinePayload = {
  itemNameFr: string;
  quantityMilli: number;
  unitPriceHtCentimes: number;
  vatRateId: number;
  vatCode: string;
  vatRateBp: number;
  vatCategoryCode: "S" | "Z" | "E" | "O" | "K" | "G" | "L" | "M";
  cgncRevenueAccount: string;
};

export type CreateInvoicePayload = {
  issueDate: string;
  dueDate?: string;
  customerId?: string;
  buyerName: string;
  buyerIce?: string;
  paymentMethod: PaymentMethod;
  notesFr?: string;
  lines: CreateInvoiceLinePayload[];
};

export type EmitInvoiceResponse = {
  ok: boolean;
  id: number;
  invoiceNumber: string;
  seq: number;
  uuid: string;
  hash: string;
  previousHash: string;
  journalEntryId: string;
  pieceNumber: string;
  cashWarning: string | null;
};

export type VatRateDto = {
  id: number;
  code: string;
  rate_bp: number;
  label_fr: string;
  cgi_article: string;
  category_code?: "S" | "Z" | "E" | "O";
  cgnc_collected_account: string | null;
};

export type CustomerDto = {
  id: string;
  code: string;
  name: string;
  ice: string | null;
  city: string | null;
  email: string | null;
};

export type TreasuryAccountDto = {
  id: string;
  code: string;
  label: string;
  bankName: string | null;
  accountNumberMasked: string | null;
  glAccountCode: string;
  currency: string;
  isActive: boolean;
  currentBalanceCentimes: number;
};

export type BankTransactionDto = {
  id: string;
  bankAccountId: string;
  valueDate: string;
  label: string;
  amountCentimes: number;
  reference: string | null;
  matchedLedgerLineId: string | null;
  lettrageCode: string | null;
};

export type ReconciliationDto = {
  bankAccountId: string | null;
  matchedCount: number;
  unmatchedCount: number;
  matchedPercent: number;
  unmatchedAmountCentimes: number;
  total: number;
};
