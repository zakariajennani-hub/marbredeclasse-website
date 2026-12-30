import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

// A simulated browser checks the real analytics functions without contacting Google/Meta.
test("marketing opt-in controls scripts, attribution, enhanced conversions and event IDs", async () => {
  const storage=new Map([["marbre_marketing_consent","accepted"]]); // old Meta-only consent must not activate new tracking
  const scripts=[];
  const fbCalls=[];
  const parentNode={insertBefore:s=>scripts.push(s.src)};
  globalThis.localStorage={
    getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k),
  };
  globalThis.window={location:{search:"?fbclid=test-meta&gclid=test-google&utm_campaign=sur-mesure",href:"https://www.marbredeclasse.com/sur-mesure/white?fbclid=test-meta",pathname:"/sur-mesure/white",hostname:"www.marbredeclasse.com"},dataLayer:[]};
  globalThis.document={referrer:"",title:"Test",cookie:"",createElement:()=>({}),head:{appendChild:s=>scripts.push(s.src)},getElementsByTagName:()=>[{parentNode}]};
  try {
    const a=await import("../src/utils/analytics.js");
    assert.equal(a.getMarketingConsentDecision(),null);
    a.initAnalytics();
    a.trackPageView();
    a.trackLead({fullName:"Synthetic Test",phone:"0600000000",eventId:"test-no-consent"});
    assert.equal(scripts.length,0);
    assert.equal(window.dataLayer.length,0);
    assert.equal(storage.has("fbclid"),false);
    assert.equal(storage.has("gclid"),false);
    window.location.search="";
    window.location.pathname="/devis";
    window.location.href="https://www.marbredeclasse.com/devis";
    assert.equal(a.setMarketingTrackingConsent(true),true);
    assert.equal(storage.get("marbre_marketing_consent_version"),"meta-google-v2");
    assert.equal(storage.get("fbclid"),"test-meta");
    assert.equal(storage.get("gclid"),"test-google");
    assert.ok(scripts.some(x=>x.includes("gtm.js")));
    assert.ok(scripts.some(x=>x.includes("gtag/js")));
    assert.ok(scripts.some(x=>x.includes("fbevents.js")));
    window.fbq=(...args)=>fbCalls.push(args);
    a.trackLead({fullName:"Synthetic Test",phone:"0600000000",eventId:"test-shared-id"});
    assert.ok(fbCalls.some(args=>args[0]==="track"&&args[1]==="Lead"&&args[3].eventID==="test-shared-id"));
    assert.ok(window.dataLayer.some(x=>x.event==="enhanced_conversion_data"));
    assert.equal(a.setMarketingTrackingConsent(false),false);
    assert.ok(fbCalls.some(args=>args[0]==="consent"&&args[1]==="revoke"));
    assert.equal(storage.has("fbclid"),false);
    const n=fbCalls.length,m=window.dataLayer.length;
    a.trackLead({phone:"0600000000",eventId:"denied"});
    a.trackWhatsAppClick();
    assert.equal(fbCalls.length,n);
    assert.equal(window.dataLayer.length,m);
  } finally {
    delete globalThis.window;delete globalThis.document;delete globalThis.localStorage;
  }
});

test("quote form consent and server marketing consent are independent", async()=>{
  const form=await readFile(new URL("../src/pages/QuoteRequestPage.jsx",import.meta.url),"utf8");
  const api=await readFile(new URL("../api/save-quote.js",import.meta.url),"utf8");
  const index=await readFile(new URL("../index.html",import.meta.url),"utf8");
  assert.match(form,/J’accepte que mes données soient utilisées pour vous contacter\./);
  assert.match(form,/checked=\{contactConsent\}/);
  assert.match(form,/checked=\{marketingConsent\}/);
  assert.match(form,/contact_consent: contactConsent/);
  assert.match(form,/marketing_consent: advertisingAllowed/);
  assert.match(form,/if\s*\(advertisingAllowed\)\s*\{\s*trackLead/);
  assert.match(api,/const consent = body\.marketing_consent === true/);
  assert.match(api,/if \(!consent\) return \{ skipped: true/);
  assert.match(api,/if \(consent\) \{\s*try \{\s*const trackingQuote/);
  assert.match(api,/event_id: eventId/);
  assert.doesNotMatch(index,/googletagmanager\.com|connect\.facebook\.net/);
});
