import { FINISHES, EDGES, CUTOUTS, money as preciseMoney } from "../../lib/surMesure.js";
const money = (value) => {
  return Math.round(Number(value || 0)).toLocaleString("fr-FR") + " DH";
};

const line = "━━━━━━━━━━━━━━━━━━━━";

const buildClientSection = (client) => {
  return `
👤 CLIENT

Nom :
${client.fullName || "-"}

Téléphone :
${client.phone || "-"}

Ville :
${client.city || "-"}

Adresse :
${client.address || "-"}

Remarque :
${client.note || "-"}
`;
};

const buildChairMessage = ({ order, client, quoteId }) => {
  return `
🟨 DEMANDE DE DEVIS
MARBRE DE CLASSE

Référence demande : #${quoteId || "-"}

${line}

🪑 Produit :
${order.productName || "Chaise"}

Catégorie :
${order.category || "Chaise"}

Couleur :
${order.color || "-"}

Quantité :
${order.quantity || 1}

Prix unitaire :
${money(order.unitPrice)}

Total :
${money(order.total)}

Page :
${order.sourcePage || "-"}

${line}

${buildClientSection(client)}

${line}

Merci de me contacter pour confirmer les détails.
`;
};

const buildSurMesureMessage = ({ order, client, quoteId }) => {
  const fmt = n => Number(n || 0).toLocaleString("fr-FR", {maximumFractionDigits: 3});
  const piecesText = (order.pieces || []).map(piece => {
    const finish = FINISHES.find(f => f.id === piece.finishType);
    const edges = (piece.edges || []).map(id => EDGES.find(e => e.id === id)?.name || id).join(", ");
    const cuts = (piece.cutouts || []).map((c,i) => `${i+1}. ${CUTOUTS.find(t => t.id === c.type)?.name || c.type} · ${preciseMoney(c.price)}${c.lengthCm !== undefined ? (c.type === "faucet" ? ` · Ø ${fmt(c.lengthCm)} cm` : ` · ${fmt(c.lengthCm)} × ${fmt(c.widthCm)} cm`) : ""} — ${c.xCm ?? Math.round(c.x*piece.length)/100} cm depuis gauche, ${c.yCm ?? Math.round(c.y*piece.width)/100} cm depuis haut`).join("\n");
    return `📐 PIÈCE ${piece.index}
Longueur : ${piece.length} cm
Largeur : ${piece.width} cm
Quantité : ${piece.quantity}
Surface totale : ${fmt(piece.totalSurface)} m²
Finition : ${piece.finishEnabled && finish ? `${finish.name} · ${edges} · ${fmt(piece.finishingLength)} ml · ${preciseMoney(piece.finishingTotal)}` : "Sans finition"}
Découpes : ${piece.cutoutsEnabled && cuts ? "\n" + cuts + "\nPositions du centre et dimensions indicatives, prix par ouverture." : "Sans découpe technique"}
Total pièce (hors pose) : ${preciseMoney(piece.totalPrice)}`;
  }).join("\n\n") || "-";
  return `🟨 DEMANDE DE DEVIS — MARBRE DE CLASSE
Référence : #${quoteId || "-"}
${line}
Type : Marbre sur mesure
Matière : ${order.productName || "-"} · ${order.category || "-"}
Prix matière : ${preciseMoney(order.pricePerM2)} / m²
${line}
${piecesText}
${line}
Nombre de pièces : ${order.totalQuantity || 0}
Surface totale : ${fmt(order.totalSurface)} m²
${order.pricingVersion === 3 ? `Matière : ${preciseMoney(order.materialTotal)}
Finitions : ${preciseMoney(order.finishingTotal)}
Installation : ${order.installation ? `Oui · 800 DH/m² · ${preciseMoney(order.installationTotal)}` : "Non"}
Découpes : ${order.cutoutCount ? `${order.cutoutCount} · ${preciseMoney(order.cutoutTotal)}` : "Aucune"}` : ""}
Total estimatif : ${preciseMoney(order.totalPrice)}
${order.pricingVersion === 3 ? (order.installation ? "Transport inclus avec la pose clé en main." : "Hors livraison.") : ""}
${line}
${buildClientSection(client)}
${line}
Merci de confirmer les détails de cette demande.`;
};

const buildDefaultOrderMessage = ({ order, client, quoteId }) => {
  return `
🟨 DEMANDE DE DEVIS
MARBRE DE CLASSE

Référence demande : #${quoteId || "-"}

${line}

Produit :
${order?.product?.name || order?.productName || "Demande de devis"}

Catégorie :
${
  order?.product?.categoryLabel ||
  order?.product?.category ||
  order?.category ||
  "-"
}

Mode :
${order?.mode || order?.orderType || "-"}

Total :
${money(order?.totals?.finalTotal || order?.total || 0)}

${line}

${buildClientSection(client)}

${line}

Merci de me contacter pour confirmer les détails.
`;
};

const buildVasqueMessage = ({ order, client, quoteId }) => `
🟨 DEMANDE DE DEVIS
MARBRE DE CLASSE

Référence demande : #${quoteId || "-"}

${line}

🛁 ${order.productName || "Vasque sur mesure en quartz blanc"}
Longueur : ${order.length || "-"} cm
Largeur : ${order.width || "-"} cm
Étagère : ${order.shelf ? "Oui" : "Non"}
Vasque : ${money(order.vasquePrice)}
Étagère : ${money(order.shelfPrice)}
Retrait / livraison : ${order.delivery === "delivery" ? (order.city || "À confirmer") : "Showroom"}
Frais de livraison : ${order.deliveryPrice == null ? "À confirmer" : money(order.deliveryPrice)}
Total estimatif : ${money(order.total)}

${line}

${buildClientSection(client)}

${line}

Merci de confirmer les détails de cette demande.
`;

const buildFabricatedTableMessage = ({ order, client, quoteId }) => `
🟨 DEMANDE DE DEVIS
MARBRE DE CLASSE

Référence demande : #${quoteId || "-"}

${line}

🪑 ${order.productName || "Table en marbre"}
Dimensions : ${order.mesure || "-"}
Quantité : ${order.quantity || 1}
Chaises incluses : ${order.chaises ?? order.chairCount ?? 0}
Couleur des chaises : ${order.color || "-"}
Tissu : ${order.tissu || "-"}
Total : ${money(order.total)}

${line}

${buildClientSection(client)}

${line}

Merci de confirmer les détails de cette demande.
`;

export default function buildWhatsAppMessage({ order, client, quoteId }) {
  if (order?.orderType === "vasque") {
    return buildVasqueMessage({ order, client, quoteId });
  }

  if (order?.orderType === "fabricated-table") {
    return buildFabricatedTableMessage({ order, client, quoteId });
  }

  if (order?.orderType === "chair") {
    return buildChairMessage({ order, client, quoteId });
  }

  if (order?.mode === "sur_mesure") {
    return buildSurMesureMessage({ order, client, quoteId });
  }

  return buildDefaultOrderMessage({ order, client, quoteId });
}