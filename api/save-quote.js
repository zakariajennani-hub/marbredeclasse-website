import { createClient } from "@supabase/supabase-js";
import { buildRequest, id as offerId } from "../lib/offer14.js";
import crypto from "node:crypto";
import { cleanCampaignLabels } from "../lib/internalAttribution.js";
import { buildSurMesureOrder } from "../lib/surMesure.js";
import { queueCrmPush } from "../lib/crmPush.js";
import { getClientIp, hashIdentifier, normalizeWhatsAppPhone, submissionIsTooFast, verifyTurnstile } from "../lib/antiAbuse.js";
import { buildConfirmationSummary, createConfirmationToken, hashConfirmationToken, sendWhatsAppConfirmation } from "../lib/whatsappConfirmation.js";

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

const clean = (value, max = 500) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

const normalizePhone = normalizeWhatsAppPhone;

const hash = (value) =>
  crypto.createHash("sha256").update(String(value).trim().toLowerCase()).digest("hex");

const buildFbc = ({ fbc, fbclid }) => {
  if (typeof fbc === "string" && /^fb\.1\.\d{13}\..+/.test(fbc)) return fbc;
  if (!fbclid) return null;
  return `fb.1.${Date.now()}.${fbclid}`;
};

export async function sendMetaLead({ quote, eventId, consent }) {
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


function isExplicitComRequest(req) {
  // A missing Origin/Referer is NOT evidence that the request came from .com.
  // Preserve the old shared Offer 14 endpoint for unspecified or .shop origins.
  const origin = req.headers?.origin || req.headers?.referer;
  if (!origin) return false;
  try {
    const hostname = new URL(origin).hostname.toLowerCase();
    return hostname === "marbredeclasse.com" || hostname === "www.marbredeclasse.com";
  } catch {
    return false;
  }
}

async function saveLegacyOffer14(req, res, body) {
  // Preserve the existing Offer 14 API contract for the separately managed shop site.
  // This branch intentionally bypasses the new .com-only WhatsApp/Turnstile workflow.
  const clientName = clean(body.client_name, 180);
  const phone = clean(body.phone, 40);
  const city = clean(body.city, 160);
  const totalPrice = Number(body.total_price);
  const productName = clean(body.product_name, 250);
  const productId = clean(body.product_id, 200);
  const productCategory = clean(body.product_category, 160);
  const order = body.order_data;

  if (!clientName || !city || !/^\+?[0-9\s().-]{9,20}$/.test(phone) ||
      !productName || !order || typeof order !== "object" || Array.isArray(order) ||
      !Number.isFinite(totalPrice) || totalPrice < 0 || totalPrice > 100000000) {
    return res.status(400).json({ success: false, error: "Données du devis invalides." });
  }

  const expected = Number(order.total ?? order.totalPrice ?? order.total_price ?? order.totals?.finalTotal);
  if (!Number.isFinite(expected) || Math.abs(expected - totalPrice) > 0.02 ||
      (order.productName && order.productName !== productName)) {
    return res.status(400).json({ success: false, error: "Incohérence du produit ou du prix." });
  }

  const consent = body.marketing_consent === true;
  const internalCampaign = cleanCampaignLabels(body.internal_campaign);
  const { internalCampaign: ignored, ...orderFields } = order;
  const safeOrder = { ...orderFields, ...(internalCampaign.utm_source ? { internalCampaign } : {}) };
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

  const { data: previous, error: lookupError } = await supabase.from("quote_requests")
    .select("id,product_name,product_category,total_price,status")
    .eq("product_id", offerId).eq("phone", phone)
    .eq("order_data->>requestId", safeOrder.requestId).limit(1).maybeSingle();
  if (lookupError) throw lookupError;
  if (previous) return res.status(200).json({ success: true, quote: previous, replayed: true });

  const { data: quote, error } = await supabase.from("quote_requests").insert({
    ...(body.crm || {}),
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
    order_data: safeOrder,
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
  }).select("id,product_name,product_category,total_price,status").single();

  if (error) {
    console.error("SUPABASE SAVE OFFER 14 ERROR:", error.code, error.message);
    return res.status(500).json({ success: false, error: "Erreur lors de l'enregistrement du devis." });
  }

  try {
    await queueCrmPush("manager", `new:quote:${quote.id}:manager`, "📥 Nouvelle commande du site",
      `Commande N°${quote.id} · ${clientName} · ${productName}`, "/admin/sales");
  } catch (pushError) {
    console.error("CRM OFFER 14 PUSH", pushError);
  }

  if (consent) {
    try {
      const trackingQuote = { ...quote, ...metaData, phone, client_name: clientName, city, landing_page: clean(body.landing_page, 1500) };
      const result = await sendMetaLead({ quote: trackingQuote, eventId, consent });
      if (result.sent) {
        await supabase.from("quote_requests")
          .update({ meta_lead_sent_at: new Date().toISOString(), meta_lead_error: null }).eq("id", quote.id);
      }
    } catch (trackingError) {
      console.error("META LEAD CAPI ERROR:", trackingError.message);
      await supabase.from("quote_requests")
        .update({ meta_lead_error: String(trackingError.message).slice(0, 600) }).eq("id", quote.id);
    }
  }
  return res.status(200).json({ success: true, quote });
}

async function countRecent(field, value, since) {
  if (!value) return 0;
  const { count, error } = await supabase.from("quote_requests")
    .select("id", { count: "exact", head: true })
    .eq(field, value)
    .gte("created_at", since);
  if (error) throw error;
  return Number(count || 0);
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }

  try {
    // This preview currently shares the production Supabase project.
    // Never allow public preview submissions to create real CRM rows without an explicit controlled-test override.
    if (process.env.VERCEL_ENV !== "production" &&
        process.env.VERIFICATION_PREVIEW_ALLOW_DB_WRITES !== "true") {
      return res.status(403).json({
        success: false,
        error: "Aperçu de sécurité : enregistrement des demandes désactivé. Aucun client ne sera contacté.",
      });
    }
    const input = req.body || {};
    // Honeypot: silently accept obvious automated submissions without creating a CRM record.
    if (clean(input.website, 120)) {
      return res.status(200).json({ success: true, blocked: true });
    }

    const isOffer = input.offer === "14" || input.product_id === offerId;
    if (isOffer && process.env.VERCEL_ENV === "preview") {
      return res.status(403).json({ success: false, error: "Aperçu uniquement." });
    }

    const body = isOffer ? buildRequest(input) : input;
    if (!body) return res.status(400).json({ success: false, error: "Offre invalide." });
    if (isOffer && !isExplicitComRequest(req)) return await saveLegacyOffer14(req, res, body);

    const clientName = clean(body.client_name, 180);
    const phone = clean(body.phone, 40);
    const normalizedPhone = normalizeWhatsAppPhone(phone);
    const city = clean(body.city, 160);
    const totalPrice = Number(body.total_price);
    const productName = clean(body.product_name, 250);
    const productId = clean(body.product_id, 200);
    const productCategory = clean(body.product_category, 160);
    let order = body.order_data;

    if (!clientName || !city || !normalizedPhone || !productName || !order ||
        typeof order !== "object" || Array.isArray(order) ||
        !Number.isFinite(totalPrice) || totalPrice < 0 || totalPrice > 100000000) {
      return res.status(400).json({ success: false, error: "Données du devis invalides. Vérifiez notamment votre numéro WhatsApp marocain." });
    }

    // Contact consent is independent from marketing/cookie consent and is never preselected.
    if (body.contact_consent !== true) {
      return res.status(400).json({ success: false, error: "Veuillez accepter d'être contacté sur WhatsApp au sujet de cette demande." });
    }

    const ip = getClientIp(req);
    if (submissionIsTooFast(body.form_started_at)) {
      return res.status(429).json({ success: false, error: "Veuillez vérifier les informations avant de renvoyer votre demande." });
    }

    const turnstile = await verifyTurnstile(body.turnstile_token, ip);
    if (turnstile.required && !turnstile.enabled) {
      return res.status(503).json({ success: false, error: "La vérification anti-robot n'est pas encore configurée. Réessayez ultérieurement." });
    }
    if (turnstile.required && !turnstile.verified) {
      return res.status(403).json({ success: false, error: "La vérification de sécurité a expiré ou échoué. Veuillez réessayer." });
    }
    if (turnstile.enabled && body.turnstile_token && !turnstile.verified) {
      return res.status(403).json({ success: false, error: "La vérification de sécurité a expiré ou échoué. Veuillez réessayer." });
    }

    // Independently price configurable stone orders using the same fixed tariff as the UI.
    if (order.mode === "sur_mesure" || order.orderType === "sur_mesure") {
      const canonical = (order.pricingVersion === 3 || (order.pricingVersion === 2 && !order.cutoutCount))
        ? buildSurMesureOrder(productId, order.pieces, order.installation)
        : null;
      if (!canonical || canonical.productName !== productName ||
          canonical.category !== productCategory || Math.abs(canonical.total - totalPrice) > 0.009) {
        return res.status(400).json({ success: false, error: "Devis sur mesure à recalculer. Veuillez reconfigurer vos pièces." });
      }
      order = canonical;
    }

    const expected = Number(
      order.total ?? order.totalPrice ?? order.total_price ?? order.totals?.finalTotal
    );
    if (!Number.isFinite(expected) || Math.abs(expected - totalPrice) > 0.02 ||
        (order.productName && order.productName !== productName)) {
      return res.status(400).json({ success: false, error: "Incohérence du produit ou du prix." });
    }

    order = { ...order, contactConsent: true };
    const consent = body.marketing_consent === true;
    const internalCampaign = cleanCampaignLabels(body.internal_campaign);
    const { internalCampaign: ignored, ...orderFields } = order;
    order = { ...orderFields, ...(internalCampaign.utm_source ? { internalCampaign } : {}) };

    const eventId = clean(body.meta_lead_event_id, 150) || crypto.randomUUID();
    let landingPage = clean(body.landing_page, 1500);
    if (!consent) {
      try {
        const url = new URL(landingPage, "https://www.marbredeclasse.com");
        landingPage = url.origin === "https://www.marbredeclasse.com" || url.origin === "https://marbredeclasse.com"
          ? url.origin + url.pathname : "";
      } catch { landingPage = ""; }
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const requestIdCandidate = clean(body.submission_request_id || order.requestId || input.requestId, 100);
    const requestId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestIdCandidate)
      ? requestIdCandidate : crypto.randomUUID();
    const phoneHash = hashIdentifier(normalizedPhone, "phone");
    const ipHash = ip ? hashIdentifier(ip, "ip") : null;
    const deviceId = clean(body.submission_device_id, 100);
    const deviceHash = deviceId ? hashIdentifier(deviceId, "device") : null;

    // Respect permanent no-contact requests before creating another lead or sending WhatsApp.
    const { data: suppressed, error: suppressionError } = await supabase.from("crm_contact_suppressions")
      .select("phone_hash").eq("phone_hash", phoneHash).eq("active", true).maybeSingle();
    if (suppressionError) throw suppressionError;
    if (suppressed) {
      return res.status(409).json({
        success: false,
        error: "Ce numéro a demandé à ne plus être contacté. Si vous êtes bien à l'origine d'une nouvelle demande, veuillez utiliser un numéro que vous contrôlez.",
      });
    }

    // Idempotency: a retry after a lost browser response reuses the original request.
    const { data: existingRequest, error: existingError } = await supabase.from("quote_requests")
      .select("id,product_name,product_category,total_price,status,crm_status,submission_phone_hash,whatsapp_confirmation_sent_at")
      .eq("submission_request_id", requestId).maybeSingle();
    if (existingError) throw existingError;
    if (existingRequest) {
      if (existingRequest.submission_phone_hash !== phoneHash) {
        return res.status(409).json({ success: false, error: "Référence de demande déjà utilisée." });
      }
      return res.status(200).json({
        success: true,
        quote: { id: existingRequest.id, product_name: existingRequest.product_name, product_category: existingRequest.product_category, total_price: existingRequest.total_price, status: existingRequest.status },
        whatsapp_sent: Boolean(existingRequest.whatsapp_confirmation_sent_at),
        replayed: true,
      });
    }

    const duplicateSince = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const { data: duplicate, error: duplicateError } = await supabase.from("quote_requests")
      .select("id,product_name,product_category,total_price,status,crm_status,whatsapp_confirmation_sent_at")
      .eq("submission_phone_hash", phoneHash).eq("product_id", productId)
      .gte("created_at", duplicateSince).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (duplicateError) throw duplicateError;
    if (duplicate) {
      return res.status(200).json({
        success: true,
        quote: { id: duplicate.id, product_name: duplicate.product_name, product_category: duplicate.product_category, total_price: duplicate.total_price, status: duplicate.status },
        whatsapp_sent: Boolean(duplicate.whatsapp_confirmation_sent_at),
        replayed: true,
      });
    }

    const phoneCount = await countRecent("submission_phone_hash", phoneHash, new Date(Date.now() - 60 * 60 * 1000).toISOString());
    const deviceCount = await countRecent("submission_device_hash", deviceHash, new Date(Date.now() - 15 * 60 * 1000).toISOString());
    const ipCount = await countRecent("submission_ip_hash", ipHash, new Date(Date.now() - 15 * 60 * 1000).toISOString());
    if (phoneCount >= 3 || deviceCount >= 5 || ipCount >= 12) {
      return res.status(429).json({
        success: false,
        error: "Plusieurs demandes ont été envoyées récemment. Veuillez patienter avant de réessayer.",
      });
    }

    const metaData = {
      fbp: consent ? clean(body.fbp, 250) || null : null,
      fbc: consent ? buildFbc({ fbc: clean(body.fbc, 350), fbclid: clean(body.fbclid, 350) }) : null,
      client_ip: consent ? ip : null,
      client_user_agent: consent ? clean(req.headers["user-agent"], 1200) : null,
      meta_lead_event_id: consent ? eventId : null,
      marketing_consent: consent,
    };

    const confirmationToken = createConfirmationToken();
    const tokenHash = hashConfirmationToken(confirmationToken);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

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
        contact_consent: true,
        submission_request_id: requestId,
        submission_phone_hash: phoneHash,
        submission_ip_hash: ipHash,
        submission_device_hash: deviceHash,
        turnstile_verified_at: turnstile.verified ? nowIso : null,
        whatsapp_confirmation_token_hash: tokenHash,
        whatsapp_confirmation_expires_at: expiresAt,
        whatsapp_confirmation_error: null,
        crm_do_not_contact: false,
        crm_status: "demande_non_verifiee",
        crm_status_updated_at: nowIso,
        assigned_to: null,
        crm_assigned_at: null,
        crm_assigned_by: null,
        status: "new",
      })
      .select("id,client_name,phone,city,product_name,product_category,total_price,order_data,crm_shipping_fee,marketing_consent,meta_lead_event_id,fbp,fbc,client_ip,client_user_agent,landing_page,crm_status,status")
      .single();

    if (error) {
      console.error("SUPABASE SAVE QUOTE ERROR:", error.code, error.message);
      return res.status(500).json({ success: false, error: "Erreur lors de l'enregistrement du devis." });
    }

    const summary = buildConfirmationSummary({
      clientName,
      productName,
      totalPrice,
      city,
      order,
      crm: body.crm || {},
    });
    const whatsapp = await sendWhatsAppConfirmation({
      to: normalizedPhone,
      quoteId: quote.id,
      token: confirmationToken,
      summary,
    });

    const whatsappPatch = whatsapp.sent
      ? { whatsapp_confirmation_sent_at: new Date().toISOString(), whatsapp_confirmation_message_id: whatsapp.messageId, whatsapp_confirmation_error: null }
      : { whatsapp_confirmation_error: clean(whatsapp.error, 500) || "WhatsApp confirmation not sent" };
    const { error: whatsappUpdateError } = await supabase.from("quote_requests")
      .update(whatsappPatch).eq("id", quote.id);
    if (whatsappUpdateError) console.error("WHATSAPP CONFIRMATION STATE UPDATE", whatsappUpdateError.message);

    // The director can monitor pending requests; sales staff are not assigned until the customer confirms.
    try {
      await queueCrmPush(
        "manager",
        `new:quote:${quote.id}:manager`,
        whatsapp.sent ? "⏳ Demande en attente de confirmation WhatsApp" : "⚠️ Demande enregistrée — WhatsApp non envoyé",
        `Commande N°${quote.id} · ${clientName} · ${productName}`,
        "/admin/sales"
      );
    } catch (pushError) {
      console.error("CRM NEW ORDER PUSH", pushError);
    }

    return res.status(200).json({
      success: true,
      quote: { id: quote.id, product_name: quote.product_name, product_category: quote.product_category, total_price: quote.total_price, status: quote.status },
      whatsapp_sent: whatsapp.sent,
      whatsapp_error: whatsapp.sent ? null : whatsapp.error,
      crm_status: "demande_non_verifiee",
    });
  } catch (err) {
    console.error("SAVE QUOTE API ERROR:", err);
    return res.status(500).json({ success: false, error: "Erreur serveur." });
  }
}
