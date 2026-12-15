import { attribution, id, name, price } from "../../lib/offer14.js";
import { setMarketingTrackingConsent } from "./analytics.js";

const key = "marbre_marketing_consent";
export function consentGiven() {
  try { return localStorage.getItem(key) === "accepted"; }
  catch { return false; }
}
let ready = false;
let started = false;
let installed = false;
const reported = new Set();
const product = {item_id:id, item_name:name, price, quantity:1};
const meta = {content_ids:[id], content_name:name, value:price, currency:"MAD"};
function emit(event, fbEvent, transaction, eventId) {
  if (!ready || !consentGiven()) return;
  const data = {currency:"MAD", value:price, items:[product], source:"offer14",
    ...(transaction ? {transaction_id:transaction, lead_funnel:"offer"} : {})};
  // gtag queues its event in dataLayer. Do not push the same event a second time.
  window.gtag?.("event",event,data);
  if (eventId) window.fbq?.("track",fbEvent,meta,{eventID:eventId});
  else window.fbq?.("track",fbEvent,meta);
}

export function startMeasurement() {
  if (ready || !consentGiven()) return;
  if (!["www.marbredeclasse.com","marbredeclasse.com","localhost","127.0.0.1"].includes(location.hostname)) return;
  try {
    if (installed) {
      window.fbq?.("consent","grant");
      window.gtag?.("consent","update",{ad_storage:"granted",analytics_storage:"granted",ad_user_data:"granted",ad_personalization:"granted"});
      ready=true;
      return;
    }
    if (location.hostname.endsWith("marbredeclasse.com")) {
      setMarketingTrackingConsent(true);
      // analytics.js already configures GA4 directly and initializes Meta.
      // Loading GTM here would replay these same events through its GA4 triggers.
      installed=true;
    }
    ready=true;
    window.gtag?.("event","page_view",{page_title:document.title});
    window.fbq?.("track","PageView");
    emit("view_item","ViewContent");
  } catch { /* Optional measurement cannot block checkout. */ }
}

export function setConsent(allowed) {
  try { localStorage.setItem(key,allowed ? "accepted":"declined"); }
  catch { return false; }
  if (allowed) startMeasurement();
  else if (ready) {
    window.fbq?.("consent","revoke");
    window.gtag?.("consent","update",{ad_storage:"denied",analytics_storage:"denied",ad_user_data:"denied",ad_personalization:"denied"});
    ready=false;
  }
  return allowed && consentGiven();
}

export function begin() {
  if (!started && ready && consentGiven()) {
    started=true;
    emit("begin_checkout","InitiateCheckout");
  }
}

export function trackingFields() {
  if (!consentGiven()) return {};
  const cookies = document.cookie.split("; ");
  const read = key => cookies.find(c=>c.startsWith(key+"="))?.slice(key.length+1);
  // Only attribute clicks from the current offer URL, never stale IDs from another campaign.
  const ids = attribution(location.search);
  return {...ids,fbp:read("_fbp"),fbc:ids.fbclid ? undefined : read("_fbc"),
    device_type:innerWidth<768?"mobile":"desktop",marketing_consent:true};
}

export function savedLead(quoteId,requestId) {
  if (!ready || !consentGiven() || !quoteId || !requestId) return;
  const transaction = "quote-"+quoteId;
  if (reported.has(transaction)) return;
  reported.add(transaction);
  emit("generate_lead","Lead",transaction,"offer14-"+requestId);
}
