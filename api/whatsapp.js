import { resolveQuote, formatOrderSummary, approvedProductMedia, requestedMedia, requestedSummary, productPageUrl, buildAiInstructions } from "../lib/whatsappSales.js";
import {queueCrmPush} from "../lib/crmPush.js";
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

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