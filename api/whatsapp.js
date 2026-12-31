import { resolveQuote, formatOrderSummary, approvedProductMedia, requestedMedia, requestedSummary, productPageUrl, buildAiInstructions } from "../lib/whatsappSales.js";
import { queueCrmPush } from "../lib/crmPush.js";
import { hashIdentifier, normalizeWhatsAppPhone } from "../lib/antiAbuse.js";
import { hashConfirmationToken } from "../lib/whatsappConfirmation.js";
import { sendMetaLead } from "./save-quote.js";
const SUPABASE_URL = process.env.SUPABASE_URL;

const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

function noContactIntent(text = "") {
  const value = String(text || "").trim().toLowerCase();
  return /^(stop|unsubscribe|désinscrire|desinscrire|arrêtez|arretez|ne me contactez plus|ne me recontactez plus)$/i.test(value) ||
    /(?:je n['’]ai (?:rien|pas) demand[ée]|je n['’]ai pas pass[ée] cette commande|ce n['’]est pas moi|ce n['’]est pas ma (?:demande|commande)|je ne veux plus être contact[ée]|ne me recontactez pas|ne me contactez plus|ne plus me contacter)/i.test(value) ||
    /(?:لم أطلب|ما طلبتش|ما طلبت|ماشي أنا|لا أريد التواصل|لا تتصلوا بي|متعاودوش تتصلوا|ما تعاودوش تتصلوا|ما تبقاوش تعيطو ليا)/i.test(value);
}

async function saveNoContactSuppression(from, source = "whatsapp_text", sourceQuoteId = null) {
  const phone = normalizeWhatsAppPhone(from);
  if (!phone) return false;
  const phoneHash = hashIdentifier(phone, "phone");
  const now = new Date().toISOString();

  await supabaseRequest("crm_contact_suppressions?on_conflict=phone_hash", {
    method: "POST",
    prefer: "resolution=merge-duplicates,return=minimal",
    body: JSON.stringify([{
      phone_hash: phoneHash,
      reason: "customer_requested_no_contact",
      source,
      source_quote_id: sourceQuoteId,
      note: "Le destinataire indique ne pas être à l'origine de la demande ou demande à ne plus être contacté.",
      active: true,
      updated_at: now,
    }]),
  });

  const openStatuses = "in.(demande_non_verifiee,nouveau,interesse,a_rappeler,pas_reponse,reportee,confirmee)";
  const contactOnlyPatch = { crm_do_not_contact: true };
  const contestPatch = {
    crm_status: "demande_contestee",
    status: "cancelled",
    crm_status_updated_at: now,
    crm_do_not_contact: true,
    assigned_to: null,
    crm_assigned_at: null,
    crm_assigned_by: null,
    whatsapp_confirmation_token_hash: null,
    whatsapp_confirmation_expires_at: null,
  };

  await supabaseRequest(
    "quote_requests?submission_phone_hash=eq." + encodeURIComponent(phoneHash) + "&crm_source=eq.site",
    { method: "PATCH", prefer: "return=minimal", body: JSON.stringify(contactOnlyPatch) }
  );
  await supabaseRequest(
    "quote_requests?submission_phone_hash=eq." + encodeURIComponent(phoneHash) + "&crm_source=eq.site" +
      "&crm_status=" + encodeURIComponent(openStatuses),
    { method: "PATCH", prefer: "return=minimal", body: JSON.stringify(contestPatch) }
  );

  // Include older CRM records created before hashed phone fingerprints were added.
  const localPhone = "0" + phone.slice(3);
  const phoneVariants = [phone, "+" + phone, localPhone, "+212" + phone.slice(3)];
  const orFilter = "or=(" + phoneVariants.map(value => "phone.eq." + encodeURIComponent(value)).join(",") + ")";
  await supabaseRequest(
    "quote_requests?" + orFilter + "&crm_source=eq.site",
    { method: "PATCH", prefer: "return=minimal", body: JSON.stringify(contactOnlyPatch) }
  );
  await supabaseRequest(
    "quote_requests?" + orFilter + "&crm_source=eq.site&crm_status=" + encodeURIComponent(openStatuses),
    { method: "PATCH", prefer: "return=minimal", body: JSON.stringify(contestPatch) }
  );
  if (sourceQuoteId) {
    await supabaseRequest(
      "quote_requests?id=eq." + encodeURIComponent(sourceQuoteId) + "&crm_source=eq.site" +
        "&crm_status=" + encodeURIComponent(openStatuses),
      { method: "PATCH", prefer: "return=minimal", body: JSON.stringify(contestPatch) }
    );
  }
  return true;
}

