import crypto from "node:crypto";

const money = value => Number(value).toLocaleString("fr-FR", { maximumFractionDigits: 0 }) + " DH";

export function createConfirmationToken() {
  return crypto.randomBytes(24).toString("base64url");
}

export function hashConfirmationToken(token) {
  return crypto.createHash("sha256").update(String(token || "")).digest("hex");
}

function getShippingFee({ city, order, crm, productName }) {
  const supplied = [crm?.crm_shipping_fee, order?.deliveryPrice, order?.deliveryFee, order?.shippingFee]
    .find(value => value !== null && value !== undefined && value !== "");
  if (supplied !== undefined) {
    const amount = Number(supplied);
    return Number.isFinite(amount) && amount >= 0 ? amount : null;
  }

  const product = String(productName || order?.productName || "").toLowerCase();
  const type = String(order?.orderType || order?.mode || "").toLowerCase();
  const isFurniture = /chair|chaise|table|tableau|fabricated-table/.test(product + " " + type);
  if (!isFurniture) return null;

  const location = String(city || "").toLowerCase();
  if (location.includes("rabat")) return 290;
  if (location.includes("casablanca")) return 490;
  if (/tanger|tangier|tetouan|tétouan|nord/.test(location)) return 790;
  return 950;
}

export function buildConfirmationSummary({ clientName, productName, totalPrice, city, order, crm }) {
  const shippingFee = getShippingFee({ city, order, crm, productName });
  const productPrice = totalPrice === null || totalPrice === undefined || totalPrice === "" ? NaN : Number(totalPrice);
  const total = shippingFee === null || !Number.isFinite(productPrice) ? null : productPrice + shippingFee;
  return {
    clientName: String(clientName || "Client").trim().slice(0, 100),
    productName: String(productName || "Votre produit").trim().slice(0, 180),
    productPrice: Number.isFinite(productPrice) ? money(productPrice) : "À confirmer",
    city: String(city || "À confirmer").trim().slice(0, 100),
    shippingFee: shippingFee === null ? "À confirmer par notre équipe" : money(shippingFee),
    grandTotal: total === null ? "À confirmer par notre équipe" : money(total),
  };
}

export async function sendWhatsAppConfirmation({ to, quoteId, token, summary }) {
  // Never send real WhatsApp messages from Vercel preview builds unless explicitly enabled for a controlled test.
  if (process.env.VERCEL_ENV !== "production" &&
      process.env.WHATSAPP_CONFIRMATION_ALLOW_PREVIEW !== "true") {
    return { sent: false, error: "Mode aperçu : envoi WhatsApp réel désactivé." };
  }
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
  const templateName = process.env.WHATSAPP_CONFIRMATION_TEMPLATE_NAME || "mdc_demande_confirmation_v1";
  const language = process.env.WHATSAPP_CONFIRMATION_TEMPLATE_LANGUAGE || "fr";

  if (!phoneNumberId || !accessToken) {
    return { sent: false, error: "WhatsApp Cloud API is not configured." };
  }
  if (!summary || !token || !quoteId || !to) {
    return { sent: false, error: "WhatsApp confirmation data is incomplete." };
  }

  const components = [
    {
      type: "body",
      parameters: [
        { type: "text", text: summary.clientName },
        { type: "text", text: summary.productName },
        { type: "text", text: summary.productPrice },
        { type: "text", text: summary.city },
        { type: "text", text: summary.shippingFee },
        { type: "text", text: summary.grandTotal },
      ],
    },
    {
      type: "button",
      sub_type: "quick_reply",
      index: "0",
      parameters: [{ type: "payload", payload: "MDC_CONFIRM:" + quoteId + ":" + token }],
    },
    {
      type: "button",
      sub_type: "quick_reply",
      index: "1",
      parameters: [{ type: "payload", payload: "MDC_NOT_REQUESTED:" + quoteId + ":" + token }],
    },
  ];

  try {
    const response = await fetch(
      "https://graph.facebook.com/v23.0/" + encodeURIComponent(phoneNumberId) + "/messages",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + accessToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to,
          type: "template",
          template: { name: templateName, language: { code: language }, components },
        }),
        signal: AbortSignal.timeout(8000),
      }
    );
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.error) {
      const code = data.error?.code || response.status;
      console.error("WHATSAPP CONFIRMATION TEMPLATE ERROR", code);
      return { sent: false, error: "WhatsApp template rejected (code " + code + ")." };
    }
    return { sent: true, messageId: data.messages?.[0]?.id || null };
  } catch (error) {
    console.error("WHATSAPP CONFIRMATION SEND ERROR", String(error?.message || error).slice(0, 180));
    return { sent: false, error: "WhatsApp confirmation could not be sent." };
  }
}
