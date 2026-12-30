import { captureInternalAttribution } from "./internalAttribution.js";
const PIXEL_ID = "864493949510284";
const GA4_ID = "G-J31ZKFQCJ3";
const DEFAULT_CURRENCY = "MAD";
const GTM_ID = "GTM-NCHP2DPV";
const CONSENT_KEY = "marbre_marketing_consent";
const CONSENT_VERSION_KEY = "marbre_marketing_consent_version";
const CONSENT_VERSION = "meta-google-v2";
const ATTRIBUTION_KEYS = ["gclid","gbraid","wbraid","fbclid","utm_source","utm_medium","utm_campaign","utm_term","utm_content","landing_page","referrer"];
const pendingAttribution = {};
let gaInitialized = false;
let gtmInitialized = false;
let googleConsentInitialized = false;
let deniedInCurrentPage = false;
let limitedInCurrentPage = false;

const isBrowser = () => typeof window !== "undefined";

export const getMarketingConsentDecision = () => {
  if (!isBrowser()) return null;
  if (limitedInCurrentPage) return "limited";
  if (deniedInCurrentPage) return "declined";
  try {
    const choice = localStorage.getItem(CONSENT_KEY);
    // An older refusal stays a refusal; older Meta-only acceptance is not a new Google opt-in.
    if (choice === "declined") return "declined";
    if (choice === "limited" && localStorage.getItem(CONSENT_VERSION_KEY) === CONSENT_VERSION) return "limited";
    if (choice === "accepted" && localStorage.getItem(CONSENT_VERSION_KEY) === CONSENT_VERSION) return "accepted";
    return null;
  } catch { return null; }
};
export const hasMarketingConsent = () => getMarketingConsentDecision() === "accepted";

export const hasLimitedMeasurement = () => getMarketingConsentDecision() === "limited";
const publicPage = () => isBrowser() && !/^\/admin(?:\/|$)/.test(window.location.pathname);

const hasFbq = () => hasMarketingConsent() && typeof window.fbq === "function";

const cleanObject = (obj = {}) => {
  return Object.fromEntries(
    Object.entries(obj).filter(([, value]) => {
      return value !== undefined && value !== null && value !== "";
    })
  );
};

const ensureDataLayer = () => {
  if (!isBrowser()) return;
  window.dataLayer = window.dataLayer || [];
};

export const captureAdClickIds = () => {
  if (!isBrowser()) return;
  captureInternalAttribution();
  const params = new URLSearchParams(window.location.search);
  // Before consent, keep campaign context only in this page's memory.
  for (const key of ATTRIBUTION_KEYS.slice(0,9)) {
    const value = params.get(key);
    if (value) pendingAttribution[key] = value;
  }
  if (!pendingAttribution.landing_page) pendingAttribution.landing_page = window.location.href;
  if (document.referrer && !pendingAttribution.referrer) pendingAttribution.referrer = document.referrer;
  if (hasMarketingConsent()) {
    try {
      for (const [key,value] of Object.entries(pendingAttribution)) {
        if (key === "landing_page" || key === "referrer") {
          if (!localStorage.getItem(key)) localStorage.setItem(key,value);
        } else localStorage.setItem(key,value);
      }
    } catch { /* Attribution cannot block the quote. */ }
  }
};

const googleConsent = (allowed) => {
  if (!isBrowser()) return;
  ensureDataLayer();
  if (typeof window.gtag !== "function") window.gtag = function () { window.dataLayer.push(arguments); };
  const state = value => ({ad_storage:value,analytics_storage:value,ad_user_data:value,ad_personalization:value});
  if (!googleConsentInitialized) {
    window.gtag("consent","default",state("denied"));
    googleConsentInitialized = true;
  }
  window.gtag("consent","update",state(allowed ? "granted" : "denied"));
};

