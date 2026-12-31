import {crmDb as db,normalizePhone} from "./_crmSecurity.js";
import {queueCrmPush} from "../lib/crmPush.js";
import crypto from "node:crypto";
import {telegramWebhookSecret,SHOP_BOT_USERNAME} from "../lib/telegramCrmConfig.js";
import {resolveOfferImage,offerPageUrl} from "../lib/telegramOfferMedia.js";

const MAX_BODY=12000;
const field=(text,keys)=>{
  for(const key of keys){
    const re=new RegExp("^\\s*"+key+"\\s*:\\s*(.*?)\\s*$","im");
    const match=text.match(re);
    if(match)return match[1].trim();
  }
  return "";
};
const clean=(value,n=240)=>String(value||"").replace(/[<>]/g,"").trim().slice(0,n);
const getMoney=value=>{
  const n=Number(String(value||"").replace(/\bDH\b/gi,"").replace(/[\s\u00a0\u202f,]/g,""));
  return Number.isFinite(n)&&n>=0&&n<=100000000?n:null;
};
export function parseShopOrder(input){
  const text=String(input||"").slice(0,MAX_BODY);
  if(!/Nouvelle demande\s*[—–-]\s*Marbre de Classe/i.test(text))return null;
  const name=clean(field(text,["Nom"]),150);
  const number=normalizePhone(field(text,["T[ée]l[ée]phone"]));
  // Product descriptions may wrap onto multiple lines before "Prix :".
  const productBlock=text.match(/^\s*Produit\s*:\s*([\s\S]*?)(?=^\s*Prix\s*:|$)/im);
  const product=clean(productBlock?productBlock[1].replace(/\s+/g," "):field(text,["Produit"]),240);
  if(!name||!/^212\d{9}$/.test(number)||!product)return null;
  const rawRegion=clean(field(text,["R[ée]gion de livraison"]),120);
  const city=rawRegion.replace(/^R[ée]gion de\s+/i,"").trim();
  return {
    name,phone:number,product_name:product,
    city:city||null,total_price:getMoney(field(text,["Prix"])),
    offer:clean(field(text,["Offre"]),40),reference:clean(field(text,["R[ée]f[ée]rence"]),240),
    page:clean(field(text,["Page"]),300),language:clean(field(text,["Langue"]),30),
    shipping:getMoney(field(text,["Frais de livraison"])),
    campaign:clean(field(text,["Campagne"]),100),
    ad:clean(field(text,["Annonce"]),100),
    source:clean(field(text,["Source"]),30),
    support:clean(field(text,["Support"]),30)
  };
}
const respond=(res,status=200)=>res.status(status).json({ok:true});
export default async function handler(req,res){
  res.setHeader("Cache-Control","no-store");
  if(req.method!=="POST")return res.status(405).json({ok:false});
  let secret;
  try {secret=telegramWebhookSecret();} catch{return res.status(503).json({ok:false});}
  const received=req.headers["x-telegram-bot-api-secret-token"];
  if(typeof received!=="string"||received.length!==secret.length||
    !crypto.timingSafeEqual(Buffer.from(received),Buffer.from(secret)))return res.status(401).json({ok:false});
  try{
    const update=req.body||{};
    const msg=update.message||update.channel_post||update.edited_message||update.edited_channel_post;
    const sender=String(msg?.from?.username||msg?.sender_chat?.username||"").toLowerCase();
    const updateKind=update.message?"message":update.channel_post?"channel_post":update.edited_message?"edited_message":update.edited_channel_post?"edited_channel_post":"other";
    const diag=async decision=>{
      const {error}=await db.from("telegram_crm_webhook_diagnostics").insert({
        update_id:Number.isSafeInteger(Number(update.update_id))?Number(update.update_id):null,
        chat_id:msg?.chat?.id==null?null:String(msg.chat.id),
        message_id:Number.isSafeInteger(Number(msg?.message_id))?Number(msg.message_id):null,
        sender_username:sender.slice(0,100)||null,
        sender_is_bot:msg?.from?.is_bot===true,update_kind:updateKind,decision
      });
      if(error)console.error("TELEGRAM WEBHOOK DIAG",error.code);
    };
    const {data:settings,error:configError}=await db.from("telegram_crm_settings").select("chat_id").eq("id",1).maybeSingle();
    if(configError)throw configError;
    if(!msg){await diag("no_message");return respond(res);}
    if(!settings||String(msg.chat?.id)!==String(settings.chat_id)){await diag("other_chat");return respond(res);}
    if(sender!==SHOP_BOT_USERNAME){await diag("other_sender");return respond(res);}
    if(!msg.from?.is_bot && !msg.sender_chat){await diag("not_bot_sender");return respond(res);}
    const messageId=Number(msg.message_id);
    if(!Number.isSafeInteger(messageId)){await diag("invalid_message_id");return respond(res);}
    const parsed=parseShopOrder(msg.text||msg.caption||"");
    const chatId=String(msg.chat.id);
    await diag(parsed?"matched_order":"unrecognized_order_format");
    const {data:claim,error:claimError}=await db.from("telegram_crm_imports")
      .upsert({chat_id:chatId,message_id:messageId,status:parsed?"processing":"ignored",reason:parsed?null:"unrecognized format"},
        {onConflict:"chat_id,message_id",ignoreDuplicates:true}).select("id,status,quote_id").maybeSingle();
    if(claimError)throw claimError;
    if(!claim||!parsed)return respond(res);
    const metadata=[
      "Import automatique depuis Telegram (marbredeclasse.shop)",
      parsed.offer?"Offre : "+parsed.offer:null,
      parsed.reference?"Référence : "+parsed.reference:null,
      parsed.page?"Page : "+parsed.page:null,
      parsed.language?"Langue : "+parsed.language:null,
      parsed.shipping!=null?"Frais de livraison annoncés : "+parsed.shipping+" DH":null,
      parsed.source?"Source publicitaire : "+parsed.source:null,
      parsed.support?"Support : "+parsed.support:null,
      parsed.campaign?"Campagne : "+parsed.campaign:null,
      parsed.ad?"Annonce : "+parsed.ad:null,
      "Telegram message : "+chatId+"/"+messageId
    ].filter(Boolean).join("\n");
    const photo=await resolveOfferImage(parsed.offer);
    const payload={
      name:parsed.name,client_name:parsed.name,phone:parsed.phone,city:parsed.city,
      product_name:parsed.product_name,total_price:parsed.total_price,
      crm_shipping_fee:parsed.shipping,crm_offer_number:parsed.offer||null,
      crm_offer_reference:parsed.reference||null,crm_product_page_url:offerPageUrl(parsed.offer),
      crm_product_image_url:photo,crm_language:parsed.language||null,
      crm_ad_source:parsed.source||null,crm_ad_support:parsed.support||null,
      crm_ad_campaign:parsed.campaign||null,crm_ad_id:parsed.ad||null,
      crm_status:"nouveau",status:"new",crm_source:"telegram",
      crm_source_detail:"marbredeclasse.shop / Telegram",
      description:metadata,crm_note:metadata,
      assigned_to:null,crm_assigned_at:null,crm_created_by:"telegram_shop",
      marketing_consent:false
    };
    const {data:quote,error:quoteError}=await db.from("quote_requests").insert(payload).select("id").single();
    if(quoteError){
      await db.from("telegram_crm_imports").update({status:"error",reason:String(quoteError.message).slice(0,200)}).eq("id",claim.id);
      throw quoteError;
    }
    await db.from("telegram_crm_imports").update({status:"imported",quote_id:quote.id}).eq("id",claim.id);
    try{
      await queueCrmPush("manager","new:telegram:"+chatId+":"+messageId,"📥 Nouvelle commande Telegram",
        "Commande N°"+quote.id+" · "+parsed.name+" · "+parsed.product_name,"/admin/sales");
    }catch(err){console.error("TELEGRAM CRM PUSH",err);}
    return respond(res);
  }catch(err){console.error("TELEGRAM SHOP INGEST",err);return res.status(500).json({ok:false});}
}