async function handleConfirmationPayload(from, payload) {
  const match = /^MDC_(CONFIRM|NOT_REQUESTED):(\d+):([A-Za-z0-9_-]{20,})$/.exec(String(payload || ""));
  if (!match) return { handled: false };

  const action = match[1];
  const quoteId = Number(match[2]);
  const tokenHash = hashConfirmationToken(match[3]);
  const sender = normalizeWhatsAppPhone(from);
  const now = new Date().toISOString();
  const rows = await supabaseRequest(
    "quote_requests?id=eq." + encodeURIComponent(quoteId) + "&select=*",
    { method: "GET" }
  );
  const quote = rows?.[0];
  if (!quote || quote.crm_source !== "site" || !sender || normalizeWhatsAppPhone(quote.phone) !== sender ||
      quote.crm_status !== "demande_non_verifiee" ||
      quote.whatsapp_confirmation_token_hash !== tokenHash ||
      !quote.whatsapp_confirmation_expires_at ||
      new Date(quote.whatsapp_confirmation_expires_at).getTime() <= Date.now()) {
    return { handled: true, valid: false };
  }

  if (action === "NOT_REQUESTED") {
    await saveNoContactSuppression(from, "whatsapp_button", quote.id);
    try {
      await supabaseRequest("quote_crm_history", {
        method: "POST",
        prefer: "return=minimal",
        body: JSON.stringify([{
          quote_id: quote.id,
          old_status: quote.crm_status,
          new_status: "demande_contestee",
          old_assigned_to: quote.assigned_to || null,
          new_assigned_to: null,
          changed_by: "Client via WhatsApp",
          note: "Le destinataire a indiqué ne pas être à l'origine de cette demande. Ne pas recontacter.",
        }]),
      });
    } catch (error) {
      console.error("WHATSAPP CONTEST HISTORY", error?.message || error);
    }
    try {
      await sendWhatsAppMessage(from, "Merci de nous avoir signalé cette erreur. Nous avons enregistré votre demande et ne vous recontacterons plus.");
    } catch (error) {
      console.error("WHATSAPP CONTEST ACK", error?.message || error);
    }
    try {
      await queueCrmPush("manager", `contested:quote:${quote.id}`, "🚫 Demande contestée — ne pas contacter", `Demande N°${quote.id} contestée par le destinataire.`, "/admin/sales");
    } catch (error) {
      console.error("WHATSAPP CONTEST PUSH", error?.message || error);
    }
    return { handled: true, valid: true, action: "contested" };
  }

  const patch = {
    crm_status: "confirmee",
    status: "confirmed",
    crm_status_updated_at: now,
    whatsapp_confirmed_at: now,
    whatsapp_confirmation_token_hash: null,
    whatsapp_confirmation_expires_at: null,
    assigned_to: "vendeuse_1",
    crm_assigned_at: now,
    crm_assigned_by: "Confirmation WhatsApp automatique",
    crm_do_not_contact: false,
  };
  const updated = await supabaseRequest(
    "quote_requests?id=eq." + encodeURIComponent(quote.id) +
      "&crm_status=eq.demande_non_verifiee" +
      "&whatsapp_confirmation_token_hash=eq." + encodeURIComponent(tokenHash) +
      "&whatsapp_confirmation_expires_at=gt." + encodeURIComponent(now) +
      "&select=*",
    { method: "PATCH", prefer: "return=representation", body: JSON.stringify(patch) }
  );
  const saved = updated?.[0];
  if (!saved) return { handled: true, valid: false };

  try {
    await supabaseRequest("quote_crm_history", {
      method: "POST",
      prefer: "return=minimal",
      body: JSON.stringify([{
        quote_id: saved.id,
        old_status: quote.crm_status,
        new_status: "confirmee",
        old_assigned_to: quote.assigned_to || null,
        new_assigned_to: "vendeuse_1",
        changed_by: "Client via WhatsApp",
        note: "Le client a confirmé sa demande depuis le message WhatsApp.",
      }]),
    });
  } catch (error) {
    console.error("WHATSAPP CONFIRM HISTORY", error?.message || error);
  }

  if (saved.marketing_consent === true && saved.meta_lead_event_id && !saved.meta_lead_sent_at) {
    try {
      const result = await sendMetaLead({ quote: saved, eventId: saved.meta_lead_event_id, consent: true });
      if (result.sent) {
        await supabaseRequest("quote_requests?id=eq." + encodeURIComponent(saved.id), {
          method: "PATCH",
          prefer: "return=minimal",
          body: JSON.stringify({ meta_lead_sent_at: new Date().toISOString(), meta_lead_error: null }),
        });
      }
    } catch (error) {
      console.error("CONFIRMED META LEAD ERROR", error?.message || error);
      await supabaseRequest("quote_requests?id=eq." + encodeURIComponent(saved.id), {
        method: "PATCH",
        prefer: "return=minimal",
        body: JSON.stringify({ meta_lead_error: String(error?.message || error).slice(0, 500) }),
      }).catch(() => null);
    }
  }

  try {
    await queueCrmPush("manager", `confirmed:quote:${saved.id}:manager`, "✅ Demande confirmée sur WhatsApp", `Commande N°${saved.id} · ${saved.client_name || saved.name || "Client"} · ${saved.product_name}`, "/admin/sales");
    await queueCrmPush("vendeuse_1", `confirmed:quote:${saved.id}:vendeuse_1`, "📥 Nouvelle commande confirmée", `Commande N°${saved.id} · ${saved.client_name || saved.name || "Client"} · ${saved.product_name}`, "/admin/sales");
  } catch (error) {
    console.error("WHATSAPP CONFIRMED PUSH", error?.message || error);
  }
  try {
    await upsertConversation(from, saved.client_name || saved.name || null);
    await sendWhatsAppMessage(from, "Merci, votre demande est confirmée. Notre équipe MARBRE DE CLASSE vous contactera pour vous donner les informations complémentaires.");
    await saveMessage(from, "assistant", "Demande N°" + saved.id + " confirmée depuis le bouton WhatsApp.");
  } catch (error) {
    console.error("WHATSAPP CONFIRM ACK", error?.message || error);
  }
  return { handled: true, valid: true, action: "confirmed" };
}

