import test from "node:test";
import assert from "node:assert/strict";
import { normalizeWhatsAppPhone, submissionIsTooFast } from "../lib/antiAbuse.js";
import { createConfirmationToken, hashConfirmationToken, buildConfirmationSummary, sendWhatsAppConfirmation } from "../lib/whatsappConfirmation.js";

test("normalizes Moroccan WhatsApp phone numbers", () => {
  assert.equal(normalizeWhatsAppPhone("06 60 24 45 23"), "212660244523");
  assert.equal(normalizeWhatsAppPhone("+212 660 244 523"), "212660244523");
  assert.equal(normalizeWhatsAppPhone("212660244523"), "212660244523");
  assert.equal(normalizeWhatsAppPhone("12345"), "");
});

test("confirmation tokens are random and hashed", () => {
  const first = createConfirmationToken();
  const second = createConfirmationToken();
  assert.notEqual(first, second);
  assert.equal(hashConfirmationToken(first).length, 64);
  assert.notEqual(hashConfirmationToken(first), hashConfirmationToken(second));
});

test("shipping summary uses the saved offer delivery fee", () => {
  const summary = buildConfirmationSummary({
    clientName: "Test",
    productName: "Table en marbre",
    totalPrice: 6999,
    city: "Région de Casablanca",
    order: { orderType: "fabricated-table" },
    crm: { crm_shipping_fee: 490 },
  });
  assert.equal(summary.shippingFee, "490 DH");
  assert.equal(summary.grandTotal, "7 489 DH");
});

test("unknown shipping is stated as requiring confirmation", () => {
  const summary = buildConfirmationSummary({
    clientName: "Test",
    productName: "Plan de travail sur mesure",
    totalPrice: 3200,
    city: "Rabat",
    order: { orderType: "sur_mesure" },
    crm: {},
  });
  assert.equal(summary.shippingFee, "À confirmer par notre équipe");
  assert.equal(summary.grandTotal, "À confirmer par notre équipe");
});

test("very fast submissions are flagged but old open forms are not", () => {
  assert.equal(submissionIsTooFast(Date.now() - 300), true);
  assert.equal(submissionIsTooFast(Date.now() - 5000), false);
  assert.equal(submissionIsTooFast(undefined), false);
});


test("preview deployments never send real WhatsApp messages by default", async () => {
  const previousVercelEnv = process.env.VERCEL_ENV;
  const previousAllow = process.env.WHATSAPP_CONFIRMATION_ALLOW_PREVIEW;
  process.env.VERCEL_ENV = "preview";
  delete process.env.WHATSAPP_CONFIRMATION_ALLOW_PREVIEW;
  try {
    const result = await sendWhatsAppConfirmation({
      to: "212600000000",
      quoteId: 5000,
      token: createConfirmationToken(),
      summary: {},
    });
    assert.equal(result.sent, false);
    assert.match(result.error, /aperçu/);
  } finally {
    if (previousVercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = previousVercelEnv;
    if (previousAllow === undefined) delete process.env.WHATSAPP_CONFIRMATION_ALLOW_PREVIEW;
    else process.env.WHATSAPP_CONFIRMATION_ALLOW_PREVIEW = previousAllow;
  }
});
