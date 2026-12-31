import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {googleOfflineSaleEligibility,buildGoogleOfflineConversion,syncGoogleOfflineSale} from "../lib/googleOfflineConversion.js";
import {campaignReport,productReport} from "../lib/campaignReport.js";

const quote={id:55,status:"sold",converted_to_sale:true,sale_date:"2026-12-31T12:30:00Z",crm_source:"site",crm_created_by:null,marketing_consent:true,gclid:"example-click",sale_amount:989};
const types=["offer14","sur_mesure","chair","vasque","fabricated-table","standard-floor","any-future-product"];
for(const product_id of types) test("Google purchase eligible for "+product_id,()=>{
  const q={...quote,product_id};
  assert.equal(googleOfflineSaleEligibility(q,989),"eligible");
  assert.deepEqual(buildGoogleOfflineConversion(q,989,"customers/1/conversionActions/2"),{
    conversionAction:"customers/1/conversionActions/2",conversionDateTime:"2026-12-31 12:30:00+00:00",
    conversionValue:989,currencyCode:"MAD",orderId:"quote-55",consent:{adUserData:"GRANTED"},gclid:"example-click"
  });
});
test("blocks declined, unknown consent, manual sources, absent clicks, estimates and existing receipts",async()=>{
  for(const patch of [{marketing_consent:false},{marketing_consent:null},{crm_source:"telegram"},{crm_source:"showroom"},{crm_created_by:"staff"},{gclid:" "},{status:"confirmed"},{converted_to_sale:false},{sale_date:null},{google_offline_conversion_sent_at:"2026-12-31"}]){
    const q={...quote,...patch};
    assert.equal(buildGoogleOfflineConversion(q,989,"x"),null);
    const result=await syncGoogleOfflineSale({quote:q,saleAmount:989,db:null,upload:()=>{throw Error("must not upload")}});
    assert.notEqual(result.status,"envoye");
    assert.notEqual(result.status,"erreur");
  }
  for (const amount of [0,-1,NaN,Infinity]) assert.equal(buildGoogleOfflineConversion(quote,amount,"x"),null);
});
test("supports gbraid and wbraid without extra identifiers or contact details",()=>{
  for(const field of ["gbraid","wbraid"]){
    const q={...quote,gclid:null,[field]:"sample",phone:"private",email:"private"};
    const p=buildGoogleOfflineConversion(q,989,"x");
    assert.equal(p[field],"sample");
    assert.doesNotMatch(JSON.stringify(p),/private|phone|email/);
  }
});
test("sync confirms the database only after a Google receipt, retains stable order ID on retry",async()=>{
  const updates=[];
  const db={from:table=>({update:payload=>({eq:(field,id)=>({is:async(flag,value)=>{
    updates.push({table,payload,field,id,flag,value});return {error:null};
  }})})})};
  const result=await syncGoogleOfflineSale({db,quote,saleAmount:989,upload:async({quote:q,saleAmount})=>{
    assert.equal(buildGoogleOfflineConversion(q,saleAmount,"x").orderId,"quote-55");
    return {results:[{gclid:"example-click"}]};
  }});
  assert.equal(result.status,"envoye");
  assert.equal(updates.length,1);
  assert.ok(updates[0].payload.google_offline_conversion_sent_at);
  assert.equal(updates[0].flag,"google_offline_conversion_sent_at");
  for(const reply of [{},{results:[]},{partialFailureError:{message:"test"},results:[{}]}]){
    const fail=await syncGoogleOfflineSale({db,quote,saleAmount:989,upload:async()=>reply});
    assert.equal(fail.status,"erreur");
  }
  assert.equal(updates.length,1);
  const already=await syncGoogleOfflineSale({db,quote:{...quote,google_offline_conversion_sent_at:"2026-12-31"},saleAmount:989,upload:()=>{throw Error("not again")}});
  assert.equal(already.status,"deja_envoye");
});
test("both admin entry points use the shared sync without an Offer 14 filter",async()=>{
  const read=p=>readFile(new URL(p,import.meta.url),"utf8");
  for(const p of ["../api/admin-sales.js","../api/update-quote-sale.js"]){
    const src=await read(p);
    assert.match(src,/await syncGoogleOfflineSale\(/);
    assert.doesNotMatch(src,/saved\.product_id===offer14Id/);
  }
});
test("first-party reports count refused orders without advertising receipts",()=>{
  const a={product_name:"Galaxy",marketing_consent:false,converted_to_sale:true,sale_amount:989};
  const b={product_name:"Galaxy",marketing_consent:true,google_offline_confirmed:true,converted_to_sale:true,sale_amount:2000};
  const c={product_name:"Galaxy",marketing_consent:true,google_offline_eligible:true,converted_to_sale:true,sale_amount:1000};
  const [row]=campaignReport([a,b,c]);
  assert.equal(row.requests,3);assert.equal(row.googleConfirmed,1);assert.equal(row.googlePending,1);
  assert.deepEqual(productReport([a,b,c]),[{product:"Galaxy",requests:3,sales:3,revenue:3989}]);
});