const initGTM = () => {
  if (!hasMarketingConsent() || gtmInitialized || /^\/offers\/14\/?$/.test(window.location.pathname)) return;
  ensureDataLayer();
  gtmInitialized = true;
  window.dataLayer.push({"gtm.start":new Date().getTime(),event:"gtm.js"});
  const script = document.createElement("script");
  script.async = true;
  script.src = "https://www.googletagmanager.com/gtm.js?id=" + GTM_ID;
  document.head.appendChild(script);
};

const normalizePhoneForGoogleAds = (phone = "") => {
  const cleaned = String(phone).replace(/[^\d+]/g, "");

  if (!cleaned) return "";
  if (cleaned.startsWith("+")) return cleaned;
  if (cleaned.startsWith("212")) return `+${cleaned}`;
  if (cleaned.startsWith("0")) return `+212${cleaned.slice(1)}`;

  return cleaned;
};

const splitFullName = (fullName = "") => {
  const parts = String(fullName).trim().split(/\s+/).filter(Boolean);

  return {
    firstName: parts[0] || "",
    lastName: parts.slice(1).join(" ") || "",
  };
};

const initGA4Direct = () => {
  if ((!hasMarketingConsent() && !hasLimitedMeasurement()) || gaInitialized) return;
  const full = hasMarketingConsent();
  googleConsent(full);
  window.gtag("set", "ads_data_redaction", true);
  gaInitialized = true;
  const gaScript = document.createElement("script");
  gaScript.async = true;
  gaScript.src = `https://www.googletagmanager.com/gtag/js?id=${GA4_ID}`;
  document.head.appendChild(gaScript);
  window.gtag("js", new Date());
  window.gtag("config", GA4_ID, { send_page_view:false, ...(full ? {} : {allow_google_signals:false,allow_ad_personalization_signals:false,page_location:window.location.origin+window.location.pathname,page_referrer:""}) });
};

const pushDataLayer = (eventName, data = {}) => {
  if (!hasMarketingConsent()) return;

  ensureDataLayer();

  const cleanedData = cleanObject(data);

  window.dataLayer.push({
    event: eventName,
    ...cleanedData,
  });

  if (typeof window.gtag === "function") {
    window.gtag("event", eventName, cleanedData);
  }
};

const trackMeta = (eventName, data = {}, eventId = "") => {
  if (!hasFbq()) return;
  if (eventId) {
    window.fbq("track", eventName, cleanObject(data), { eventID: eventId });
  } else {
    window.fbq("track", eventName, cleanObject(data));
  }
};

const trackMetaCustom = (eventName, data = {}) => {
  if (!hasFbq()) return;
  window.fbq("trackCustom", eventName, cleanObject(data));
};

const trackAll = ({
  dataLayerEvent,
  metaEvent,
  metaCustomEvent,
  dataLayerData = {},
  metaData = {},
  metaEventId = "",
}) => {
  if (!publicPage() || !hasMarketingConsent()) return;
  if (dataLayerEvent) {
    pushDataLayer(dataLayerEvent, dataLayerData);
  }

  if (metaEvent) {
    trackMeta(metaEvent, metaData, metaEventId);
  }

  if (metaCustomEvent) {
    trackMetaCustom(metaCustomEvent, metaData);
  }
};

export const setGoogleEnhancedUserData = ({
  email = "",
  phone = "",
  fullName = "",
  firstName = "",
  lastName = "",
  city = "",
  country = "MA",
} = {}) => {
  if (!hasMarketingConsent()) return;

  ensureDataLayer();

  const nameParts = splitFullName(fullName);
  const finalFirstName = firstName || nameParts.firstName;
  const finalLastName = lastName || nameParts.lastName;
  const phoneNumber = normalizePhoneForGoogleAds(phone);

  const userData = cleanObject({
    email: email || undefined,
    phone_number: phoneNumber || undefined,
    address: cleanObject({
      first_name: finalFirstName || undefined,
      last_name: finalLastName || undefined,
      city: city || undefined,
      country,
    }),
  });

  if (!userData.email && !userData.phone_number && !userData.address) return;

  window.dataLayer.push({
    event: "enhanced_conversion_data",
    user_data: userData,
  });

  if (typeof window.gtag === "function") {
    window.gtag("set", "user_data", userData);
  }
};

