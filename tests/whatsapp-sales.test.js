import test from "node:test";
import assert from "node:assert/strict";
process.env.SUPABASE_URL = process.env.SUPABASE_URL || "https://example.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "test-secret";
const { formatOrderSummary, approvedProductMedia, productPageUrl, requestedSummary, requestedMedia } = await import("../lib/whatsappSales.js");
const chair = {
  id: 104, product_name: "Chaise Andromeda", total_price: 678,
  city: "الرباط", address: "", order_data: {
    orderType: "chair", productId: "andromeda", productName: "Chaise Andromeda",
    quantity: 1, unitPrice: 678, total: 678, color: "Beige",
    sourcePage: "/chaises/andromeda"
  }
};
test("Rabat chair delivery rate is 290 and total is 968 DH",()=>{
  const text=formatOrderSummary(chair);
  assert.match(text, /#104/);
  assert.match(text, /Andromeda/);
  assert.match(text, /678 DH/);
  assert.match(text, /Beige/);
  assert.match(text, /توصيل/);
  assert.match(text, /290 DH/);
  assert.match(text, /968 DH/);
  assert.match(text, /050810025010753788200158/);
  assert.match(text, /MARBRE DE CLASSE/);
  assert.match(text, /بعد ما توصلك السلعة/);
});
test("Floor delivery pricing is scoped only to floor products",()=>{
  const quote={...chair,id:105,order_data:{orderType:"standard-floor",mode:"Sol / formats standards",services:{delivery:true,deliveryPrice:250},totals:{finalTotal:2900}}};
  assert.match(formatOrderSummary(quote),/250 DH/);
  assert.match(formatOrderSummary(chair), /290 DH/);
});
test("Media catalog does not send unapproved images or fake videos",()=>{
  process.env.WHATSAPP_PRODUCT_MEDIA_JSON=JSON.stringify({
    andromeda:[
      {type:"image",url:"https://www.marbredeclasse.com/images/chairs/andromeda/gallery/1.jpeg",approved:false},
      {type:"video",url:"https://malicious.test/video.mp4",approved:true},
      {type:"image",url:"https://www.marbredeclasse.com/images/chairs/andromeda/gallery/2.jpeg",approved:true}
    ]
  });
  const result=approvedProductMedia(chair.order_data);
  assert.equal(result.length, 3);
  assert.equal(result[0].type, "image");
  assert.ok(result.some(x => x.type === "video"));
  assert.ok(result.every(x => x.url.includes("marbredeclasse") && x.approved));
  assert.ok(!result.some(x => x.url.includes("malicious.test")));
});
test("Detect order messages and media requests",()=>{
  assert.equal(requestedSummary("Référence demande : #104"),true);
  assert.equal(requestedMedia("بغيت فيديو ديال الكرسي"),true);
  assert.equal(productPageUrl(chair.order_data),"https://www.marbredeclasse.com/chaises/andromeda");
});


test("Casablanca table delivery 490, north 790 and remaining cities 950", () => {
  const table = { ...chair, total_price: 6999, product_name:"Table en travertin", order_data:{orderType:"fabricated-table", mesure:"160×90", chaises:6} };
  assert.match(formatOrderSummary({...table,city:"الدار البيضاء"}),/490 DH/);
  assert.match(formatOrderSummary({...table,city:"الدار البيضاء"}),/7\s?489 DH/);
  assert.match(formatOrderSummary({...table,city:"طنجة"}),/790 DH/);
  assert.match(formatOrderSummary({...table,city:"تطوان"}),/790 DH/);
  assert.match(formatOrderSummary({...table,city:"مراكش"}),/950 DH/);
});

test("Merchant-provided dining table has two real photos and a video", () => {
  const product = { productId: "table-salle-a-manger-sur-mesure" };
  const assets = approvedProductMedia(product);
  assert.equal(assets.filter(x => x.type === "image").length,2);
  assert.equal(assets.filter(x => x.type === "video").length,1);
});
