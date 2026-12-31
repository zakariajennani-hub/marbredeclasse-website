// Attribution is based on verified acquisition evidence, never on the label of the order alone.
// Explicit direct sales are always identified by the employee's declared source.
const DIRECT_SOURCES=new Set(["showroom","recommandation","telephone","autre","instagram_story","instagram_dm","whatsapp"]);
const AD_SOURCES=new Set(["fb","ig","meta","facebook","instagram","google","gads","google_ads","adwords","youtube","pmax","paid_social"]);
export function classifySaleOrigin(order){
  if(["ad","organic","direct"].includes(order.crm_sale_origin))return order.crm_sale_origin;
  const source=String(order.crm_source||"").trim().toLowerCase();
  const utm=String(order.utm_source||"").trim().toLowerCase();
  const ads=String(order.crm_ad_source||"").trim().toLowerCase();
  const medium=String(order.utm_medium||"").trim().toLowerCase();
  const support=String(order.crm_ad_support||"").trim().toLowerCase();
  if(order.gclid||order.gbraid||order.wbraid||order.fbclid||order.fbc||
     order.crm_ad_campaign||order.crm_ad_id||AD_SOURCES.has(ads)||
     (AD_SOURCES.has(utm)&&/\b(cpc|paid|ads|ppc|paid_social|display)\b/.test(medium))||
     /\b(cpc|paid|ads|ppc|paid_social)\b/.test(support))return "ad";
  if(DIRECT_SOURCES.has(source))return "direct";
  return "organic";
}
export const SALE_ORIGIN_LABELS={
  ad:"Vente via publicité",organic:"Vente organique",direct:"Vente directe"
};
