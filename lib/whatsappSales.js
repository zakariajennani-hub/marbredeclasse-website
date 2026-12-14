import { createClient } from "@supabase/supabase-js";
import deliveryZones from "../src/modules/floor/deliveryZones.js";
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const cleanPhone = (value) => {
  let n = String(value || "").replace(/\D/g, "");
  if (n.startsWith("00")) n = n.slice(2);
  if (n.startsWith("0")) n = "212" + n.slice(1);
  if (!n.startsWith("212") && n.length === 9) n = "212" + n;
  return n;
};
const money = (value) => `${Math.round(Number(value || 0)).toLocaleString("fr-FR")} DH`;
const cityKey = (name) => String(name || "").toLowerCase().normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").trim();
const aliases = {
  "الرباط":"rabat", "سلا":"sale", "تمارة":"temara", "تمارا":"temara",
  "بوقنادل":"bouknadel", "القنيطرة":"kenitra", "الصخيرات":"skhirat",
  "بوزنيقة":"bouznika", "المحمدية":"mohammedia", "الدار البيضاء":"casablanca",
  "كازا":"casablanca", "طنجة":"tanger", "تطوان":"tetouan"
};
function getDetails(order) {
  const type = order?.orderType || order?.mode || "";
  const parts = [];
  if (type === "chair") {
    parts.push(`اللون: ${order.color || "غادي يتأكد معاك"}`);
    parts.push(`العدد: ${order.quantity || 1}`);
    if (Number(order.unitPrice)) parts.push(`ثمن الوحدة: ${money(order.unitPrice)}`);
  } else if (type === "fabricated-table") {
    if (order.mesure) parts.push(`القياس: ${order.mesure}`);
    if (order.quantity) parts.push(`العدد: ${order.quantity}`);
    if (order.chaises != null) parts.push(`عدد الكراسي: ${order.chaises}`);
    if (order.color) parts.push(`لون الكراسي: ${order.color}`);
    if (order.tissu) parts.push(`القماش: ${order.tissu}`);
  } else if (type === "vasque") {
    if (order.length && order.width) parts.push(`القياس: ${order.length} × ${order.width} سم`);
    parts.push(`الرف: ${order.shelf ? "نعم" : "لا"}`);
    if (order.delivery === "showroom") parts.push("طريقة الاستلام المختارة: من المعرض");
  } else if (type === "sur_mesure") {
    if (order.totalSurface) parts.push(`المساحة الإجمالية: ${order.totalSurface} م²`);
    if (order.totalQuantity) parts.push(`العدد: ${order.totalQuantity}`);
    for (const piece of (order.pieces || []).slice(0,5)) {
      parts.push(`قطعة ${piece.index || "-"}: ${piece.length || "-"} × ${piece.width || "-"} سم × ${piece.quantity || 1}`);
    }
  } else if (type === "standard-floor" || order.mode === "Sol / formats standards") {
    if (order.totals?.totalRecommendedSurface) parts.push(`المساحة: ${Number(order.totals.totalRecommendedSurface).toFixed(2)} م²`);
    if (order.totals?.totalPieces) parts.push(`عدد القطع: ${order.totals.totalPieces}`);
    for (const line of (order.lines || []).slice(0, 4)) if (line.format) parts.push(`قياس: ${line.format}، تشطيب: ${line.finish || "-"}`);
  }
  return parts;
}
function deliveryDescription(quote) {
  const order = quote.order_data || {};
  const city = quote.city || quote.area || "";
  const type = order.orderType || order.mode || "";
  const base = `نوصلو الطلبات لجميع أنحاء المغرب، ومن بينها ${city || "المدينة ديالك"}.`;
  const zoneId = aliases[cityKey(city)] || cityKey(city);
  const zone = deliveryZones.find(x => x.id === zoneId && !x.custom);
  // Prices confirmed by MARBRE DE CLASSE on 2026-12-14.
  // They apply only to chairs and manufactured tables, not flooring or custom basins.
  if (type === "chair" || type === "fabricated-table") {
    const cityName = cityKey(city);
    const northCities = new Set([
      "tanger", "طنجه", "طنجة", "tetouan", "تطوان",
      "larache", "العرائش", "asilah", "اصيلة", "أصيلة",
      "chefchaouen", "شفشاون", "alhoceima", "al hoceima", "الحسيمة",
      "nador", "الناظور", "martil", "مرتيل", "fnideq", "الفنيدق",
      "mdiq", "المضيق", "القصر الكبير", "ksar el kebir"
    ]);
    const fee = zoneId === "rabat" ? 290 :
      zoneId === "casablanca" ? 490 :
      (zoneId === "tanger" || zoneId === "tetouan" || northCities.has(cityName)) ? 790 : 950;
    const baseAmount = Number(quote.total_price || 0);
    // Product prices do not include delivery for the chair/table configurators.
    return `${base}\nثمن توصيل هاد المنتوج: *${money(fee)}*.\nالثمن ديال المنتوج: ${money(baseAmount)}.\n*المجموع شامل التوصيل: ${money(baseAmount + fee)}*.`;
  }
  // Do NOT apply the flooring fee table to chairs or dining tables.
  if (type === "standard-floor" || order.mode === "Sol / formats standards") {
    if (order.services?.delivery && Number.isFinite(Number(order.services.deliveryPrice))) {
      return `${base}\nمصاريف التوصيل المحسوبة فطلبك: ${money(order.services.deliveryPrice)} (ما نزيدوهاش مرة ثانية إلا كانت داخلة فالمجموع).`;
    }
    if (zone) return `${base}\nالثمن المرجعي لتوصيل الأرضيات: ${money(zone.price)}، والتأكيد النهائي حسب العنوان.`;
  }
  if (type === "vasque" && order.delivery === "delivery" && order.deliveryPrice != null && Number.isFinite(Number(order.deliveryPrice))) {
    return `${base}\nمصاريف توصيل المغسلة المسجلة فالطلب: ${money(order.deliveryPrice)}.`;
  }
  if (type === "vasque" && order.delivery === "showroom") {
    return `${base}\nطلبك مختار فيه الاستلام من المعرض، إلا بغيتي التوصيل نعطيك الثمن بعد تأكيد العنوان.`;
  }
  return `${base}\nمصاريف توصيل هاد المنتج خاص الفريق يأكدها حسب المدينة والعنوان، باش ما نعطيكش ثمن غير صحيح.`;
}
function paymentDescription() {
  return [
    "الأداء كيكون *غير من بعد ما توصلك السلعة من شركة التوصيل وتعاينها وتتأكد من الطلب*.",
    "من بعد كتدير *تحويل بنكي فوري (Virement instantané)* لحساب الشركة الرسمي:",
    "*المستفيد: MARBRE DE CLASSE*",
    "*RIB: 050810025010753788200158*",
    "ما تحول حتى مبلغ قبل الاستلام والمعاينة."
  ].join("\n");
}
export function formatOrderSummary(quote) {
  const order = quote.order_data || {};
  return [
    "مرحبا بك في MARBRE DE CLASSE 👋",
    `توصلنا بطلبك رقم *#${quote.id}* وها التفاصيل:`,
    `• المنتوج: *${quote.product_name || order.productName || "طلبك"}*`,
    ...getDetails(order).map(x => `• ${x}`),
    `• الثمن ديال الطلب المسجل: *${money(quote.total_price)}*`,
    `• المدينة: ${quote.city || quote.area || "خاصها تأكيد"}`,
    quote.address ? `• العنوان: ${quote.address}` : "• العنوان التفصيلي: باقِي خاصنا نأكدوه معاك",
    "", deliveryDescription(quote), "", paymentDescription(), "",
    "واش العنوان والتوصيل اللي بغيتي صحيحين؟"
  ].join("\n");
}
export async function resolveQuote(from, text) {
  const phone = cleanPhone(from);
  if (!phone || phone.length < 11) return null;
  const match = String(text || "").match(/(?:#\s*|رقم\s*(?:الطلب|devis)\s*[:#]?\s*|référence\s*(?:demande|devis)\s*[:#]?\s*)(\d{1,9})/i);
  let candidates = [];
  if (match) {
    const { data,error } = await db.from("quote_requests").select("*").eq("id", Number(match[1])).limit(1);
    if (error) throw error;
    candidates = data || [];
  } else {
    const { data,error } = await db.from("quote_requests").select("*")
      .ilike("phone", `%${phone.slice(-9)}`).order("created_at", { ascending:false }).limit(15);
    if (error) throw error;
    candidates = data || [];
  }
  // An order reference alone is never authorization to reveal personal information.
  return candidates.find(x => x.status !== "test" && cleanPhone(x.phone) === phone) || null;
}
export function requestedMedia(text) {
  return /(?:صور|صورة|تصاور|photo|image|video|فيديو|ڤيديو|فديو)/i.test(String(text || ""));
}
export function requestedSummary(text) {
  return /(?:#\s*\d+|DEMANDE DE DEVIS|Référence demande|تأكيد الطلب)/i.test(String(text || ""));
}
// Original photos and six-second product video supplied and approved by the merchant.
// Cloudinary hosts the original uploaded files. Images are delivered as JPEG
// because WhatsApp Cloud API image attachments require JPEG/PNG, not WebP.
const approvedOriginalMedia = {
  andromeda: [
    { type: "image", approved: true, url: "https://res.cloudinary.com/djzmyprsx/image/upload/f_jpg,q_auto/v1797268442/marbredeclasse/real-photos/andromeda-chair-20261214.jpg" },
    { type: "image", approved: true, url: "https://res.cloudinary.com/djzmyprsx/image/upload/f_jpg,q_auto/v1797268474/marbredeclasse/real-photos/table-6chairs-set-20261214.jpg" },
    { type: "video", approved: true, url: "https://res.cloudinary.com/djzmyprsx/video/upload/v1797268502/marbredeclasse/real-videos/table-6chairs-20261214.mp4" },
  ],
  "table-salle-a-manger-sur-mesure": [
    { type: "image", approved: true, url: "https://res.cloudinary.com/djzmyprsx/image/upload/f_jpg,q_auto/v1797268474/marbredeclasse/real-photos/table-6chairs-set-20261214.jpg" },
    { type: "image", approved: true, url: "https://res.cloudinary.com/djzmyprsx/image/upload/f_jpg,q_auto/v1797268466/marbredeclasse/real-photos/table-6chairs-detail-20261214.jpg" },
    { type: "video", approved: true, url: "https://res.cloudinary.com/djzmyprsx/video/upload/v1797268502/marbredeclasse/real-videos/table-6chairs-20261214.mp4" },
  ],
};

// Media is sent only if someone has approved the *actual* product photos/videos.
// Vercel env JSON example: {"andromeda":[{"type":"image","url":"https://www.marbredeclasse.com/images/chairs/andromeda/gallery/1.jpeg","approved":true}]}
export function approvedProductMedia(order) {
  let catalog = {};
  try { catalog = JSON.parse(process.env.WHATSAPP_PRODUCT_MEDIA_JSON || "{}"); } catch { return []; }
  const id = String(order?.productId || order?.product_id || "");
  const approvedByMerchant = approvedOriginalMedia[id] || [];
  const configured = Array.isArray(catalog[id]) ? catalog[id] : [];
  const entries = [...approvedByMerchant, ...configured];
  return entries.filter(item => {
    if (!item || item.approved !== true || !["image","video"].includes(item.type)) return false;
    try {
      const url = new URL(item.url);
      const merchantSite = url.hostname === "marbredeclasse.com" ||
        url.hostname === "www.marbredeclasse.com";
      const merchantCloudinary = url.hostname === "res.cloudinary.com" &&
        url.pathname.startsWith("/djzmyprsx/") &&
        url.pathname.includes("/marbredeclasse/") &&
        (url.pathname.includes("/image/upload/") || url.pathname.includes("/video/upload/"));
      return url.protocol === "https:" && !url.username && !url.password && !url.port &&
        (merchantSite || merchantCloudinary);
    } catch { return false; }
  }).slice(0, 3);
}
export function productPageUrl(order) {
  const page = order?.sourcePage;
  if (typeof page !== "string" || !/^\/(?:chaises|produits|products|sur-mesure|vasques)(?:\/[a-zA-Z0-9_-]+)*$/.test(page)) return null;
  return `https://www.marbredeclasse.com${page}`;
}
export function buildAiInstructions(quote) {
  if (!quote) return "ما تقولش أنك عرفتي طلب غير متحقق منه. ما تفبرك لا ثمن توصيل ولا صور ولا فيديو ولا معلومات الحساب البنكي.";
  return `بيانات مؤكدة من قاعدة بيانات الطلبات:
رقم الطلب: ${quote.id}
المنتج: ${quote.product_name}
الفئة: ${quote.product_category}
الثمن المسجل: ${money(quote.total_price)}
المدينة: ${quote.city}
التفاصيل: ${getDetails(quote.order_data || {}).join("؛ ")}
سياسة التوصيل: ${deliveryDescription(quote)}
سياسة الأداء: ${paymentDescription()}
قواعد ملزمة: لا تطلب معلومات قالها العميل من قبل. لا تغير السعر ولا توعد بصور أو فيديو غير موجودين في مكتبة الشركة. لا تخترع RIB أو IBAN أو ثمن التوصيل. إذا سأل عن الصور أو الفيديو، قل ستبعث المواد المتوفرة فعلاً إذا كانت معتمدة، وإلا أحله للفريق. لا تعد بتركيب أو ضمان أو وقت تسليم غير مؤكد.`;
}