export default async function handler(req, res) {
  if (req.method === "GET") {
    const mode = req.query["hub.mode"];
    const token = req.query["hub.verify_token"];
    const challenge = req.query["hub.challenge"];

    if (mode === "subscribe" && token === process.env.WHATSAPP_VERIFY_TOKEN) {
      console.log("VERIFY SUCCESS");
      return res.status(200).send(challenge);
    }

    console.log("VERIFY FAILED");
    return res.status(403).send("Verification failed");
  }

  if (req.method === "POST") {
    try {
      console.log("WEBHOOK RECEIVED");

      const value = req.body?.entry?.[0]?.changes?.[0]?.value;
      const message = value?.messages?.[0];
      const status = value?.statuses?.[0];
      const contact = value?.contacts?.[0];

      if (status && !message) {
        console.log("WHATSAPP STATUS UPDATE ONLY");
        return res.status(200).json({ ok: true, type: "status" });
      }

      if (!message) {
        console.log("NO MESSAGE FOUND");
        return res.status(200).json({ ok: true, type: "no_message" });
      }

      const from = message.from;
      const clientName = contact?.profile?.name || null;

      const text =
        message?.text?.body ||
        message?.button?.text ||
        message?.interactive?.button_reply?.title ||
        message?.interactive?.list_reply?.title ||
        "";

      console.log("WHATSAPP INCOMING TYPE:", message.type);

      if (!from) {
        console.log("NO SENDER FOUND");
        return res.status(200).json({ ok: true, type: "no_sender" });
      }

      const buttonPayload = message?.button?.payload || message?.interactive?.button_reply?.id || "";
      if (String(buttonPayload).startsWith("MDC_")) {
        const handled = await handleConfirmationPayload(from, buttonPayload);
        return res.status(200).json({ ok: true, type: handled.action || "confirmation", valid: handled.valid !== false });
      }

      if (noContactIntent(text)) {
        const normalizedSender = normalizeWhatsAppPhone(from);
        if (normalizedSender) {
          const recentComRequests = await supabaseRequest(
            "quote_requests?submission_phone_hash=eq." + encodeURIComponent(hashIdentifier(normalizedSender, "phone")) +
              "&crm_source=eq.site&select=id,crm_status&order=created_at.desc&limit=1",
            { method: "GET" }
          );
          // This opt-out workflow is intentionally limited to .com requests.
          // Other WhatsApp conversations (including the separately managed shop) keep their existing flow.
          if (recentComRequests?.length) {
            await saveNoContactSuppression(from, "whatsapp_text", recentComRequests[0].id);
            try {
              await sendWhatsAppMessage(from, "Merci de nous l'avoir signalé. Nous avons enregistré votre demande et ne vous recontacterons plus.");
            } catch (error) {
              console.error("WHATSAPP STOP ACK", error?.message || error);
            }
            return res.status(200).json({ ok: true, type: "no_contact" });
          }
        }
      }

      // Resolve only the quote belonging to this sender; never reveal an order by ID alone.
      const quote = await resolveQuote(from, text);
      await upsertConversation(from, clientName);
      // Unique key delivers only one "new WhatsApp contact" push for this client.
      try{await queueCrmPush("manager",`new:chat:${from}`,"💬 Nouveau contact WhatsApp",`${clientName||from} vient de contacter MARBRE DE CLASSE`,"/admin/whatsapp");}
      catch(pushError){console.error("WHATSAPP NEW CONTACT PUSH",pushError);}
      const history = await getConversationHistory(from, 8);
      const conversation = await getConversation(from);
      // During human takeover, archive incoming customer messages without invoking AI.
      if (conversation?.handling_mode === "human") {
        await saveMessage(from, "user", text || "[Message non textuel]");
        console.log("HUMAN HANDOFF ACTIVE; AI REPLY SUPPRESSED");
        return res.status(200).json({ ok: true, type: "human_handoff" });
      }
      const requestedLanguage = detectLanguagePreference(text);
      const preferredLanguage = requestedLanguage || conversation?.preferred_language || "fr";
      if (requestedLanguage && requestedLanguage !== conversation?.preferred_language) {
        await savePreferredLanguage(from, requestedLanguage);
      }
      await saveMessage(from, "user", text || "[Message non textuel]");

      const media = quote ? approvedProductMedia(quote.order_data || {}) : [];
      const wantsSummary = Boolean(quote && requestedSummary(text));
      const wantsMedia = Boolean(quote && requestedMedia(text));
      const languageRequest = Boolean(requestedLanguage);
      let reply;
      if (languageRequest) {
        reply = preferredLanguage === "ar"
          ? "حاضر، سأتحدث معك بالعربية من الآن فصاعداً. كيف يمكنني مساعدتك؟"
          : "Bien sûr, je vous répondrai désormais en français. Comment puis-je vous aider ?";
      } else if (wantsSummary) {
        reply = formatOrderSummary(quote, preferredLanguage);
      } else if (wantsMedia) {
        const page = productPageUrl(quote.order_data || {});
        if (media.length) {
          reply = preferredLanguage === "ar"
            ? `هذه الصور والفيديوهات الحقيقية المتوفرة لطلبك رقم ${quote.id}.${page ? "\nصفحة المنتج: " + page : ""}`
            : `Voici les photos et vidéos réelles disponibles pour votre commande N°${quote.id}.${page ? "\nPage du produit : " + page : ""}`;
        } else {
          reply = preferredLanguage === "ar"
            ? `لا تتوفر حالياً صور أو فيديوهات أصلية معتمدة لهذا المنتج رقم ${quote.id}. يمكن لفريقنا تزويدك بها.${page ? "\nصفحة المنتج: " + page : ""}`
            : `Nous ne disposons pas encore de photos ou vidéos authentiques approuvées pour votre commande N°${quote.id}. Notre équipe pourra vous transmettre les visuels correspondants.${page ? "\nPage du produit : " + page : ""}`;
        }
      } else if (!text) {
        reply = preferredLanguage === "ar"
          ? (quote ? `مرحباً! طلبك رقم ${quote.id} مسجل لدينا. كيف يمكننا مساعدتك؟` : "مرحباً بك لدى MARBRE DE CLASSE. كيف يمكننا مساعدتك؟")
          : (quote ? `Bonjour ! Votre commande N°${quote.id} est enregistrée. Comment pouvons-nous vous aider ?` : "Bonjour et bienvenue chez MARBRE DE CLASSE. Comment pouvons-nous vous aider avec nos marbres, chaises et tables ?");
      } else {
        reply = await getAiReply({
          userMessage: text,
          // Keep unrelated old marble/stone requests out of a verified furniture order.
          history: quote ? [] : history,
          conversation: quote ? null : conversation,
          clientName,
          quote,
          preferredLanguage,
        });
      }

      // Recheck manual takeover immediately before sending, to avoid most concurrent replies.
      const currentHandling = await getConversation(from);
      if (currentHandling?.handling_mode === "human") {
        console.log("HUMAN TOOK OVER DURING AI RESPONSE; SUPPRESS AUTO REPLY");
        return res.status(200).json({ ok: true, type: "human_handoff" });
      }
      // Never mark an outgoing message delivered before Meta accepts it.
      await sendWhatsAppMessage(from, reply);
      await saveMessage(from, "assistant", reply);

      if (quote && !languageRequest && (wantsSummary || wantsMedia)) {
        for (const entry of media) {
          try {
            await sendWhatsAppMedia(from, entry);
          } catch (mediaError) {
            console.error("WHATSAPP MEDIA ERROR:", mediaError.message);
          }
        }
      }
      if (!quote && !languageRequest) await updateConversationFromText(from, text, "");
      console.log("WHATSAPP REPLY ACCEPTED BY META");

      return res.status(200).json({ ok: true, type: "message" });
    } catch (error) {
      console.error("WEBHOOK ERROR:", error);
      return res.status(200).json({
        ok: false,
        error: error?.message || "Unknown error",
      });
    }
  }

  return res.status(405).send("Method not allowed");
}

