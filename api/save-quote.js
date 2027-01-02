import { createClient } from "@supabase/supabase-js";
import { buildRequest, id as offerId } from "../lib/offer14.js";
import crypto from "node:crypto";
import { cleanCampaignLabels } from "../lib/internalAttribution.js";
import { buildSurMesureOrder } from "../lib/surMesure.js";
import {queueCrmPush} from "../lib/crmPush.js";
import {verifyTurnstileRequest} from "../lib/turnstileVerification.js";
import {sendQuoteConfirmation} from "../lib/whatsappConfirmation.js";

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

const clean = (value, max = 500) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

const hash = (value) =>
  crypto.createHash("sha256").update(String(value).trim().toLowerCase()).digest("hex");

const normalizePhone = (phone) => {
  let digits = String(phone || "").replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("0")) digits = "212" + digits.slice(1);
  if (!digits.startsWith("212") && digits.length === 9) digits = "212" + digits;
  return digits;
};

const getCustomerIp = (req) => {
  const forwarded = req.headers["x-forwarded-for"];
  const first = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  const ip = (first || req.headers["x-real-ip"] || "").split(",")[0].trim();
  return ip || null;
};

const buildFbc = ({ fbc, fbclid }) => {
  if (typeof fbc === "string" && /^fb\.1\.\d{13}\..+/.test(fbc)) return fbc;
  if (!fbclid) return null;
  return `fb.1.${Date.now()}.${fbclid}`;
};

