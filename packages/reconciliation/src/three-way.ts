export type PurchaseMatchSide = {
  quantityMilli: number;
  amountHtCentimes: number;
};

export type ThreeWayPurchaseReview = {
  status: "ready_for_review" | "exception";
  orderToReceiptQuantityMilli: number;
  receiptToInvoiceQuantityMilli: number;
  orderToInvoiceAmountCentimes: number;
  withinTolerance: boolean;
  reasons: string[];
};

/** Check PO, receipt and supplier invoice using explicit company tolerances. */
export function reviewThreeWayPurchase(input: {
  order: PurchaseMatchSide;
  receipt: PurchaseMatchSide;
  invoice: PurchaseMatchSide;
  quantityToleranceMilli?: number;
  amountToleranceCentimes?: number;
}): ThreeWayPurchaseReview {
  const all = [input.order, input.receipt, input.invoice];
  if (all.some((x) => !Number.isSafeInteger(x.quantityMilli) || !Number.isSafeInteger(x.amountHtCentimes))) {
    throw new Error("Purchase quantities and amounts must be safe integers.");
  }
  const quantityTolerance = input.quantityToleranceMilli ?? 0;
  const amountTolerance = input.amountToleranceCentimes ?? 0;
  if (!Number.isSafeInteger(quantityTolerance) || !Number.isSafeInteger(amountTolerance) || quantityTolerance < 0 || amountTolerance < 0) {
    throw new Error("Purchase tolerances must be non-negative integers.");
  }
  const orderToReceiptQuantityMilli = input.receipt.quantityMilli - input.order.quantityMilli;
  const receiptToInvoiceQuantityMilli = input.invoice.quantityMilli - input.receipt.quantityMilli;
  const orderToInvoiceAmountCentimes = input.invoice.amountHtCentimes - input.order.amountHtCentimes;
  const withinTolerance = Math.abs(orderToReceiptQuantityMilli) <= quantityTolerance
    && Math.abs(receiptToInvoiceQuantityMilli) <= quantityTolerance
    && Math.abs(orderToInvoiceAmountCentimes) <= amountTolerance;
  return {
    status: withinTolerance ? "ready_for_review" : "exception",
    orderToReceiptQuantityMilli,
    receiptToInvoiceQuantityMilli,
    orderToInvoiceAmountCentimes,
    withinTolerance,
    reasons: withinTolerance ? ["Order, receipt and invoice are within configured tolerance", "Human confirmation required"] : ["Three-way quantity or amount mismatch"],
  };
}