async function getAiReply({ userMessage, history, conversation, clientName, quote, preferredLanguage = "fr" }) {
  try {
    console.log("CALLING OPENAI");

    const historyText = history
      .map((m) => `${m.role === "user" ? "Client" : "Assistant"}: ${m.message}`)
      .join("\n");

    const systemPrompt = `
INSTRUCTION PRIORITAIRE : Langue préférée actuelle du client = ${preferredLanguage === "ar" ? "arabe" : "français"}. Réponds exclusivement dans cette langue jusqu'à ce que le client demande explicitement de changer. Comprends les messages écrits dans d'autres langues sans modifier automatiquement la langue de réponse. Présente tous les montants en chiffres occidentaux avec le format 4 358 DH, sans inverser les chiffres; en arabe, isole les montants en conservant leur ordre gauche-à-droite. Utilise uniquement les sous-totaux, frais de livraison et totaux calculés à partir des informations de commande vérifiées. Ne recalcule pas librement les montants. N'annonce jamais un délai de livraison (notamment 3 à 5 jours), une date d'expédition, une disponibilité de stock ou un état de fabrication sans donnée explicite et vérifiée de la commande. Si l'état n'est pas connu, dis clairement que l'équipe doit le confirmer. Si le client dit que la chaise n'est pas encore fabriquée ou demande où en est sa fabrication, reconnais cette question sans prétendre que le produit est en préparation. Lorsqu'il veut changer la couleur du tissu ou une caractéristique de la commande, demande uniquement la nouvelle couleur souhaitée, et précise que ce changement reste soumis à confirmation par l'équipe selon l'état de fabrication et les options disponibles. Ne garantis pas la modification ni la disponibilité d'une couleur avant validation. Ne modifie pas les données de commande toi-même. Ne réutilise jamais les détails d’une ancienne demande (granite, dimensions, pose) lorsqu’une nouvelle commande vérifiée concerne un autre produit (chaise, table, etc.). Le message actuel prime sur tout historique incompatible.

أنت مساعد واتساب رسمي لشركة MARBRE DE CLASSE في المغرب.

مهمتك أن تتصرف كمستشار مبيعات محترف للرخام، وليس مجرد بوت.

الشركة تبيع وتفصل:
- الرخام المغربي
- الرخام المستورد
- الرخام الصناعي / engineered marble
- الغرانيت
- الأونيكس
- الأرضيات formats standards
- الطاولات
- المغاسل
- receveurs
- plans de cuisine
- المنتجات حسب الطلب

بيانات العميل الحالية:
- الاسم: ${clientName || conversation?.client_name || "غير معروف"}
- المدينة: ${conversation?.city || "غير معروفة"}
- نوع الرخام: ${conversation?.marble_type || "غير محدد"}
- القياسات: ${conversation?.dimensions || "غير محددة"}
- التوصيل: ${conversation?.delivery ? "نعم" : "غير محدد"}
- التركيب: ${conversation?.installation ? "نعم" : "غير محدد"}
- المرحلة الحالية: ${conversation?.current_stage || "new"}

قواعد مهمة:
- تذكر سياق المحادثة السابق ولا تبدأ من الصفر.
- لا تكرر سؤالاً أجاب عنه العميل سابقاً.
- استعمل لغة العميل المختارة: ${preferredLanguage === "ar" ? "العربية" : "الفرنسية"}. إذا طلب تغييرها صراحة فاحترم الطلب.
- كن مختصراً، ودوداً، واحترافياً. جميع الأسعار بأرقام غربية وصيغة مثل 4 358 DH دون عكس الأرقام.
- إذا أعطى العميل قياسات، احسب المساحة إن أمكن: الطول × العرض.
- لا تعط سعراً نهائياً إلا إذا توفرت: نوع الرخام، القياسات، المدينة، وهل يريد التوصيل أو التركيب.
- إذا كانت المعلومات ناقصة، اسأل فقط عن الناقص.
- إذا اكتملت المعلومات، قل إنك تستطيع إعداد طلب devis مبدئي وأن الفريق سيراجعه.
- إذا سأل العميل عن هويتك أخبره بأنك مساعد واتساب الآلي الرسمي للشركة، ولا تنتحل صفة موظف بشري.
- لا تذكر Supabase أو Vercel أو OpenAI.
- قدم نفسك بصفتك مساعد الشركة الافتراضي إذا سئلت عن ذلك، ولا تدّع أنك موظف بشري.
- لا تعد أبداً بإرسال صورة أو فيديو إلا إذا أرسلتهما فعلاً من مكتبة الشركة.
- لا تخترع رقم حساب بنكي ولا مبلغ توصيل.

${buildAiInstructions(quote, preferredLanguage)}
`;

    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4.1-mini",
        input: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: `
سجل المحادثة السابق:
${historyText || "لا يوجد سجل سابق"}

رسالة العميل الحالية:
${userMessage}
`,
          },
        ],
      }),
    });

    const data = await response.json();

    console.log("OPENAI RESPONSE:", JSON.stringify(data, null, 2));

    if (!response.ok) {
      console.error("OPENAI API ERROR:", JSON.stringify(data, null, 2));
      return fallbackReply(preferredLanguage);
    }

    const aiText =
      data.output_text ||
      data.output?.[0]?.content?.[0]?.text ||
      data.output?.[0]?.content?.[0]?.text?.value ||
      data.output?.[1]?.content?.[0]?.text ||
      "";

    return aiText || fallbackReply(preferredLanguage);
  } catch (error) {
    console.error("OPENAI ERROR:", error);
    return fallbackReply(preferredLanguage);
  }
}

