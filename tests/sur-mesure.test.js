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
test("multiple pieces, short/long sides, cutouts priced, disabled options excluded",()=>{
  const a=p({finishEnabled:true,finishType:"45",edges:["top","bottom"],cutoutsEnabled:true,cutouts:[{type:"sink",x:20,y:30},{type:"faucet",x:20,y:10}]});
  const b=p({length:100,width:50,quantity:1,finishEnabled:false,edges:["left"],cutoutsEnabled:false,cutouts:[{type:"hob",x:70,y:30}]});
  const o=buildSurMesureOrder("white",[a,b],false);
  assert.equal(o.finishingLength,8);
  assert.equal(o.total,3828.1);
  assert.equal(o.cutoutCount,4);
  assert.equal(o.cutoutPricing,"per_opening");
  assert.equal(o.pieces[0].cutouts[1].y,10);
  assert.equal(o.pieces[1].cutouts.length,0);
  const msg=buildWhatsAppMessage({order:o,client:{},quoteId:"test"});
  assert.match(msg,/Finition 45°/);
  assert.match(msg,/40 cm depuis gauche, 18 cm depuis haut/);
  assert.match(msg,/4 · 560 DH/);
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

test("three cutout types per copy, installation on combined gross area, ignore submitted rates", () => {
  const cuts = ["sink","hob","faucet"].map(type => ({type,x:50,y:30,price:1}));
  const pieces = [p({cutoutsEnabled:true,cutouts:cuts}),p({length:100,width:50,quantity:1})];
  const order = buildSurMesureOrder("white",pieces,true);
  assert.equal(order.cutoutTotal,960);
  assert.equal(order.installationTotal,2320);
  assert.equal(order.total,6148.1);
  assert.equal(calculateQuote(pieces,false).totalPrice,3828.1);
  assert.deepEqual(buildSurMesureOrder("white",order.pieces,true),order);
});

test("centimeter rulers include all regular intervals and both endpoints", async () => {
  const {rulerTicks} = await import("../lib/surMesure.js");
  assert.deepEqual(rulerTicks(100,10),[0,10,20,30,40,50,60,70,80,90,100]);
  assert.deepEqual(rulerTicks(60,8),[0,10,20,30,40,50,60]);
  const ticks=rulerTicks(123,10);
  assert.equal(ticks.at(-1),123);
  assert.ok(ticks.every((v,i)=>i===0||v>ticks[i-1]));
  assert.deepEqual(rulerTicks(""),[]);
});

test("resizing and dragging fit actual cutout geometry, conserve price, and preserve exact dimensions in saved order and message", async () => {
  const {fitCutout} = await import("../lib/surMesure.js");
  const a=fitCutout({type:"sink",x:95,y:80,lengthCm:45,widthCm:35},100,60);
  assert.equal(a.lengthCm,45);
  assert.equal(a.widthCm,35);
  assert.equal(a.x,77.5);
  assert.ok(Math.abs(a.y-70.833333333)<1e-8);
  const b=fitCutout({...a,lengthCm:30,widthCm:20},100,60);
  assert.equal(b.lengthCm,30);
  assert.equal(b.widthCm,20);
  const o=buildSurMesureOrder("galaxy-granite",[p({length:100,width:60,cutoutsEnabled:true,cutouts:[b]})],true);
  assert.ok(o);
  assert.equal(o.cutoutTotal,400);
  assert.equal(o.pieces[0].cutouts[0].lengthCm,30);
  assert.equal(o.pieces[0].cutouts[0].widthCm,20);
  assert.deepEqual(buildSurMesureOrder(o.productId,o.pieces,o.installation),o);
  assert.match(buildWhatsAppMessage({order:o,client:{},quoteId:"test"}),/30 × 20 cm/);
  assert.equal(buildSurMesureOrder("white",[p({length:100,width:60,cutoutsEnabled:true,cutouts:[{...b,x:99}]})],false),null);
  const f=fitCutout({type:"faucet",x:50,y:50,lengthCm:4,widthCm:4},100,60);
  const fo=buildSurMesureOrder("white",[p({length:100,width:60,cutoutsEnabled:true,cutouts:[f]})],false);
  assert.match(buildWhatsAppMessage({order:fo,client:{},quoteId:"test"}),/Ø 4 cm/);
});

test("precision ruler labels each centimeter and exact fractional endpoint",async()=>{
  const {centimeterTicks}=await import("../lib/surMesure.js");
  assert.deepEqual(centimeterTicks(4.5),[0,1,2,3,4,4.5]);
  assert.equal(centimeterTicks(100).length,101);
  assert.equal(centimeterTicks(60)[45],45);
  assert.deepEqual(centimeterTicks(""),[]);
});
test("only three current finish options; legacy requests remain readable",async()=>{
  const {getFinish}=await import("../lib/surMesure.js");
  assert.deepEqual(FINISHES.map(f=>[f.id,f.price]),[["normal",30],["rounded",40],["45",50]]);
  assert.equal(getFinish("recessed").price,50);
});


test("new edge labels preserve IDs, quantities and prices", async()=>{
  const {EDGES}=await import("../lib/surMesure.js");
  assert.deepEqual(EDGES.map(e=>[e.id,e.name]),[["top","Derrière"],["right","Droite"],["bottom","En face"],["left","Gauche"]]);
  const order=buildSurMesureOrder("white",[p({finishEnabled:true,finishType:"normal",edges:["top","bottom"]})],false);
  assert.equal(order.finishingLength,8);
  assert.equal(order.finishingTotal,240);
  const msg=buildWhatsAppMessage({order,client:{},quoteId:"test"});
  assert.match(msg,/Derrière/);
  assert.match(msg,/En face/);
});
