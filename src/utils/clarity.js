// Microsoft Clarity: behavioural analytics, separate from advertising consent.
const KEY = "marbre_clarity_consent_v1";
const PROJECT = "x8xfayslt0";
let deniedInMemory=false;
const browser = () => typeof window !== "undefined";
export const isClarityExcludedPath = (path = "") => /^\/(?:admin(?:\/|$)|devis(?:-success)?(?:\/|$))/.test(path);
export function getClarityConsentDecision() {
  if (!browser()) return null;
  if(deniedInMemory)return "declined";
  try {
    const value=localStorage.getItem(KEY);
    return value==="accepted"||value==="declined"?value:null;
  } catch { return null; }
}
export const hasClarityConsent = () => getClarityConsentDecision()==="accepted";
export const isClarityLoaded = () => browser() && Boolean(window.__clarityInitialized);
export function setClarityConsent(allowed) {
  if (!browser()) return false;
  deniedInMemory=!allowed;
  try { localStorage.setItem(KEY,allowed?"accepted":"declined"); }
  catch { if(allowed)return false; }
  if(!allowed && isClarityLoaded()) {
    try { window.clarity?.("consentv2",{ad_Storage:"denied",analytics_Storage:"denied"}); } catch {}
  }
  if(allowed)initClarity();
  return hasClarityConsent();
}
export function initClarity() {
  if (!browser() || !hasClarityConsent() || isClarityExcludedPath(window.location.pathname) ||
      !["marbredeclasse.com","www.marbredeclasse.com"].includes(window.location.hostname) || isClarityLoaded()) return;
  window.clarity=window.clarity||function(){(window.clarity.q=window.clarity.q||[]).push(arguments);};
  // Queue consent before loading the script. No advertising cookies are requested.
  window.clarity("consentv2",{ad_Storage:"denied",analytics_Storage:"granted"});
  const script=document.createElement("script");
  script.async=true;
  script.src="https://www.clarity.ms/tag/"+PROJECT;
  script.onerror=()=>{window.__clarityInitialized=false;script.remove();};
  window.__clarityInitialized=true;
  document.head.appendChild(script);
}
