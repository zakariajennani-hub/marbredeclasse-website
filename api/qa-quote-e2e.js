// Temporary preview-only end-to-end harness. Delete immediately after testing.
import { createClient } from "@supabase/supabase-js";
import saveQuote from "./save-quote.js";
import getQuotes from "./get-quotes.js";
import buildWhatsAppMessage from "../src/utils/buildWhatsAppMessage.js";

const QA_MARKER = "MDC_QA_E2E_20261214_8C9";
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const definitions = {
  chair: { productId: "andromeda", productName: "[TEST] Chaise Andromeda", category: "Chaise", total: 678,
    orderType: "chair", mode: "chair", quantity: 1, unitPrice: 678, color: "Beige", sourcePage: "/chaises/andromeda" },
  vasque: { productId: "vasque-quartz-blanc", productName: "[TEST] Vasque sur mesure - Quartz blanc", category: "vasques", total: 2400,
    orderType: "vasque", mode: "vasque", length: 60, width: 50, shelf: false, vasquePrice: 2400, shelfPrice: 0, delivery: "showroom", deliveryPrice: 0, sourcePage: "/vasques/configurateur" },
  "fabricated-table": { productId: "table-travertin", productName: "[TEST] Table travertin 160×90", category: "tables", total: 6999,
    orderType: "fabricated-table", mode: "fabricated-table", mesure: "160×90 cm", quantity: 1, chaises: 6, color: "Beige", tissu: "Bouclé", sourcePage: "/produits" },
  sur_mesure: { productId: "travertin", productName: "[TEST] Travertin sur mesure", category: "travertin", total: 1800,
    orderType: "sur_mesure", mode: "sur_mesure", totalPrice: 1800, pricePerM2: 900, totalQuantity: 1, totalSurface: 2,
    pieces: [{ index: 1, length: 200, width: 100, quantity: 1, totalSurface: 2, totalPrice: 1800 }], sourcePage: "/sur-mesure/travertin" },
  "standard-floor": { productId: "travertin-floor", productName: "[TEST] Sol travertin", category: "Sol", total: 2900,
    orderType: "standard-floor", mode: "Sol / formats standards", quantity: 5, totals: { finalTotal: 2900 },
    lines: [{ finish: "Polie", format: "60x60", piecesNeeded: 5, rowPrice: 2900 }], sourcePage: "/products/travertin-floor" },
};
function fakeRes() {
  return {
    code: 200, output: null, status(n) { this.code = n; return this; },
    json(x) { this.output = x; return this; },
    setHeader() {},
  };
}
export default async function handler(req, res) {
  if (process.env.VERCEL_ENV !== "preview" ||
      process.env.VERCEL_GIT_COMMIT_REF !== "fix/quotes-meta-tracking-20261214") {
    return res.status(404).json({ error: "Not found" });
  }
  if (req.method !== "GET") return res.status(405).json({ error: "GET only" });
  const category = String(req.query?.category || "");
  const template = definitions[category];
  if (!template) return res.status(400).json({ error: "Invalid category" });
  const note = `${QA_MARKER}:${category}`;
  try {
    const { data: existing, error: existingError } = await supabase.from("quote_requests")
      .select("id,product_name,product_category,total_price,status,meta_lead_sent_at,meta_lead_error")
      .eq("note", note).limit(1);
    if (existingError) throw existingError;
    let quoteId = existing?.[0]?.id;
    let submitStatus = "already-recorded";
    let submitCode = 200;
    if (!quoteId) {
      const order_data = { ...template, totals: template.totals || { finalTotal: template.total } };
      const request = {
        method: "POST",
        headers: { "user-agent": "MARBRE-E2E-QA/1.0", "x-forwarded-for": "192.0.2.123" },
        body: {
          client_name: "TEST E2E MARBRE",
          phone: "0600000000",
          city: "Rabat",
          address: "TEST - NE PAS LIVRER",
          note,
          order_data,
          product_id: template.productId,
          product_name: template.productName,
          product_category: template.category,
          total_price: template.total,
          landing_page: `https://www.marbredeclasse.com${template.sourcePage}`,
          device_type: "desktop",
          browser: "MARBRE-E2E-QA/1.0",
          marketing_consent: true,
          meta_lead_event_id: `qa-${category}-20261214-8C9`,
          __qa_test: true,
        },
      };
      const saved = fakeRes();
      await saveQuote(request, saved);
      submitCode = saved.code;
      submitStatus = saved.output?.success ? "saved" : (saved.output?.error || "failed");
      quoteId = saved.output?.quote?.id;
      if (!quoteId) return res.status(502).json({ category, submitCode, submitStatus });
      await supabase.from("quote_requests").update({ status: "test" }).eq("id", quoteId).eq("note", note);
    }
    const { data: found, error: foundError } = await supabase.from("quote_requests")
      .select("id,product_name,product_category,total_price,status,meta_lead_sent_at,meta_lead_error")
      .eq("id", quoteId).single();
    if (foundError) throw foundError;
    const crmRes = fakeRes();
    await getQuotes({ method: "GET", headers: { "x-admin-token": process.env.ADMIN_API_TOKEN } }, crmRes);
    const crmPresent = crmRes.code === 200 && Array.isArray(crmRes.output?.quotes) &&
      crmRes.output.quotes.some((row) => row.id === quoteId);
    const message = buildWhatsAppMessage({
      order: { ...template, totals: template.totals || { finalTotal: template.total } },
      client: { fullName: "TEST E2E MARBRE", phone: "0600000000", city: "Rabat", address: "TEST - NE PAS LIVRER", note },
      quoteId,
    });
    return res.status(200).json({
      category, quoteId, submitCode, submitStatus, crmPresent,
      db: found, messageHasCorrectProduct: message.includes(template.productName),
      messageHasCorrectTotal: message.includes(Math.round(template.total).toLocaleString("fr-FR")),
      whatsappLinkCanBeBuilt: Boolean(message && encodeURIComponent(message)),
      whatsappActuallyDelivered: false,
      metaCapiAccepted: Boolean(found.meta_lead_sent_at),
      metaCapiError: found.meta_lead_error || null,
    });
  } catch (error) {
    return res.status(500).json({ category, error: String(error.message || error).slice(0, 200) });
  }
}
