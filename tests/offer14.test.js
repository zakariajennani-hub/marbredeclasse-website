import { test } from "node:test";
import assert from "node:assert/strict";
import { attribution, buildRequest, normalizeMA, regions, photos } from "../lib/offer14.js";
import { existsSync } from "node:fs";

const form = {offer:"14",requestId:crypto.randomUUID(),client_name:"QA",region:"Rabat",phone:"+212 600 000 000",gclid:"test-click",utm_source:"google"};
test("14: all shipping zones, CRM product price and local media",()=>{
  for (const [region,fee] of regions) {
    const order=buildRequest({...form,region,city:"Fès",total_price:1,crm_shipping_fee:0});
    assert.equal(order.total_price,6999);
    assert.equal(order.crm.crm_shipping_fee,fee);
    assert.equal(order.order_data.grandTotal,6999+fee);
    assert.ok(photos.every(path=>existsSync("public"+path)));
    assert.equal(order.gclid,undefined);
    assert.equal(order.utm_source,undefined);
  }
  assert.equal(buildRequest({...form,region:"Other"}),null);
  assert.equal(buildRequest({...form,region:"invalid"}),null);
  assert.equal(buildRequest({...form,website:"spam"}),null);
  assert.equal(normalizeMA("00212600000000"),"0600000000");
  assert.equal(normalizeMA("0600"),"");
  assert.deepEqual(attribution("?gclid=click&utm_source=ad&phone=1"),{gclid:"click",utm_source:"ad"});
});

test("14: CRM retries, marketing consent and a single offline conversion on a confirmed sale",async t=>{
  Object.assign(process.env,{SUPABASE_URL:"https://stub.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"test",
    ADMIN_API_TOKEN:"test",GOOGLE_ADS_CLIENT_ID:"test",GOOGLE_ADS_CLIENT_SECRET:"test",
    GOOGLE_ADS_DEVELOPER_TOKEN:"test",GOOGLE_ADS_REFRESH_TOKEN:"test",
    GOOGLE_ADS_CONVERSION_ACTION:"customers/123/conversionActions/456",GOOGLE_ADS_CUSTOMER_ID:"123",
    META_PIXEL_ID:"", META_ACCESS_TOKEN:""});
  const requests=[], sales=[];
  let row=null;
  t.mock.method(globalThis,"fetch",async (address,options={})=>{
    const url=new URL(address);
    const method=options.method||"GET";
    if(url.hostname==="oauth2.googleapis.com")return Response.json({access_token:"test"});
    if(url.hostname==="googleads.googleapis.com"){
      sales.push(JSON.parse(options.body).conversions[0]);
      return Response.json({results:[{}]});
    }
    assert.equal(url.hostname,"stub.supabase.co");
    if(!url.pathname.endsWith("/quote_requests"))return Response.json([]);
    if(method==="POST"){
      row={...JSON.parse(options.body),id:1414,meta_purchase_sent_at:"already-sent"};
      requests.push(row);
      return Response.json(row);
    }
    if(method==="PATCH"){
      Object.assign(row,JSON.parse(options.body));
      return Response.json(row);
    }
    return Response.json(row?[row]:[]);
  });
  const save=(await import("../api/save-quote.js")).default;
  const admin=(await import("../api/admin-sales.js")).default;
  const call=async(handler,body)=>{
    const res={setHeader(){},status(code){this.code=code;return this;},json(data){this.data=data;}};
    await handler({body,method:"POST",headers:{"x-admin-token":"test"}},res);
    assert.equal(res.code,200,JSON.stringify(res.data));
    return res.data;
  };
  const input={...form,marketing_consent:true};
  assert.equal((await call(save,input)).quote.id,1414);
  assert.ok((await call(save,input)).replayed);
  assert.equal(requests.length,1);
  assert.equal(row.gclid,"test-click");
  assert.equal(row.crm_shipping_fee,290);
  assert.equal(sales.length,0);
  const update={action:"update",id:1414,assigned_to:"manager",status:"confirmee"};
  await call(admin,update);
  assert.equal(sales.length,0);
  const sold={...update,status:"vendue",confirm_sale:true,sale_amount:7100};
  await call(admin,sold);
  await call(admin,sold);
  assert.equal(sales.length,1);
  assert.equal(sales[0].conversionValue,7100);
  assert.equal(sales[0].orderId,"quote-1414");
  assert.equal(sales[0].gclid,"test-click");
  row.marketing_consent=false;
  row.google_offline_conversion_sent_at=null;
  await call(admin,sold);
  assert.equal(sales.length,1);
});