export const initAnalytics = () => {
  if (!isBrowser()) return;

  ensureDataLayer();
  captureAdClickIds();
  if (!publicPage()) return;
  if (hasLimitedMeasurement()) { initGA4Direct(); return; }
  if (!hasMarketingConsent()) return;
  googleConsent(true);
  initGTM();
  initGA4Direct();

  if (hasMarketingConsent() && !window.fbq) {
    !(function (f, b, e, v, n, t, s) {
      if (f.fbq) return;

      n = f.fbq = function () {
        n.callMethod
          ? n.callMethod.apply(n, arguments)
          : n.queue.push(arguments);
      };

      if (!f._fbq) f._fbq = n;

      n.push = n;
      n.loaded = true;
      n.version = "2.0";
      n.queue = [];

      t = b.createElement(e);
      t.async = true;
      t.src = v;

      s = b.getElementsByTagName(e)[0];
      s.parentNode.insertBefore(t, s);
    })(
      window,
      document,
      "script",
      "https://connect.facebook.net/en_US/fbevents.js"
    );

    window.fbq("init", PIXEL_ID);
  }

};

export const setMarketingTrackingConsent = (allowed, {initialize=true}={}) => {
  if (!isBrowser()) return false;
  limitedInCurrentPage = false;
  deniedInCurrentPage = allowed !== true;
  try {
    localStorage.setItem(CONSENT_KEY, allowed === true ? "accepted" : "declined");
    localStorage.setItem(CONSENT_VERSION_KEY, CONSENT_VERSION);
  }
  catch { if (allowed === true) { deniedInCurrentPage = true; return false; } }
  if (allowed === true) {
    if (initialize) {
      initAnalytics();
      window.fbq?.("consent","grant");
    }
  } else {
    // Revoke consent for scripts already loaded during an earlier accepted visit.
    window.fbq?.("consent","revoke");
    googleConsent(false);
    for (const key of ATTRIBUTION_KEYS) {
      try { localStorage.removeItem(key); } catch { /* optional storage */ }
      delete pendingAttribution[key];
    }
    for (const key of ["_fbp","_fbc"]) {
      document.cookie = key+"=; Max-Age=0; path=/";
      if (window.location.hostname.endsWith("marbredeclasse.com"))
        document.cookie = key+"=; Max-Age=0; path=/; domain=.marbredeclasse.com";
    }
  }
  return hasMarketingConsent();
};

// Limited measurement is a separate affirmative choice, never inferred from refusal.
export const setMeasurementPreference = (choice) => {
  if (!isBrowser()) return null;
  if (choice === "limited") {
    setMarketingTrackingConsent(false);
    try {
      localStorage.setItem(CONSENT_KEY,"limited");
      localStorage.setItem(CONSENT_VERSION_KEY,CONSENT_VERSION);
      limitedInCurrentPage=true;
      deniedInCurrentPage=false;
    } catch { return "declined"; }
    initAnalytics();
  } else setMarketingTrackingConsent(choice === "accepted");
  return getMarketingConsentDecision();
};
export const limitedGoogleEvent = (eventName, {value,source}={}) => {
  if (!publicPage() || !hasLimitedMeasurement() || !["page_view","generate_lead"].includes(eventName)) return;
  initGA4Direct();
  window.gtag?.("event",eventName,{page_location:window.location.origin+window.location.pathname,page_referrer:"",
    ...(Number.isFinite(value)?{value,currency:"MAD"}:{}),
    ...(source?{source}:{}),send_to:GA4_ID});
};

