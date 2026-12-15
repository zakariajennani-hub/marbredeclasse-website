import {crmDb as db,normalizePhone} from "./_crmSecurity.js";
import {queueCrmPush} from "../lib/crmPush.js";
import crypto from "node:crypto";
import {telegramWebhookSecret,SHOP_BOT_USERNAME} from "../lib/telegramCrmConfig.js";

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
function parseShopOrder(input){
  const text=String(input||"").slice(0,MAX_BODY);
  if(!/Nouvelle demande\s*[—–-]\s*Marbre de Classe/i.test(text))return null;
  const name=clean(field(text,["Nom"]),150);
  const number=normalizePhone(field(text,["T[ée]l[ée]phone"]));
  const product=clean(field(text,["Produit"]),240);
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
    const msg=req.body?.message||req.body?.channel_post;
    const {data:settings,error:configError}=await db.from("telegram_crm_settings").select("chat_id").eq("id",1).maybeSingle();
    if(configError)throw configError;
    if(!settings||!msg||String(msg.chat?.id)!==String(settings.chat_id))return respond(res);
    const sender=String(msg.from?.username||"").toLowerCase();
    // Reject human or unrelated bot posts. In this group, only the named shop bot sends orders.
    if(!msg.from?.is_bot||sender!==SHOP_BOT_USERNAME)return respond(res);
    const messageId=Number(msg.message_id);
    if(!Number.isSafeInteger(messageId))return respond(res);
    const parsed=parseShopOrder(msg.text||msg.caption||"");
    const chatId=String(msg.chat.id);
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
    const payload={
      name:parsed.name,client_name:parsed.name,phone:parsed.phone,city:parsed.city,
      product_name:parsed.product_name,total_price:parsed.total_price,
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
