import test from "node:test";
import assert from "node:assert/strict";
import {calculateQuote,buildSurMesureOrder,newPiece,MATERIALS,FINISHES} from "../lib/surMesure.js";
import buildWhatsAppMessage from "../src/utils/buildWhatsAppMessage.js";

const p = (patch = {}) => ({...newPiece(1), length:200,width:60,quantity:2,...patch});
test("all three materials cost 989/m² and plain rectangle", () => {
  for (const m of MATERIALS) {
    const o = buildSurMesureOrder(m.id,[p()],false);
    assert.equal(o.totalSurface,2.4);
    assert.equal(o.total,2373.6);
    assert.equal(o.pricePerM2,989);
  }
});
test("all profiles: selected long and short edge, quantity and installation", () => {
  for(const f of FINISHES) {
    const c=calculateQuote([p({finishEnabled:true,finishType:f.id,edges:["top","right"]})],true);
    assert.equal(c.finishingLength,5.2);
    assert.equal(c.finishingTotal,5.2*f.price);
    assert.equal(c.installationTotal,1920);
    assert.equal(c.totalPrice,Math.round((2373.6+5.2*f.price+1920)*100)/100);
    assert.equal(c.valid,true);
  }
});
test("multiple pieces, short/long sides, cutouts excluded but retained, disabled options excluded",()=>{
  const a=p({finishEnabled:true,finishType:"45",edges:["top","bottom"],cutoutsEnabled:true,cutouts:[{type:"sink",x:20,y:30},{type:"faucet",x:20,y:10}]});
  const b=p({length:100,width:50,quantity:1,finishEnabled:false,edges:["left"],cutoutsEnabled:false,cutouts:[{type:"hob",x:70,y:30}]});
  const o=buildSurMesureOrder("white",[a,b],false);
  assert.equal(o.finishingLength,8);
  assert.equal(o.total,3268.1);
  assert.equal(o.cutoutCount,4);
  assert.equal(o.cutoutPricing,"sur_devis");
  assert.equal(o.pieces[0].cutouts[1].y,10);
  assert.equal(o.pieces[1].cutouts.length,0);
  const msg=buildWhatsAppMessage({order:o,client:{},quoteId:"test"});
  assert.match(msg,/Finition 45°/);
  assert.match(msg,/20% depuis gauche, 30% depuis haut/);
  assert.match(msg,/tarif sur devis/);
});
test("invalid dimensions, fractional quantities, duplicate edge, invalid position and incomplete activated options",()=>{
  for(const patch of [{length:""},{width:-1},{quantity:1.5},{finishEnabled:true,edges:[]},{finishEnabled:true,edges:["top","top"]},{cutoutsEnabled:true,cutouts:[]},{cutoutsEnabled:true,cutouts:[{type:"sink",x:101,y:10}]}]){
    assert.equal(buildSurMesureOrder("white",[p(patch)],false),null);
  }
  assert.equal(buildSurMesureOrder("unavailable",[p()],false),null);
});
test("serialized orders recompute without using their submitted prices",()=>{
  const original=buildSurMesureOrder("galaxy-granite",[p({finishEnabled:true,finishType:"normal",edges:["left"]})],true);
  const tampered={...original,pieces:original.pieces.map(x=>({...x,finishingTotal:0,totalPrice:1})),total:1};
  const rebuilt=buildSurMesureOrder(tampered.productId,tampered.pieces,tampered.installation);
  assert.deepEqual(rebuilt,original);
});
