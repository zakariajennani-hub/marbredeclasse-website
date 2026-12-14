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
  const piecesText =
    order.pieces
      ?.map((piece) => {
        return `
${line}
📐 PIÈCE ${piece.index}

Longueur : ${piece.length || 0} cm
Largeur : ${piece.width || 0} cm
Quantité : ${piece.quantity || 0}
Surface : ${Number(piece.totalSurface || 0).toFixed(2)} m²
Total pièce : ${money(piece.totalPrice)}
`;
      })
      .join("\n") || "-";

  return `
🟨 DEMANDE DE DEVIS
MARBRE DE CLASSE

Référence demande : #${quoteId || "-"}

${line}

📌 Type :
Marbre sur mesure

🪨 Marbre :
${order.productName || "-"}

Catégorie :
${order.category || "-"}

💰 Prix :
${money(order.pricePerM2)} / m²

${line}

📐 PIÈCES
${piecesText}

${line}

📊 TOTAL

Nombre de pièces :
${order.totalQuantity || 0}

Surface totale :
${Number(order.totalSurface || 0).toFixed(2)} m²

Prix estimatif :
${money(order.totalPrice)}

${line}

${buildClientSection(client)}

${line}

Merci de me contacter pour confirmer les détails.
`;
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