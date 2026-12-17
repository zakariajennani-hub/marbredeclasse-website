import {crmDb as db,getCrmActor} from "./_crmSecurity.js";
import {parseShopOrder} from "./telegram-shop-webhook.js";
import {offerPageUrl} from "../lib/telegramOfferMedia.js";

const GROUP="marbredeclasseshop Group";
const MAX_MESSAGES=35;
const compact=(s,n=240)=>String(s||"").replace(/[<>]/g,"").trim().slice(0,n);
const parseText=raw=>{
  if(typeof raw==="string")return raw;
  if(!Array.isArray(raw))return "";
  return raw.map(part=>typeof part==="string"?part:typeof part?.text==="string"?part.text:"").join("");
};
const dateOf=message=>{
  const raw=message?.date;
  const dt=typeof raw==="string"?new Date(raw):new Date(NaN);
  return Number.isFinite(dt.getTime())&&dt.getTime()>Date.parse("2019-01-01")&&dt.getTime()<Date.now()+86400000?dt.toISOString():null;
};
export default async function handler(req,res){
  res.setHeader("Cache-Control","no-store");
  if(req.method!=="POST")return res.status(405).json({success:false,message:"Méthode non autorisée"});
  const actor=await getCrmActor(req);
  if(actor?.role!=="manager")return res.status(403).json({success:false,message:"Réservé au directeur"});
  const {group,messages}=req.body||{};
  if(group!==GROUP||!Array.isArray(messages)||!messages.length||messages.length>MAX_MESSAGES)
    return res.status(400).json({success:false,message:"Fichier ou lot Telegram invalide"});
  const {data:config,error:configError}=await db.from("telegram_crm_settings").select("chat_id").eq("id",1).single();
  if(configError||!config?.chat_id)return res.status(503).json({success:false,message:"Groupe Telegram non configuré"});
  const chatId=String(config.chat_id);
  const stats={examined:0,imported:0,duplicates:0,not_orders:0,invalid:0,errors:0};
  const importedIds=[];
  for(const message of messages){
    stats.examined++;
    const messageId=Number(message?.id);
    if(!Number.isSafeInteger(messageId)||messageId<=0){stats.invalid++;continue;}
    const parsed=parseShopOrder(parseText(message?.text));
    if(!parsed){stats.not_orders++;continue;}
    try{
      const {data:claim,error:claimError}=await db.from("telegram_crm_imports")
        .upsert({chat_id:chatId,message_id:messageId,status:"processing",reason:null},
          {onConflict:"chat_id,message_id",ignoreDuplicates:true}).select("id").maybeSingle();
      if(claimError)throw claimError;
      if(!claim){stats.duplicates++;continue;}
      const extras=[
        "Import d'archive Telegram (marbredeclasse.shop)",
        parsed.offer?"Offre : "+parsed.offer:null,
        parsed.reference?"Référence : "+parsed.reference:null,
        parsed.page?"Page : "+parsed.page:null,
        parsed.language?"Langue : "+parsed.language:null,
        parsed.shipping!==null?"Frais de livraison annoncés : "+parsed.shipping+" DH":null,
        parsed.source?"Source publicitaire : "+parsed.source:null,
        parsed.support?"Support : "+parsed.support:null,
        parsed.campaign?"Campagne : "+parsed.campaign:null,
        parsed.ad?"Annonce : "+parsed.ad:null,
        "Telegram message : "+chatId+"/"+messageId
      ].filter(Boolean).join("\n");
      const receivedAt=dateOf(message);
      const payload={
        name:parsed.name,client_name:parsed.name,phone:parsed.phone,
        city:parsed.city,product_name:parsed.product_name,total_price:parsed.total_price,
        crm_shipping_fee:parsed.shipping,crm_offer_number:parsed.offer||null,
        crm_offer_reference:parsed.reference||null,
        crm_product_page_url:offerPageUrl(parsed.offer),
        crm_language:parsed.language||null,
        crm_ad_source:parsed.source||null,crm_ad_support:parsed.support||null,
        crm_ad_campaign:parsed.campaign||null,crm_ad_id:parsed.ad||null,
        crm_status:"nouveau",status:"new",crm_source:"telegram",
        crm_source_detail:"marbredeclasse.shop / Telegram archive",
        description:extras,crm_note:extras,crm_created_by:"telegram_shop_archive",
        marketing_consent:false,
        ...(receivedAt?{created_at:receivedAt}:{})
      };
      // Database BEFORE INSERT trigger automatically assigns all unallocated orders to FARIDA.
      const {data:quote,error:insertError}=await db.from("quote_requests").insert(payload).select("id").single();
      if(insertError){
        await db.from("telegram_crm_imports").update({status:"error",reason:compact(insertError.message,200)}).eq("id",claim.id);
        stats.errors++;
        continue;
      }
      await db.from("telegram_crm_imports").update({status:"imported",quote_id:quote.id,reason:null}).eq("id",claim.id);
      importedIds.push(quote.id);stats.imported++;
    }catch(error){
      console.error("TELEGRAM ARCHIVE IMPORT",String(error?.message||error).slice(0,180));
      stats.errors++;
    }
  }
  return res.status(200).json({success:true,stats,importedIds});
}
