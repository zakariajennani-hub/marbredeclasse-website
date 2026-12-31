export const id = "crema-160x90-6-chaises-bouclette-offer-14";
export const name = "Table en marbre crèma 160 × 90 cm + 6 chaises bouclette";
export const price = 6999;
export const url = "https://www.marbredeclasse.com/offers/14/";
export const photos = ["hero-offer08-bases-v2", "chaise", "plateau", "pied"]
  .map(file => "/offer14/" + file + "-1440.webp");
export const regions = [
  ["Rabat", 290], ["Casablanca", 490], ["Tangier", 790], ["Nador", 950], ["Other", 950],
];
export const clickKeys = ["gclid", "gbraid", "wbraid", "fbclid"];
export const campaignKeys = ["utm_source","utm_medium","utm_campaign","utm_content","utm_term"];
export function attribution(search) {
  const params = new URLSearchParams(search);
  return Object.fromEntries([...clickKeys,...campaignKeys].filter(k=>params.get(k))
    .map(k=>[k,params.get(k).trim().slice(0,250)]));
}
export function normalizeMA(value) {
  const digits = String(value).replace(/[ ().-]/g,"").replace(/^(?:\+212|00212|212|0)/,"");
  return /^[567]\d{8}$/.test(digits) ? "0"+digits : "";
}

export function buildRequest(input) {
  const region = regions.find(([key]) => key === input.region);
  const phone = normalizeMA(input.phone);
  const client = typeof input.client_name === "string" ? input.client_name.trim() : "";
  const city = input.region==="Other" ? String(input.city || "").trim() :
    ({Rabat:"Région de Rabat", Casablanca:"Région de Casablanca", Tangier:"Région de Tanger", Nador:"Nador et environs"})[input.region];
  if (!region || !phone || !city || city.length<2 || city.length>90 || client.length<2 ||
      client.length>80 || input.website || !/^[a-f0-9-]{36}$/i.test(input.requestId)) return null;
  const shipping = region[1];
  const consent = input.marketing_consent === true;
  const tracking = {};
  if (consent) for (const k of [...clickKeys,...campaignKeys,"fbp","fbc","device_type"]) {
    if (typeof input[k] === "string") tracking[k] = input[k].slice(0,300);
  }
  return {
    ...tracking, internal_campaign:input.internal_campaign, client_name:client, phone, city, product_id:id, product_name:name,
    contact_consent: input.contact_consent === true,
    submission_request_id: input.requestId,
    submission_device_id: typeof input.submission_device_id === "string" ? input.submission_device_id.slice(0, 100) : "",
    form_started_at: input.form_started_at,
    turnstile_token: typeof input.turnstile_token === "string" ? input.turnstile_token.slice(0, 2048) : "",
    website: typeof input.website === "string" ? input.website.slice(0, 120) : "",
    product_category:"tables", total_price:price, landing_page:url, marketing_consent:consent,
    meta_lead_event_id:"offer14-"+input.requestId,
    note:"Offre 14 · Livraison "+shipping+" DH · Total "+(price+shipping)+" DH",
    order_data:{requestId:input.requestId, orderType:"fabricated-table", productId:id,
      productName:name, quantity:1, chaises:6, mesure:"160x90 cm", total:price,
      deliveryPrice:shipping, grandTotal:price+shipping, image:photos[0]},
    crm:{crm_source:"site", crm_source_detail:"Offre 14", crm_offer_number:14,
      crm_shipping_fee:shipping, crm_product_page_url:url,
      crm_product_image_url:new URL(photos[0],url).href},
  };
}

