import { internalAttribution } from "./internalAttribution.js";
export const createEventId = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `lead-${Date.now()}-${Math.random().toString(36).slice(2)}`;

export const getTracking = (allowed) => {
  if (!allowed) return { internal_campaign:internalAttribution(), landing_page: window.location.origin + window.location.pathname };
  const params = new URLSearchParams(window.location.search);
  const read = (key) => params.get(key) || localStorage.getItem(key) || "";
  const cookie = (key) =>
    document.cookie.split("; ").find((s) => s.startsWith(key + "="))?.slice(key.length + 1) || "";

  return {
    internal_campaign:internalAttribution(),
    gclid: read("gclid"),
    gbraid: read("gbraid"),
    wbraid: read("wbraid"),
    fbclid: read("fbclid"),
    fbp: cookie("_fbp"),
    fbc: cookie("_fbc"),
    utm_source: read("utm_source"),
    utm_medium: read("utm_medium"),
    utm_campaign: read("utm_campaign"),
    utm_term: read("utm_term"),
    utm_content: read("utm_content"),
    landing_page: localStorage.getItem("landing_page") || window.location.href,
    referrer: localStorage.getItem("referrer") || document.referrer || "",
    device_type: window.innerWidth < 768 ? "mobile" : window.innerWidth < 1024 ? "tablet" : "desktop",
    browser: navigator.userAgent,
  };
};


