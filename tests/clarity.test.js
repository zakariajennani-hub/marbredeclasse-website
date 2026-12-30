import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

test("Clarity autoloads only after its independent analytics permission; never on private pages or previews",async()=>{
  const store=new Map(),scripts=[];
  globalThis.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
  globalThis.window={location:{hostname:"www.marbredeclasse.com",pathname:"/sur-mesure/galaxy-granite"}};
  globalThis.document={createElement:()=>({}),head:{appendChild:s=>scripts.push(s)}};
  try{
    const c=await import("../src/utils/clarity.js");
    c.initClarity();
    assert.equal(scripts.length,0);
    store.set("marbre_marketing_consent","accepted");
    c.initClarity();
    assert.equal(scripts.length,0);
    assert.equal(c.setClarityConsent(true),true);
    assert.equal(scripts.length,1);
    assert.equal(scripts[0].src,"https://www.clarity.ms/tag/x8xfayslt0");
    assert.deepEqual(Array.from(window.clarity.q[0]),["consentv2",{ad_Storage:"denied",analytics_Storage:"granted"}]);
    c.initClarity();
    assert.equal(scripts.length,1);
    c.setClarityConsent(false);
    assert.deepEqual(Array.from(window.clarity.q.at(-1)),["consentv2",{ad_Storage:"denied",analytics_Storage:"denied"}]);
    assert.equal(c.hasClarityConsent(),false);
    window.__clarityInitialized=false;
    for(const path of ["/admin/sales","/devis","/devis-success"]){
      window.location.pathname=path;
      c.setClarityConsent(true);
      assert.equal(scripts.length,1);
      assert.equal(c.isClarityExcludedPath(path),true);
    }
    window.location.pathname="/offers/14/";
    window.location.hostname="preview.vercel.app";
    c.initClarity();
    assert.equal(scripts.length,1);
    window.location.hostname="www.marbredeclasse.com";
    c.initClarity();
    assert.equal(scripts.length,2);
  }finally{delete globalThis.window;delete globalThis.document;delete globalThis.localStorage;}
});

test("Clarity is wired into both public entry points and the independent settings",async()=>{
  const read=p=>readFile(new URL(p,import.meta.url),"utf8");
  const [app,offer,settings,form]=await Promise.all([read("../src/App.jsx"),read("../src/pages/Offer14.jsx"),read("../src/components/MeasurementPreferences.jsx"),read("../src/components/surMesure/SurMesureOrderForm.jsx")]);
  assert.match(app,/initClarity\(\)/);
  assert.match(app,/isClarityExcludedPath\(location.pathname\)&&isClarityLoaded\(\)/);
  assert.match(offer,/initClarity\(\)/);
  assert.match(settings,/Clarity uniquement/);
  assert.match(settings,/decide\("declined",true\)/);
  assert.match(settings,/decide\("accepted",true\)/);
  assert.match(settings,/decide\("declined",false\)/);
  assert.match(settings,/Tout accepter/);
  assert.match(settings,/Tout refuser/);
  assert.doesNotMatch(settings,/window\.location\.(assign|replace|href)\s*[(=]/);
  assert.match(form,/data-clarity-mask="true"/);
});
