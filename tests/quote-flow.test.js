import test from "node:test";
import assert from "node:assert/strict";

import { normalizeQuoteOrder, readQuoteOrder } from "../src/utils/normalizeQuoteOrder.js";
import buildWhatsAppMessage from "../src/utils/buildWhatsAppMessage.js";

const client = { fullName: "TEST E2E", phone: "0600000000", city: "Rabat" };
const cases = [
  ["chair", { orderType: "chair", productId: "andromeda", productName: "Chaise Andromeda", category: "Chaise", quantity: 1, total: 678, unitPrice: 678 }, 678],
  ["vasque", { orderType: "vasque", productName: "Vasque sur mesure - Quartz blanc", category: "vasques", totalPrice: 2400, vasquePrice: 2400, length: 60, width: 50, deliveryPrice: 0 }, 2400],
  ["fabricated-table", { orderType: "fabricated-table", productName: "Table en travertin", category: "tables", total: 6999, quantity: 1, mesure: "160x90 cm", chaises: 6 }, 6999],
  ["sur_mesure", { mode: "sur_mesure", productName: "Travertin", category: "travertin", totalPrice: 1800, pricePerM2: 900, totalQuantity: 1, totalSurface: 2, pieces: [] }, 1800],
  ["standard-floor", { mode: "Sol / formats standards", product: { id: "travertin", name: "Sol travertin", category: "Sol" }, totals: { finalTotal: 2900 } }, 2900],
];

for (const [type, source, expected] of cases) {
  test(`normalize and WhatsApp message: ${type}`, () => {
    const order = normalizeQuoteOrder(source);
    assert.equal(order.orderType, type);
    assert.equal(order.total, expected);
    assert.ok(order.productName);
    const message = buildWhatsAppMessage({ order, client, quoteId: 9999 });
    assert.ok(message.includes(order.productName), "message should name the chosen product");
    assert.ok(message.includes(expected.toLocaleString("fr-FR")), "message should show the correct total");
    assert.ok(message.includes("#9999"), "message should contain the real quote reference");
  });
}

test("a stale vasqueOrder must not override a more recent chair order", () => {
  const values = new Map([
    ["marbre_devis_order", JSON.stringify(cases[0][1])],
    ["vasqueOrder", JSON.stringify(cases[1][1])],
  ]);
  const previous = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  try {
    assert.equal(readQuoteOrder().orderType, "chair");
    assert.equal(readQuoteOrder().total, 678);
  } finally {
    globalThis.localStorage = previous;
  }
});