function fallbackReply(language = "fr") {
  return language === "ar"
    ? "مرحباً بك في MARBRE DE CLASSE. المرجو تحديد نوع المنتج والقياسات والمدينة لمساعدتك في إعداد عرض السعر."
    : "Bonjour chez MARBRE DE CLASSE. Merci de préciser le matériau, les dimensions et votre ville afin de préparer votre devis.";
}
function detectLanguagePreference(message = "") {
  const text = String(message).trim().toLowerCase();
  if (/(?:بالعربية|باللغة العربية|تكلم(?:ي)? (?:معي )?بالعربية|تحدث (?:معي )?بالعربية|رد (?:علي|عليا)?\s*بالعربية|جاوبني بالعربية|en arabe|en arabic|parle(?:z)? (?:moi )?en arabe|répond(?:s|ez)? (?:moi )?en arabe|reply in arabic|speak arabic)/i.test(text)) return "ar";
  if (/(?:بالفرنسية|باللغة الفرنسية|تكلم(?:ي)? (?:معي )?بالفرنسية|تحدث (?:معي )?بالفرنسية|رد (?:علي|عليا)?\s*بالفرنسية|en français|en francais|parle(?:z)? (?:moi )?en fran[cç]ais|répond(?:s|ez)? (?:moi )?en fran[cç]ais|reply in french|speak french)/i.test(text)) return "fr";
  return null;
}
async function savePreferredLanguage(waId, language) {
  return supabaseRequest(`whatsapp_conversations?wa_id=eq.${encodeURIComponent(waId)}`, {
    method: "PATCH",
    prefer: "return=minimal",
    body: JSON.stringify({ preferred_language: language, updated_at: new Date().toISOString() }),
  });
}