async function sendMetaLead({ quote, eventId, consent }) {
  if (!consent) return { skipped: true, reason: "No marketing consent" };
  const pixelId = process.env.META_PIXEL_ID;
  const accessToken = process.env.META_ACCESS_TOKEN;
  if (!pixelId || !accessToken) return { skipped: true, reason: "Meta not configured" };

  const phone = normalizePhone(quote.phone);
  const person = String(quote.client_name || "").trim().split(/\s+/).filter(Boolean);
  const normalizeMatch = value => String(value || "").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
  const user_data = {
    external_id: hash(`quote-${quote.id}`),
    ...(phone ? { ph: [hash(phone)] } : {}),
    ...(person[0] && normalizeMatch(person[0]) ? { fn:[hash(normalizeMatch(person[0]))] } : {}),
    ...(person.length>1 && normalizeMatch(person.slice(1).join(" ")) ? { ln:[hash(normalizeMatch(person.slice(1).join(" ")))] } : {}),
    ...(normalizeMatch(quote.city) ? { ct:[hash(normalizeMatch(quote.city))] } : {}),
    country:[hash("ma")],
    ...(quote.fbp ? { fbp: quote.fbp } : {}),
    ...(quote.fbc ? { fbc: quote.fbc } : {}),
    ...(quote.client_ip ? { client_ip_address: quote.client_ip } : {}),
    ...(quote.client_user_agent ? { client_user_agent: quote.client_user_agent } : {}),
  };

  const payload = {
    data: [{
      event_name: "Lead",
      event_time: Math.floor(Date.now() / 1000),
      event_id: eventId,
      action_source: "website",
      event_source_url: quote.landing_page || "https://www.marbredeclasse.com/devis",
      user_data,
      custom_data: {
        currency: "MAD",
        value: Number(quote.total_price || 0),
        content_name: quote.product_name || "Demande de devis",
        content_category: quote.product_category || "quote",
      },
    }],
  };

  if (process.env.META_TEST_EVENT_CODE) {
    payload.test_event_code = process.env.META_TEST_EVENT_CODE;
  }

  const response = await fetch(
    `https://graph.facebook.com/v23.0/${encodeURIComponent(pixelId)}/events`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(6000),
    }
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error || Number(data.events_received || 0) < 1) {
    throw new Error(`Meta CAPI returned HTTP ${response.status}: ${JSON.stringify(data).slice(0, 1000)}`);
  }

  return { sent: true };
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }

  try {
    const input = req.body || {};
    const isOffer = input.offer === "14" || input.product_id === offerId;
    if (isOffer && process.env.VERCEL_ENV === "preview") {
      return res.status(403).json({success:false,error:"Aperçu uniquement."});
    }
    const body = isOffer ? buildRequest(input) : input;
    if (!body) return res.status(400).json({success:false,error:"Offre invalide."});
    const clientName = clean(body.client_name, 180);
    const phone = clean(body.phone, 40);
    const city = clean(body.city, 160);
    const totalPrice = Number(body.total_price);
    const productName = clean(body.product_name, 250);
    const productId = clean(body.product_id, 200);
    const productCategory = clean(body.product_category, 160);
    let order = body.order_data;

    if (!clientName || !city || !/^\+?[0-9\s().-]{9,20}$/.test(phone) ||
        !productName || !order || typeof order !== "object" || Array.isArray(order) ||
        !Number.isFinite(totalPrice) || totalPrice < 0 || totalPrice > 100000000) {
      return res.status(400).json({ success: false, error: "Données du devis invalides." });
    }

    // Independently price configurable stone orders using the same fixed tariff as the UI.
    // Old drafts must be reconfigured when the catalogue/prices change.
    if (order.mode === "sur_mesure" || order.orderType === "sur_mesure") {
      if (body.contact_consent !== true) {
        return res.status(400).json({success:false,error:"Votre accord pour être contacté est requis."});
      }
      const canonical = (order.pricingVersion === 3 || (order.pricingVersion === 2 && !order.cutoutCount))
        ? buildSurMesureOrder(productId, order.pieces, order.installation)
        : null;
      if (!canonical || canonical.productName !== productName ||
          canonical.category !== productCategory || Math.abs(canonical.total - totalPrice) > 0.009) {
        return res.status(400).json({success:false,error:"Devis sur mesure à recalculer. Veuillez reconfigurer vos pièces."});
      }
      order = canonical;
    }

    // The chosen product and amount must agree with the order payload.
    const expected = Number(
      order.total ?? order.totalPrice ?? order.total_price ?? order.totals?.finalTotal
    );
    if (!Number.isFinite(expected) || Math.abs(expected - totalPrice) > 0.02 ||
        (order.productName && order.productName !== productName)) {
      return res.status(400).json({ success: false, error: "Incohérence du produit ou du prix." });
    }

    // Contact permission is independent; never derive marketing consent from it.
    if (!isOffer && typeof body.contact_consent === "boolean") {
      order = {...order, contactConsent: body.contact_consent};
    }
    const consent = body.marketing_consent === true;
    const internalCampaign = cleanCampaignLabels(body.internal_campaign);
    // Only server-sanitized metadata may be kept. Do not accept a client-supplied copy inside order_data.
    const {internalCampaign:ignored, ...orderFields}=order;
    order={...orderFields,...(internalCampaign.utm_source?{internalCampaign}: {})};
    const eventId = clean(body.meta_lead_event_id, 150) || crypto.randomUUID();
    let landingPage = clean(body.landing_page, 1500);
    if (!consent) {
      try {
        const url = new URL(landingPage, "https://www.marbredeclasse.com");
        landingPage = url.origin === "https://www.marbredeclasse.com" || url.origin === "https://marbredeclasse.com"
          ? url.origin + url.pathname : "";
      } catch { landingPage = ""; }
    }
    const metaData = {
      fbp: consent ? clean(body.fbp, 250) || null : null,
      fbc: consent ? buildFbc({ fbc: clean(body.fbc, 350), fbclid: clean(body.fbclid, 350) }) : null,
      client_ip: consent ? getCustomerIp(req) : null,
      client_user_agent: consent ? clean(req.headers["user-agent"], 1200) : null,
      meta_lead_event_id: consent ? eventId : null,
      marketing_consent: consent,
    };

    // A retry after a lost response must reuse the original CRM reference.
    if (isOffer) {
      const {data: previous,error: lookupError} = await supabase.from("quote_requests")
        .select("id,product_name,product_category,total_price,status")
        .eq("product_id",offerId).eq("phone",phone)
        .eq("order_data->>requestId",order.requestId).limit(1).maybeSingle();
      if (lookupError) throw lookupError;
      if (previous) return res.status(200).json({success:true,quote:previous,replayed:true});
    }

    // Never create a quote or emit marketing events before checking the challenge.
    // Observation mode is non-blocking until TURNSTILE_REQUIRED=true is enabled
    // after testing. In required mode invalid/expired/missing tokens are rejected.
    const security=await verifyTurnstileRequest({
      token:input.turnstileToken,
      requestId:isOffer?input.requestId:undefined
    });
    if(!security.ok){
      return res.status(security.status||403).json({
        success:false,
        code:"turnstile_verification_failed",
        error:"Vérification de sécurité non validée. Veuillez réessayer."
      });
    }
    if(security.reason==="verification-failed"||security.reason==="verification-unavailable"){
      console.warn("TURNSTILE_OBSERVATION",security.reason);
    }

    const { data: quote, error } = await supabase
      .from("quote_requests")
      .insert({
        ...(isOffer ? body.crm : {}),
        name: clientName,
        area: city,
        client_name: clientName,
        phone,
        city,
        address: clean(body.address, 500),
        note: clean(body.note, 2000),
        product_id: productId,
        product_name: productName,
        product_category: productCategory,
        order_data: order,
        total_price: totalPrice,
        gclid: consent ? clean(body.gclid, 300) : null,
        gbraid: consent ? clean(body.gbraid, 300) : null,
        wbraid: consent ? clean(body.wbraid, 300) : null,
        fbclid: consent ? clean(body.fbclid, 350) : null,
        utm_source: consent ? clean(body.utm_source, 150) : null,
        utm_medium: consent ? clean(body.utm_medium, 150) : null,
        utm_campaign: consent ? clean(body.utm_campaign, 250) : null,
        utm_term: consent ? clean(body.utm_term, 250) : null,
        utm_content: consent ? clean(body.utm_content, 250) : null,
        landing_page: landingPage,
        referrer: consent ? clean(body.referrer, 1500) : null,
        device_type: consent ? clean(body.device_type, 40) : null,
        browser: consent ? clean(body.browser, 1200) : null,
        ...metaData,
        status: "new",
      })
      .select("id,product_name,product_category,total_price,status")
      .single();

    if (error) {
      console.error("SUPABASE SAVE QUOTE ERROR:", error.code, error.message);
      return res.status(500).json({ success: false, error: "Erreur lors de l'enregistrement du devis." });
    }

    // WhatsApp transactional confirmation is deliberately disabled until Meta
    // approves the template and a test-only verification succeeds.
    // Registration in CRM must remain functional if WhatsApp is unavailable.
    try{
      const notification=await sendQuoteConfirmation({
        quote,phone,clientName,productName
      });
      if(notification.sent){
        const {error:logError}=await supabase.from("quote_requests").update({
          whatsapp_confirmation_sent_at:new Date().toISOString(),
          whatsapp_confirmation_message_id:notification.messageId,
          whatsapp_confirmation_error:null
        }).eq("id",quote.id);
        if(logError)console.error("WHATSAPP_CONFIRMATION_AUDIT_FAILED",logError.code);
      }
    }catch(error){
      console.error("WHATSAPP_CONFIRMATION_SEND_FAILED",error.code||"unknown");
      await supabase.from("quote_requests").update({
        whatsapp_confirmation_error:"WhatsApp template failed: "+String(error.code||"unknown").slice(0,40)
      }).eq("id",quote.id);
    }

    // Notify only the director; new website requests stay invisible to unassigned salespeople.
    try {
      await queueCrmPush("manager",`new:quote:${quote.id}:manager`,"📥 Nouvelle commande du site",`Commande N°${quote.id} · ${clientName} · ${productName}`,"/admin/sales");
    } catch (pushError) {console.error("CRM NEW ORDER PUSH",pushError);}

    if (consent) {
      try {
        const trackingQuote = { ...quote, ...metaData, phone, client_name:clientName, city, landing_page: clean(body.landing_page, 1500) };
        const result = await sendMetaLead({ quote: trackingQuote, eventId, consent });
        if (result.sent) {
          await supabase.from("quote_requests")
            .update({ meta_lead_sent_at: new Date().toISOString(), meta_lead_error: null })
            .eq("id", quote.id);
        } else if (result.reason) {
          await supabase.from("quote_requests")
            .update({ meta_lead_error: result.reason })
            .eq("id", quote.id);
        }
      } catch (trackingError) {
        console.error("META LEAD CAPI ERROR:", trackingError.message);
        await supabase.from("quote_requests")
          .update({ meta_lead_error: String(trackingError.message).slice(0, 600) })
          .eq("id", quote.id);
      }
    }

    return res.status(200).json({ success: true, quote });
  } catch (err) {
    console.error("SAVE QUOTE API ERROR:", err);
    return res.status(500).json({ success: false, error: "Erreur serveur." });
  }
}