export const trackPageView = () => {
  if (!isBrowser()) return;

  if (!publicPage()) return;
  if (hasLimitedMeasurement()) { limitedGoogleEvent("page_view"); return; }
  const pageData = {
    page_location: window.location.href,
    page_path: window.location.pathname,
    page_title: document.title,
  };

  trackAll({
    dataLayerEvent: "page_view",
    metaEvent: "PageView",
    dataLayerData: pageData,
    metaData: {},
  });
};

export const trackViewContent = ({
  productName = "Marbre De Classe Product",
  productId = "",
  category = "",
  value = 0,
} = {}) => {
  const item = cleanObject({
    item_id: productId,
    item_name: productName,
    item_category: category,
    price: value,
    quantity: 1,
  });

  const dataLayerData = {
    currency: DEFAULT_CURRENCY,
    value,
    items: [item],
    item_id: productId,
    item_name: productName,
    item_category: category,
  };

  const metaData = {
    content_name: productName,
    content_ids: productId ? [String(productId)] : undefined,
    content_category: category,
    value,
    currency: DEFAULT_CURRENCY,
  };

  trackAll({
    dataLayerEvent: "view_item",
    metaEvent: "ViewContent",
    dataLayerData,
    metaData,
  });
};

export const trackAddToCart = ({
  value = 0,
  productName = "",
  productId = "",
  quantity = 1,
  category = "",
} = {}) => {
  const item = cleanObject({
    item_id: productId,
    item_name: productName || "Produit ajouté au devis",
    item_category: category,
    price: value,
    quantity,
  });

  const dataLayerData = {
    currency: DEFAULT_CURRENCY,
    value,
    items: [item],
    item_id: productId,
    item_name: productName || "Produit ajouté au devis",
    item_category: category,
    quantity,
  };

  const metaData = {
    content_name: productName || "Produit ajouté au devis",
    content_ids: productId ? [String(productId)] : undefined,
    content_category: category,
    value,
    currency: DEFAULT_CURRENCY,
    quantity,
  };

  trackAll({
    dataLayerEvent: "add_to_cart",
    metaEvent: "AddToCart",
    dataLayerData,
    metaData,
  });
};

export const trackInitiateCheckout = ({
  value = 0,
  itemsCount = 1,
  source = "devis",
} = {}) => {
  const dataLayerData = {
    currency: DEFAULT_CURRENCY,
    value,
    items_count: itemsCount,
    source,
  };

  const metaData = {
    value,
    currency: DEFAULT_CURRENCY,
    num_items: itemsCount,
    content_category: source,
  };

  trackAll({
    dataLayerEvent: "begin_checkout",
    metaEvent: "InitiateCheckout",
    dataLayerData,
    metaData,
  });
};

export const trackLead = ({
  source = "devis",
  value = 0,
  city = "",
  productName = "",
  email = "",
  phone = "",
  fullName = "",
  firstName = "",
  lastName = "",
  eventId = "",
} = {}) => {
  if (hasLimitedMeasurement()) { limitedGoogleEvent("generate_lead",{value,source}); return; }
  if (!publicPage()) return;
  setGoogleEnhancedUserData({
    email,
    phone,
    fullName,
    firstName,
    lastName,
    city,
    country: "MA",
  });

  const dataLayerData = {
    currency: DEFAULT_CURRENCY,
    value,
    source,
    city,
    product_name: productName,
    item_name: productName || "Demande de devis",
  };

  const metaData = {
    content_name: productName || "Demande de devis",
    content_category: source,
    value,
    currency: DEFAULT_CURRENCY,
    city,
  };

  trackAll({
    dataLayerEvent: "generate_lead",
    metaEvent: "Lead",
    dataLayerData,
    metaData,
    metaEventId: eventId,
  });
};