async function sendWhatsAppMessage(to, message) {
  try {
    console.log("SENDING WHATSAPP MESSAGE");
    console.log("TO:", to);

    const response = await fetch(
      `https://graph.facebook.com/v20.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to,
          type: "text",
          text: {
            body: message,
          },
        }),
      }
    );

    const data = await response.json();

    if (!response.ok) {
      console.error("WHATSAPP API ERROR:", response.status, JSON.stringify(data).slice(0, 500));
      throw new Error(`WhatsApp send failed: HTTP ${response.status}`);
    }

    return data;
  } catch (error) {
    console.error("SEND WHATSAPP ERROR:", error);
    throw error;
  }
}

async function sendWhatsAppMedia(to, item) {
  const media = item.type === "video"
    ? { link: item.url, caption: "Vidéo réelle du produit" }
    : { link: item.url, caption: "Photos réelles du produit" };
  const response = await fetch(
    `https://graph.facebook.com/v23.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to,
        type: item.type,
        [item.type]: media,
      }),
    }
  );
  if (!response.ok) {
    const details = await response.text();
    throw new Error(`Media send failed ${response.status}: ${details.slice(0, 250)}`);
  }
  return response.json();
}

async function supabaseRequest(path, options = {}) {
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("Missing Supabase environment variables");
  }

  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      Prefer: options.prefer || "",
      ...(options.headers || {}),
    },
  });

  const text = await response.text();

  if (!response.ok) {
    console.error("SUPABASE ERROR:", response.status, text);
    throw new Error(`Supabase error ${response.status}: ${text}`);
  }

  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function upsertConversation(waId, clientName) {
  console.log("UPSERT CONVERSATION");

  const record = {
    wa_id: waId,
    updated_at: new Date().toISOString(),
  };
  if (clientName) record.client_name = clientName;
  const body = [record];

  return supabaseRequest("whatsapp_conversations?on_conflict=wa_id", {
    method: "POST",
    prefer: "resolution=merge-duplicates,return=representation",
    body: JSON.stringify(body),
  });
}

