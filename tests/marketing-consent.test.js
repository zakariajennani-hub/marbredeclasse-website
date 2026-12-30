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
  globalThis.window={location:{origin:"https://www.marbredeclasse.com",search:"?fbclid=test-meta&gclid=test-google&utm_campaign=sur-mesure",href:"https://www.marbredeclasse.com/sur-mesure/white?fbclid=test-meta",pathname:"/sur-mesure/white",hostname:"www.marbredeclasse.com"},dataLayer:[]};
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
  assert.match(form,/<MeasurementStatus \/>/);
  assert.match(form,/contact_consent: contactConsent/);
  assert.match(form,/marketing_consent: advertisingAllowed/);
  assert.match(form,/if\s*\(advertisingAllowed \|\| hasLimitedMeasurement\(\)\)\s*\{\s*trackLead/);
  assert.match(api,/const consent = body\.marketing_consent === true/);
  assert.match(api,/if \(!consent\) return \{ skipped: true/);
  assert.match(api,/if \(consent\) \{\s*try \{\s*const trackingQuote/);
  assert.match(api,/event_id: eventId/);
  assert.doesNotMatch(index,/googletagmanager\.com|connect\.facebook\.net/);
});

test("inline sur mesure confirmation submits to the existing CRM API and shares the Lead event ID", async () => {
  const form = await readFile(new URL("../src/components/surMesure/SurMesureOrderForm.jsx", import.meta.url),"utf8");
  const calculator = await readFile(new URL("../src/components/surMesure/SurMesureCalculator.jsx", import.meta.url),"utf8");
  const api = await readFile(new URL("../api/save-quote.js", import.meta.url),"utf8");
  assert.match(calculator, /<SurMesureOrderForm getOrder=\{\(\) => buildSurMesureOrder\(marble.id, pieces, installation\)\}/);
  assert.doesNotMatch(calculator, /navigate\("\/devis"\)/);
  assert.match(form, /fetch\("\/api\/save-quote"/);
  assert.match(form, /order_data:order, total_price:total/);
  assert.match(form, /contact_consent:contactConsent, marketing_consent:advertisingAllowed/);
  assert.match(form, /meta_lead_event_id:eventId/);
  assert.match(form, /if \(advertisingAllowed \|\| hasLimitedMeasurement\(\)\) trackLead\(\{[^}]*eventId/);
  assert.ok(form.indexOf("setReceipt(saved)") > form.indexOf("!response.ok"));
  assert.ok(form.indexOf("trackLead({") > form.indexOf("!response.ok"));
  assert.match(form, /if \(!contactConsent\) issues.contact/);
  assert.doesNotMatch(form, /if \(!marketingConsent\).*issues/);
  assert.match(api, /if \(body.contact_consent !== true\)/);
});

test("limited Google measurement keeps all consent states denied and excludes customer identifiers", async()=>{
  const storage=new Map(),scripts=[],events=[];
  globalThis.localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)};
  globalThis.window={location:{origin:"https://www.marbredeclasse.com",pathname:"/sur-mesure/white",search:"?utm_source=meta&utm_medium=cpc&utm_campaign=Galaxy&fbclid=private",href:"https://www.marbredeclasse.com/sur-mesure/white?fbclid=private",hostname:"www.marbredeclasse.com"},dataLayer:[],gtag:(...args)=>events.push(args)};
  globalThis.document={referrer:"",cookie:"",title:"Test",createElement:()=>({}),head:{appendChild:s=>scripts.push(s.src)},getElementsByTagName:()=>[{parentNode:{insertBefore:s=>scripts.push(s.src)}}]};
  try {
    const a=await import("../src/utils/analytics.js?limited-test");
    a.initAnalytics();
    assert.equal(scripts.length,0);
    assert.equal(a.setMeasurementPreference("limited"),"limited");
    assert.equal(a.hasMarketingConsent(),false);
    assert.equal(scripts.length,1);
    assert.match(scripts[0],/gtag\/js/);
    assert.ok(events.filter(e=>e[0]==="consent").every(e=>Object.values(e[2]).every(v=>v==="denied")));
    a.trackLead({value:989,source:"sur_mesure",fullName:"Private Name",phone:"0612345678",city:"Rabat",eventId:"private-id"});
    const lead=events.find(e=>e[0]==="event"&&e[1]==="generate_lead");
    assert.ok(lead);
    assert.equal(lead[2].value,989);
    assert.equal(lead[2].page_location,"https://www.marbredeclasse.com/sur-mesure/white");
    assert.doesNotMatch(JSON.stringify(lead),/Private Name|0612345678|Rabat|private-id|fbclid/);
    assert.equal(storage.has("fbclid"),false);
    a.setMeasurementPreference("declined");
    const n=events.length;
    a.trackLead({value:989});
    assert.equal(events.length,n);
  }finally{delete globalThis.window;delete globalThis.document;delete globalThis.localStorage;}
});

test("internal campaign labels are separate, limited, and aggregated using actual CRM results",async()=>{
  const {cleanCampaignLabels}=await import("../lib/internalAttribution.js");
  const {campaignReport}=await import("../lib/campaignReport.js");
  assert.deepEqual(cleanCampaignLabels({utm_source:"meta",utm_medium:"cpc",utm_campaign:"Galaxy Décembre",fbclid:"secret",phone:"0612345678"}),{utm_source:"meta",utm_medium:"cpc",utm_campaign:"Galaxy Décembre"});
  assert.deepEqual(cleanCampaignLabels({utm_source:"unknown",utm_campaign:"X"}),{});
  assert.deepEqual(cleanCampaignLabels({utm_source:"google",utm_campaign:"0612345678"}),{utm_source:"google"});
  const rows=campaignReport([{crm_ad_platform:"meta",utm_campaign:"Galaxy",marketing_consent:false},{crm_ad_platform:"meta",utm_campaign:"Galaxy",marketing_consent:true,meta_lead_confirmed:true,converted_to_sale:true,sale_amount:989}]);
  assert.equal(rows.length,1);
  assert.equal(rows[0].requests,2);
  assert.equal(rows[0].accepted,1);
  assert.equal(rows[0].metaConfirmed,1);
  assert.equal(rows[0].revenue,989);
});