export const trackContact = ({
  method = "whatsapp",
  source = "",
  productName = "",
  value = 0,
  city = "",
} = {}) => {
  const dataLayerData = {
    method,
    source,
    product_name: productName,
    item_name: productName || "Contact Marbre De Classe",
    value,
    currency: DEFAULT_CURRENCY,
    city,
  };

  const metaData = {
    content_name: productName || "Contact Marbre De Classe",
    content_category: source,
    contact_method: method,
    value,
    currency: DEFAULT_CURRENCY,
    city,
  };

  trackAll({
    dataLayerEvent: "contact",
    metaEvent: "Contact",
    dataLayerData,
    metaData,
  });
};

export const trackWhatsAppClick = (data = {}) => {
  const payload = {
    method: "whatsapp",
    currency: DEFAULT_CURRENCY,
    ...data,
  };

  trackContact(payload);

  trackAll({
    dataLayerEvent: "whatsapp_click",
    metaCustomEvent: "WhatsAppClick",
    dataLayerData: payload,
    metaData: payload,
  });
};

export const trackPhoneClick = (data = {}) => {
  const payload = {
    method: "phone",
    currency: DEFAULT_CURRENCY,
    ...data,
  };

  trackContact(payload);

  trackAll({
    dataLayerEvent: "phone_click",
    metaCustomEvent: "PhoneClick",
    dataLayerData: payload,
    metaData: payload,
  });
};

export const trackPurchase = ({
  value = 0,
  orderId = "",
  itemsCount = 1,
} = {}) => {
  const dataLayerData = {
    transaction_id: orderId,
    currency: DEFAULT_CURRENCY,
    value,
    items_count: itemsCount,
  };

  const metaData = {
    value,
    currency: DEFAULT_CURRENCY,
    order_id: orderId,
    num_items: itemsCount,
  };

  trackAll({
    dataLayerEvent: "purchase",
    metaEvent: "Purchase",
    dataLayerData,
    metaData,
  });
};

export const trackSearch = ({ searchTerm = "" } = {}) => {
  const dataLayerData = {
    search_term: searchTerm,
  };

  const metaData = {
    search_string: searchTerm,
  };

  trackAll({
    dataLayerEvent: "search",
    metaEvent: "Search",
    dataLayerData,
    metaData,
  });
};

export const trackCompleteRegistration = ({ method = "website" } = {}) => {
  const dataLayerData = {
    method,
  };

  const metaData = {
    registration_method: method,
  };

  trackAll({
    dataLayerEvent: "sign_up",
    metaEvent: "CompleteRegistration",
    dataLayerData,
    metaData,
  });
};
export const trackMarbleView = ({
  marbleName = "",
  marbleCategory = "",
  value = 0,
} = {}) => {
  trackAll({
    dataLayerEvent: "view_marble",
    metaEvent: "ViewContent",
    dataLayerData: {
      marble_name: marbleName,
      marble_category: marbleCategory,
      value,
      currency: DEFAULT_CURRENCY,
    },
    metaData: {
      content_name: marbleName,
      content_category: marbleCategory,
      value,
      currency: DEFAULT_CURRENCY,
    },
  });
};
export const trackMarbleApplicationClick = ({
  marbleName = "",
  application = "",
} = {}) => {
  trackAll({
    dataLayerEvent: "view_application",
    metaCustomEvent: "ViewApplication",
    dataLayerData: {
      marble_name: marbleName,
      application,
    },
    metaData: {
      marble_name: marbleName,
      application,
    },
  });
};
export const trackBeginSurMesureQuote = ({
  marbleName = "",
  value = 0,
} = {}) => {
  trackAll({
    dataLayerEvent: "begin_sur_mesure_quote",
    metaEvent: "InitiateCheckout",
    dataLayerData: {
      marble_name: marbleName,
      value,
      currency: DEFAULT_CURRENCY,
    },
    metaData: {
      content_name: marbleName,
      value,
      currency: DEFAULT_CURRENCY,
    },
  });
};

export const trackCustomEvent = (eventName, data = {}) => {
  trackAll({
    dataLayerEvent: eventName,
    metaCustomEvent: eventName,
    dataLayerData: data,
    metaData: data,
  });
};