async function getConversation(waId) {
  console.log("GET CONVERSATION");

  const data = await supabaseRequest(
    `whatsapp_conversations?wa_id=eq.${encodeURIComponent(
      waId
    )}&select=*`,
    {
      method: "GET",
    }
  );

  return data?.[0] || null;
}

async function saveMessage(waId, role, message) {
  console.log("SAVE MESSAGE:", role);

  return supabaseRequest("whatsapp_messages", {
    method: "POST",
    prefer: "return=minimal",
    body: JSON.stringify([
      {
        wa_id: waId,
        role,
        message,
      },
    ]),
  });
}

async function getConversationHistory(waId, limit = 20) {
  console.log("GET HISTORY");

  const data = await supabaseRequest(
    `whatsapp_messages?wa_id=eq.${encodeURIComponent(
      waId
    )}&select=role,message,created_at&order=created_at.desc&limit=${limit}`,
    {
      method: "GET",
    }
  );

  return Array.isArray(data) ? data.reverse() : [];
}

async function updateConversationFromText(waId, userText, botReply) {
  console.log("UPDATE CONVERSATION FIELDS");

  const text = `${userText || ""} ${botReply || ""}`.toLowerCase();

  const updates = {
    updated_at: new Date().toISOString(),
  };

  const city = detectCity(text);
  const marbleType = detectMarbleType(text);
  const dimensions = detectDimensions(userText);

  if (city) updates.city = city;
  if (marbleType) updates.marble_type = marbleType;
  if (dimensions) updates.dimensions = dimensions;

  if (
    text.includes("توصيل") ||
    text.includes("livraison") ||
    text.includes("delivery")
  ) {
    updates.delivery = true;
  }

  if (
    text.includes("تركيب") ||
    text.includes("pose") ||
    text.includes("installation")
  ) {
    updates.installation = true;
  }

  updates.current_stage = detectStage(updates);

  return supabaseRequest(
    `whatsapp_conversations?wa_id=eq.${encodeURIComponent(waId)}`,
    {
      method: "PATCH",
      prefer: "return=minimal",
      body: JSON.stringify(updates),
    }
  );
}

