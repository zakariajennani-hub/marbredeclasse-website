import test from "node:test";
import assert from "node:assert/strict";
process.env.SUPABASE_URL = "https://qa.example.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "qa-secret";
process.env.WHATSAPP_PHONE_NUMBER_ID = "1234";
process.env.WHATSAPP_ACCESS_TOKEN = "qa-token";
process.env.WHATSAPP_PRODUCT_MEDIA_JSON = JSON.stringify({
  andromeda: [{ type: "image", approved: true, url: "https://www.marbredeclasse.com/images/chairs/andromeda/gallery/1.jpeg" }]
});
const { default: handler } = await import("../api/whatsapp.js");
const quote = {
  id: 104, phone: "0661830871", client_name: "Client QA", city: "الرباط",
  product_name: "Chaise Andromeda", product_category: "Chaise",
  total_price: 678, status: "new", address: "", order_data: {
    orderType: "chair", productId: "andromeda", productName: "Chaise Andromeda",
    quantity: 1, unitPrice: 678, total: 678, color: "Beige",
    sourcePage: "/chaises/andromeda"
  }
};
test("Order webhook sends the accurate summary followed by approved product media", async () => {
  const calls = [];
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, opts={}) => {
    const target = String(url);
    if (target.startsWith("https://graph.facebook.com")) {
      calls.push(JSON.parse(opts.body));
      return new Response(JSON.stringify({ messages: [{ id: "wamid.qa" }] }), { status: 200 });
    }
    if (target.includes("/quote_requests")) return new Response(JSON.stringify([quote]), {
      status: 200, headers: { "content-type": "application/json" }
    });
    if (target.includes("/rest/v1/")) return new Response("[]", {
      status: 200, headers: { "content-type": "application/json" }
    });
    throw new Error("Unmocked outbound request: " + target);
  };
  const res = {
    code: 200, data: null, status(n) { this.code = n; return this; },
    json(value) { this.data = value; return this; }, send(value) { this.data = value; return this; }
  };
  const req = {
    method: "POST",
    body: { entry: [{ changes: [{ value: {
      messages: [{ id: "wamid.test", from: "212661830871", type: "text", text: { body: "DEMANDE DE DEVIS Référence demande : #104" } }],
      contacts: [{ profile: { name: "Client QA" } }]
    } }] }] }
  };
  try {
    await handler(req, res);
    assert.equal(res.code, 200);
    assert.equal(res.data?.ok, true);
    assert.equal(calls.length, 4);
    assert.equal(calls[0].type, "text");
    assert.match(calls[0].text.body, /#104/);
    assert.match(calls[0].text.body, /678 DH/);
    assert.match(calls[0].text.body, /Virement instantané/);
    assert.equal(calls[1].type, "image");
    assert.match(calls[1].image.link, /andromeda-chair-20261214\.jpg/);
    assert.equal(calls[2].type, "image");
    assert.equal(calls[3].type, "video");
    assert.match(calls[3].video.link, /table-6chairs-20261214\.mp4/);
  } finally { globalThis.fetch = previous; }
});
