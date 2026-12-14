// Shared, backward-compatible normalization for all product calculators.
const firstNumber = (...values) => {
  for (const value of values) {
    if (value === null || value === undefined || value === "") continue;
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
};

export function normalizeQuoteOrder(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;

  const orderType =
    raw.orderType ||
    (raw.mode === "sur_mesure" ? "sur_mesure" : null) ||
    (raw.mode === "Sol / formats standards" ? "standard-floor" : null) ||
    (raw.product === "Vasque" ? "vasque" : null) ||
    (raw.mode === "fabricated-table" ? "fabricated-table" : "product");

  const isVasque = orderType === "vasque";
  const isChair = orderType === "chair";
  const isFloor = orderType === "standard-floor";
  const isCustom = orderType === "sur_mesure";
  const isTable = orderType === "fabricated-table";

  const productName = String(
    raw.productName ||
    raw.product_name ||
    (typeof raw.product === "object" ? raw.product?.name : "") ||
    (isVasque ? "Vasque sur mesure - Quartz blanc" :
     isChair ? "Chaise" :
     isFloor ? "Sol / formats standards" :
     isCustom ? "Marbre sur mesure" :
     isTable ? "Table en travertin" : "Demande de devis")
  );

  const productId = String(
    raw.productId ||
    raw.product_id ||
    (typeof raw.product === "object" ? raw.product?.id : "") ||
    (isVasque ? "vasque-quartz-blanc" : "")
  );

  const category = String(
    raw.category ||
    raw.productCategory ||
    raw.product_category ||
    (typeof raw.product === "object" ?
      (raw.product?.categoryLabel || raw.product?.category) : "") ||
    (isVasque ? "vasques" : isChair ? "Chaise" : isTable ? "tables" : "")
  );

  const total = firstNumber(
    raw.total, raw.totalPrice, raw.total_price, raw.totals?.finalTotal
  );

  return {
    ...raw,
    orderType,
    productId,
    productName,
    category,
    total,
    totalPrice: total,
  };
}

export function readQuoteOrder() {
  let raw = null;
  try {
    const current = localStorage.getItem("marbre_devis_order");
    if (current) raw = JSON.parse(current);
  } catch {
    localStorage.removeItem("marbre_devis_order");
  }

  // Legacy orders can still be recovered, but never override a new order.
  if (!raw) {
    try {
      const legacy = localStorage.getItem("vasqueOrder");
      if (legacy) raw = JSON.parse(legacy);
    } catch {
      localStorage.removeItem("vasqueOrder");
    }
  }

  return normalizeQuoteOrder(raw);
}