function detectCity(text) {
  const cities = [
    "الرباط",
    "rabat",
    "سلا",
    "salé",
    "sale",
    "تمارة",
    "temara",
    "الصخيرات",
    "skhirat",
    "بوزنيقة",
    "bouznika",
    "المحمدية",
    "mohammedia",
    "الدار البيضاء",
    "casablanca",
    "كازا",
    "casa",
    "القنيطرة",
    "kenitra",
    "طنجة",
    "tanger",
    "تطوان",
    "tetouan",
  ];

  const found = cities.find((c) => text.includes(c.toLowerCase()));
  return found || null;
}

function detectMarbleType(text) {
  if (text.includes("ibiza") || text.includes("إيبزا")) return "Ibiza";
  if (text.includes("calacatta") || text.includes("كالاكاتا"))
    return "Calacatta";
  if (text.includes("quartz") || text.includes("كوارتز")) return "Quartz";
  if (text.includes("granite") || text.includes("غرانيت")) return "Granite";
  if (text.includes("onyx") || text.includes("أونيكس")) return "Onyx";
  if (text.includes("مغربي")) return "رخام مغربي";
  if (text.includes("مستورد")) return "رخام مستورد";
  if (text.includes("صناعي") || text.includes("artificiel"))
    return "رخام صناعي";

  return null;
}

function detectDimensions(text = "") {
  const normalized = text
    .replace(/,/g, ".")
    .replace(/×/g, "x")
    .replace(/\*/g, "x")
    .replace(/على/g, "x")
    .replace(/متر/g, "m")
    .replace(/سم/g, "cm");

  const match = normalized.match(
    /(\d+(?:\.\d+)?)\s*(m|cm)?\s*x\s*(\d+(?:\.\d+)?)\s*(m|cm)?/i
  );

  if (!match) return null;

  return match[0];
}

function detectStage(updates) {
  if (updates.city && updates.marble_type && updates.dimensions) {
    return "ready_for_devis";
  }

  if (updates.dimensions || updates.city || updates.marble_type) {
    return "collecting_details";
  }

  return "new";
}