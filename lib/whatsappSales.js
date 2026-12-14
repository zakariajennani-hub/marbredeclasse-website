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
const money = (value) => `${Math.round(Number(value || 0)).toLocaleString("fr-FR").replace(/[\u202f\u00a0]/g, " ")} DH`;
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
    parts.push(`Couleur : ${order.color || "à confirmer"}`);
    parts.push(`Quantité : ${order.quantity || 1}`);
    if (Number(order.unitPrice)) parts.push(`Prix unitaire : ${money(order.unitPrice)}`);
  } else if (type === "fabricated-table") {
    if (order.mesure) parts.push(`Dimensions : ${order.mesure}`);
    if (order.quantity) parts.push(`Quantité : ${order.quantity}`);
    if (order.chaises != null) parts.push(`Nombre de chaises : ${order.chaises}`);
    if (order.color) parts.push(`Couleur des chaises : ${order.color}`);
    if (order.tissu) parts.push(`Tissu : ${order.tissu}`);
  } else if (type === "vasque") {
    if (order.length && order.width) parts.push(`Dimensions : ${order.length} × ${order.width} cm`);
    parts.push(`Étagère : ${order.shelf ? "Oui" : "Non"}`);
    if (order.delivery === "showroom") parts.push("Retrait choisi : showroom");
  } else if (type === "sur_mesure") {
    if (order.totalSurface) parts.push(`Surface totale : ${order.totalSurface} m²`);
    if (order.totalQuantity) parts.push(`Quantité : ${order.totalQuantity}`);
    for (const piece of (order.pieces || []).slice(0, 5)) {
      parts.push(`Pièce ${piece.index || "-"} : ${piece.length || "-"} × ${piece.width || "-"} cm × ${piece.quantity || 1}`);
    }
  } else if (type === "standard-floor" || order.mode === "Sol / formats standards") {
    if (order.totals?.totalRecommendedSurface) parts.push(`Surface : ${Number(order.totals.totalRecommendedSurface).toFixed(2)} m²`);
    if (order.totals?.totalPieces) parts.push(`Nombre de pièces : ${order.totals.totalPieces}`);
    for (const line of (order.lines || []).slice(0, 4)) if (line.format) parts.push(`Format : ${line.format}, finition : ${line.finish || "-"}`);
  }
  return parts;
}
function deliveryDescription(quote) {
  const order = quote.order_data || {};
  const city = quote.city || quote.area || "";
  const type = order.orderType || order.mode || "";
  const base = `Nous livrons partout au Maroc, y compris à ${city || "votre ville"}.`;
  const zoneId = aliases[cityKey(city)] || cityKey(city);
  const zone = deliveryZones.find(x => x.id === zoneId && !x.custom);
  // Tarifs confirmés le 14/12/2026, uniquement pour chaises et tables fabriquées.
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
    const productAmount = Number(quote.total_price || 0);
    // Le montant enregistré représente le prix des produits, sans livraison.
    return `${base}\nPrix des produits : *${money(productAmount)}*\nFrais de livraison : *${money(fee)}*\n*Total avec livraison : ${money(productAmount + fee)}*`;
  }
  if (type === "standard-floor" || order.mode === "Sol / formats standards") {
    if (order.services?.delivery && Number.isFinite(Number(order.services.deliveryPrice))) {
      return `${base}\nLivraison indiquée dans votre commande : ${money(order.services.deliveryPrice)} (ne pas ajouter une seconde fois si elle est déjà comprise dans le total).`;
    }
    if (zone) return `${base}\nTarif indicatif pour les sols : ${money(zone.price)}, sous réserve de confirmation de l'adresse.`;
  }
  if (type === "vasque" && order.delivery === "delivery" && order.deliveryPrice != null && Number.isFinite(Number(order.deliveryPrice))) {
    return `${base}\nFrais de livraison enregistrés : ${money(order.deliveryPrice)}.`;
  }
  if (type === "vasque" && order.delivery === "showroom") {
    return `${base}\nVous avez choisi le retrait au showroom. Si vous préférez la livraison, nous confirmerons le tarif selon votre adresse.`;
  }
  return `${base}\nLes frais de livraison seront confirmés par notre équipe selon la ville et l'adresse.`;
}
function paymentDescription() {
  return [
    "Le paiement s'effectue *après réception et vérification de votre commande*, en présence du livreur et avant son départ.",
    "Effectuez ensuite un *virement bancaire instantané* sur le compte officiel de la société :",
    "*Bénéficiaire : MARBRE DE CLASSE*",
    "*RIB : 050810025010753788200158*",
    "Ne versez aucun acompte avant la réception et la vérification."
  ].join("\n");
}
export function formatOrderSummary(quote, language = "fr") {
  const order = quote.order_data || {};
  const type = order.orderType || order.mode || "";
  const city = quote.city || quote.area || "";
  const zoneId = aliases[cityKey(city)] || cityKey(city);
  const cityName = cityKey(city);
  const northernCities = new Set([
    "tanger", "طنجه", "طنجة", "tetouan", "تطوان",
    "larache", "العرائش", "asilah", "اصيلة", "أصيلة",
    "chefchaouen", "شفشاون", "alhoceima", "al hoceima", "الحسيمة",
    "nador", "الناظور", "martil", "مرتيل", "fnideq", "الفنيدق",
    "mdiq", "المضيق", "القصر الكبير", "ksar el kebir"
  ]);
  const isChairOrTable = type === "chair" || type === "fabricated-table";
  const shipping = !city ? null : zoneId === "rabat" ? 290 :
    zoneId === "casablanca" ? 490 :
    (zoneId === "tanger" || zoneId === "tetouan" || northernCities.has(cityName)) ? 790 : 950;
  const subtotal = Number(quote.total_price);
  const lines = [
    "Bonjour 👋 Merci pour votre commande chez *MARBRE DE CLASSE*.",
    `*Commande N°${quote.id}*`,
    `*Produit :* ${quote.product_name || order.productName || "Votre commande"}`,
    ...getDetails(order),
  ];
  if (Number.isFinite(subtotal) && subtotal >= 0) lines.push(`Sous-total : *${money(subtotal)}*`);
  if (isChairOrTable && shipping != null && Number.isFinite(subtotal) && subtotal >= 0) {
    lines.push(`Livraison à ${city} : ${money(shipping)}`);
    lines.push(`*Total avec livraison : ${money(subtotal + shipping)}*`);
  } else {
    lines.push(`Ville : ${city || "à confirmer"}`);
    if (isChairOrTable) lines.push("Frais de livraison à confirmer après indication de la ville.");
    else lines.push("Livraison : tarif à confirmer selon le produit et l'adresse.");
  }
  lines.push(
    "",
    "🚚 Livraison disponible partout au Maroc.",
    "💳 Paiement après réception et vérification, par virement bancaire instantané en présence du livreur et avant son départ.",
    "*Bénéficiaire : MARBRE DE CLASSE*",
    "*RIB : 050810025010753788200158*",
    "",
    quote.address ? `📍 Adresse enregistrée : ${quote.address}. Pouvez-vous la confirmer ?` :
      "📍 Merci de confirmer votre adresse complète de livraison."
  );
  if (language === "ar") {
    const ltr = (value) => "\u200e" + value + "\u200e";
    const arabicLines = [
      "مرحباً 👋 شكراً لطلبك من *MARBRE DE CLASSE*.",
      `*الطلب رقم ${quote.id}*`,
      `المنتج: *${quote.product_name || order.productName || "طلبك"}*`,
    ];
    if (type === "chair") {
      arabicLines.push(`اللون: ${order.color || "سيتم تأكيده"}`);
      arabicLines.push(`الكمية: ${order.quantity || 1}`);
      if (Number(order.unitPrice)) arabicLines.push(`ثمن الوحدة: ${ltr(money(order.unitPrice))}`);
    } else {
      arabicLines.push(...getDetails(order));
    }
    if (Number.isFinite(subtotal) && subtotal >= 0)
      arabicLines.push(`ثمن المنتجات: ${ltr(money(subtotal))}`);
    if (isChairOrTable && shipping != null && Number.isFinite(subtotal) && subtotal >= 0) {
      arabicLines.push(`التوصيل إلى ${city}: ${ltr(money(shipping))}`);
      arabicLines.push(`*المجموع شامل التوصيل: ${ltr(money(subtotal + shipping))}*`);
    } else {
      arabicLines.push(`المدينة: ${city || "تحتاج إلى تأكيد"}`);
      arabicLines.push("سيؤكد فريقنا تكلفة التوصيل حسب المنتج والعنوان.");
    }
    arabicLines.push(
      "",
      "🚚 التوصيل متاح إلى جميع أنحاء المغرب.",
      "💳 الأداء بعد استلام الطلب وفحصه، بتحويل بنكي فوري بحضور الموصّل وقبل مغادرته.",
      "*المستفيد: MARBRE DE CLASSE*",
      `*RIB: ${ltr("050810025010753788200158")}*`,
      "",
      quote.address ? `📍 العنوان المسجل: ${quote.address}. هل تؤكده؟` :
        "📍 المرجو تأكيد عنوان التوصيل بالتفصيل."
    );
    return arabicLines.join("\n");
  }
  return lines.join("\n");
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
export function buildAiInstructions(quote, language = "fr") {
  if (!quote) return "Ne prétendez pas connaître une commande non vérifiée. N'inventez jamais de prix, de frais de livraison, de coordonnées bancaires, de photos ni de vidéos. Répondez dans la langue choisie par le client (arabe ou français).";
  return `Informations vérifiées dans la base des commandes :
Numéro : ${quote.id}
Produit : ${quote.product_name}
Catégorie : ${quote.product_category}
Sous-total enregistré des produits : ${money(quote.total_price)}
Ville : ${quote.city}
Détails : ${getDetails(quote.order_data || {}).join("; ")}
Livraison et total avec livraison : ${deliveryDescription(quote)}
Modalités de paiement : ${paymentDescription()}
Langue à utiliser : ${language === "ar" ? "arabe" : "français"}. Respectez toujours le choix explicite du client. Utilisez toujours les chiffres occidentaux et les prix au format « 4 358 DH », sans mots ou chiffres arabes autour des montants. Reprenez exactement les montants calculés ci-dessus, sans recalcul libre ni inversion. Ne demandez pas les informations déjà fournies. Ne modifiez pas les prix et ne promettez pas de médias non approuvés. Ne créez aucun RIB, IBAN, tarif de livraison, délai, garantie ou installation non confirmé.`;
}
