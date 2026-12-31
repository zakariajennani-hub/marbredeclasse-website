import { getCrmActor,crmDb as db,STAFF_SLOTS,CRM_STATUS,REJECTION_REASONS,LEAD_SOURCES,normalizePhone,validPhone,validDay,managerOrOwner,cleanText } from "./_crmSecurity.js";
import { syncGoogleOfflineSale, googleOfflineSaleEligibility } from "../lib/googleOfflineConversion.js";
import { uploadMetaPurchase, uploadGoogleAdsOfflineConversion } from "./update-quote-sale.js";
import {queueCrmPush} from "../lib/crmPush.js";
import {classifySaleOrigin} from "../lib/crmSalesOrigin.js";
import {moroccoBusinessDay,moroccoDateOf,salesCycleForToday,saleCycleStart} from "../lib/crmSalesCycles.js";
import {resolveOfferImage,offerPageUrl} from "../lib/telegramOfferMedia.js";
import {enrichCrmAdNames} from "../lib/crmAdAttribution.js";
import {parseShopOrder} from "./telegram-shop-webhook.js";
import crypto from "node:crypto";
import { hashIdentifier } from "../lib/antiAbuse.js";
import { cleanCampaignLabels } from "../lib/internalAttribution.js";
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

const permittedOwner = value=>value===null||value==="manager"||STAFF_SLOTS.includes(value);
const moneyOk = value=>Number.isFinite(Number(value))&&Number(value)>0&&Number(value)<=100000000;
const timezoneDay = () => new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Casablanca",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const bad=(res,message,status=400)=>res.status(status).json({success:false,message});
const idOk=v=>Number.isSafeInteger(Number(v))&&Number(v)>0;
async function trackedPurchase(quote,amount) {
  if(quote.meta_purchase_sent_at)return {meta:"deja_envoye"};
  if(quote.marketing_consent!==true)return {meta:"sans_consentement"};
  if(quote.crm_created_by || quote.crm_source!=="site")return {meta:"origine_manuelle"};
  const {data:claim,error:lockError}=await db.from("quote_requests").update({crm_meta_processing_at:new Date().toISOString()})
    .eq("id",quote.id).is("meta_purchase_sent_at",null).is("crm_meta_processing_at",null).select("id").maybeSingle();
  if(lockError)throw lockError;
  if(!claim)return {meta:"en_cours"};
  let accepted=false;
  try {
    const sent=await uploadMetaPurchase({quote:{...quote,sale_amount:amount,sale_date:quote.sale_date||new Date().toISOString()},saleAmount:amount});
    if(Number(sent.response?.events_received||0)<1)throw Error("Meta n'a confirmé aucun événement");
    accepted=true;
    const {error}=await db.from("quote_requests").update({meta_purchase_sent_at:new Date().toISOString(),crm_meta_processing_at:null}).eq("id",quote.id);
    if(error)throw error;
    return {meta:"envoye"};
  } catch(e) {
    console.error("CRM PURCHASE DELIVERY",e);
    if(!accepted)await db.from("quote_requests").update({crm_meta_processing_at:null}).eq("id",quote.id);
    return {meta:"erreur",metaWarning:accepted?"Meta a accepté la conversion mais son archivage a échoué. Contactez l'administrateur avant tout renvoi.":"Vente enregistrée, envoi Meta non confirmé."};
  }
}
function safeQuote(q) {
  const internal=cleanCampaignLabels(q.order_data?.internalCampaign);
  const internalPlatform=/^(meta|meta_ads|facebook|facebook_ads|fb|instagram|instagram_ads|ig)$/.test(internal.utm_source||"")?"meta":
    /^(google|google_ads|googleads|gads|adwords|youtube)$/.test(internal.utm_source||"")?"google":null;
  return {id:q.id,name:q.client_name||q.name,phone:q.phone,city:q.city||q.area,product_name:q.product_name,
    total_price:q.total_price,crm_source:q.crm_source||"site",crm_source_detail:q.crm_source_detail,crm_sale_origin:q.crm_sale_origin||null,
    crm_sales_cycle_start:q.crm_sales_cycle_start||null,crm_historical_sale:q.crm_historical_sale===true,
    crm_status:q.crm_status||"nouveau",status:q.status,assigned_to:q.assigned_to,
    contact_consent:q.contact_consent===true,crm_do_not_contact:q.crm_do_not_contact===true,
    whatsapp_confirmation_sent_at:q.whatsapp_confirmation_sent_at||null,
    whatsapp_confirmed_at:q.whatsapp_confirmed_at||null,
    whatsapp_confirmation_error:q.whatsapp_confirmation_error||null,
    crm_follow_up_date:q.crm_follow_up_date,crm_rejection_reason:q.crm_rejection_reason,crm_rejection_other:q.crm_rejection_other,
    crm_note:q.crm_note,created_at:q.created_at,crm_assigned_at:q.crm_assigned_at,
    sale_amount:q.sale_amount,sale_date:q.sale_date,converted_to_sale:q.converted_to_sale,
    meta_purchase_sent_at:q.meta_purchase_sent_at,crm_status_updated_at:q.crm_status_updated_at,
    crm_product_image_path:q.crm_product_image_path||null,
    crm_product_image_url:q.crm_product_image_url||null,
    crm_shipping_fee:q.crm_shipping_fee,crm_offer_number:q.crm_offer_number,
    crm_offer_reference:q.crm_offer_reference,crm_product_page_url:q.crm_product_page_url,
    crm_language:q.crm_language,crm_ad_source:q.crm_ad_source,crm_ad_support:q.crm_ad_support,
    crm_ad_campaign:q.crm_ad_campaign,crm_ad_id:q.crm_ad_id,
    crm_ad_platform:q.crm_ad_platform||internalPlatform,
    crm_ad_name:q.crm_ad_name||null,crm_campaign_name:q.crm_campaign_name||null,
    crm_campaign_utm_label:q.crm_campaign_utm_label||internal.utm_campaign||null,
    marketing_consent:q.marketing_consent===true,
    meta_lead_confirmed:Boolean(q.meta_lead_sent_at),
    google_offline_confirmed:Boolean(q.google_offline_conversion_sent_at),
    google_offline_eligible:googleOfflineSaleEligibility(q,q.sale_amount)==="eligible",
    internal_campaign:Boolean(internal.utm_source),
    utm_source:q.utm_source||internal.utm_source||null,utm_medium:q.utm_medium||internal.utm_medium||null,
    utm_campaign:q.utm_campaign||internal.utm_campaign||null,
    has_google_click:Boolean(q.gclid||q.gbraid||q.wbraid),
    has_meta_click:Boolean(q.fbclid||q.fbc),
    landing_page:q.landing_page||null};
}
async function metrics(actor,from,to) {
  const {data:staff,error:sError}=await db.from("whatsapp_staff").select("slot,display_name,work_start_date,monthly_target,active");
  if(sError)throw sError;
  const {data:quotes,error:qError}=await db.from("quote_requests").select("id,assigned_to,status,converted_to_sale,sale_amount,sale_date,created_at,crm_assigned_at,crm_sales_cycle_start,crm_historical_sale").not("assigned_to","is",null).limit(10000);
  if(qError)throw qError;
  const {data:waSales,error:wError}=await db.from("whatsapp_conversations").select("wa_id,assigned_to,crm_status,sale_amount,crm_sold_at,related_quote_id,crm_assigned_at").not("assigned_to","is",null).limit(10000);
  if(wError)throw wError;
  const activeCycle=salesCycleForToday();
  const businessToday=moroccoBusinessDay();
  const allowed=actor.role==="manager"?STAFF_SLOTS:[actor.role];
  return allowed.map(slot=>{
    const settings=(staff||[]).find(x=>x.slot===slot);
    const monthStart=activeCycle.start;
    const start=settings?.work_start_date||monthStart;
    const goal=Number(settings?.monthly_target ?? 100000);
    const selectedFrom=from||monthStart;
    const selectedTo=to||businessToday;
    const periods=[{name:"monthly",from:monthStart,to:activeCycle.end},{name:"since_start",from:start,to:selectedTo},{name:"filtered",from:selectedFrom,to:selectedTo}];
    const totals={};
    for(const period of periods) {
      const matchDate=d=>d && moroccoDateOf(d)>=period.from && moroccoDateOf(d)<=period.to;
      const isCyclePeriod=period.from.slice(-3)==="-17"&&
        new Date(Date.UTC(Number(period.from.slice(0,4)),Number(period.from.slice(5,7)),16)).toISOString().slice(0,10)===period.to;
      const fromQuotes=(quotes||[]).filter(q=>q.assigned_to===slot&&q.converted_to_sale===true&&q.sale_amount!==null&&
        ((period.name==="monthly"||isCyclePeriod)?saleCycleStart(q)===period.from:matchDate(q.sale_date))
      ).reduce((a,q)=>a+Number(q.sale_amount||0),0);
      const fromChat=(waSales||[]).filter(q=>q.assigned_to===slot&&q.crm_status==="vendue"&&!q.related_quote_id&&matchDate(q.crm_sold_at)).reduce((a,q)=>a+Number(q.sale_amount||0),0);
      totals[period.name]=Math.round((fromQuotes+fromChat)*100)/100;
    }
    const assignedInPeriod=(quotes||[]).filter(q=>q.assigned_to===slot&&q.crm_assigned_at&&String(q.crm_assigned_at).slice(0,10)>=selectedFrom&&String(q.crm_assigned_at).slice(0,10)<=selectedTo).length
      +(waSales||[]).filter(q=>q.assigned_to===slot&&!q.related_quote_id&&q.crm_assigned_at&&String(q.crm_assigned_at).slice(0,10)>=selectedFrom&&String(q.crm_assigned_at).slice(0,10)<=selectedTo).length;
    return {slot,name:settings?.display_name||slot,work_start_date:settings?.work_start_date||null,monthly_target:goal,totals,assignedInPeriod,
      cycle_start:activeCycle.start,cycle_end:activeCycle.end,
      progress:goal>0?Math.round(totals.monthly/goal*100):null};
  });
}
export default async function handler(req,res) {
  res.setHeader("Cache-Control","no-store");
  if(!["GET","POST"].includes(req.method))return bad(res,"Méthode non autorisée",405);
  const actor=await getCrmActor(req);
  if(!actor)return bad(res,"Accès non autorisé",401);
  try {
    if(req.method==="GET") {
      const {id,from,to,action,date_basis:dateBasis}=req.query||{};
      if((from && !validDay(from))||(to && !validDay(to))||(from&&to&&from>to))return bad(res,"Période invalide");
      if(action==="metrics")return res.status(200).json({success:true,metrics:await metrics(actor,from,to)});
      if(action==="farida_progress") {
        if(actor.role!=="manager"&&actor.role!=="vendeuse_1")return bad(res,"Accès refusé",403);
        const currentCycle=salesCycleForToday();
        const selectedStart=from||currentCycle.start;
        const selectedEnd=to||currentCycle.end;
        const isCommercialCycle=selectedStart.slice(-3)==="-17"&&
          new Date(Date.UTC(Number(selectedStart.slice(0,4)),Number(selectedStart.slice(5,7)),16)).toISOString().slice(0,10)===selectedEnd;
        const cycle={start:selectedStart,end:selectedEnd};
        const {data:staff,error:staffError}=await db.from("whatsapp_staff").select("monthly_target,display_name")
          .eq("slot","vendeuse_1").single();
        if(staffError)throw staffError;
        const {data:quotes,error:salesError}=await db.from("quote_requests")
          .select("id,crm_sales_cycle_start,crm_historical_sale,sale_date,sale_amount,converted_to_sale,assigned_to,created_at")
          .eq("assigned_to","vendeuse_1").eq("converted_to_sale",true).limit(10000);
        if(salesError)throw salesError;
        const current=(quotes||[]).filter(q=>{
          if(q.sale_amount===null||Number(q.sale_amount)<=0)return false;
          if(isCommercialCycle)return saleCycleStart(q)===cycle.start;
          if(!q.sale_date)return false;
          const saleDay=moroccoDateOf(q.sale_date);
          return saleDay>=cycle.start&&saleDay<=cycle.end;
        });
        const revenue=Math.round(current.reduce((sum,q)=>sum+Number(q.sale_amount),0)*100)/100;
        const target=Number(staff.monthly_target||100000);
        const dailyTotals={};
        let undatedSalesCount=0;
        for(const q of current){
          // Preserve unknown transaction dates. Use the order receipt date only as a
          // visible timeline proxy when it falls inside the selected period; otherwise
          // group it on the final day, without writing a fabricated sale_date.
          let date=q.sale_date?moroccoDateOf(q.sale_date):null;
          if(!date){
            undatedSalesCount++;
            const received=q.created_at?moroccoDateOf(q.created_at):null;
            date=received&&received>=cycle.start&&received<=cycle.end?received:cycle.end;
          }
          dailyTotals[date]=(dailyTotals[date]||0)+Number(q.sale_amount);
        }
        const today=moroccoBusinessDay();
        const trend=[];
        let running=0;
        let cursor=new Date(cycle.start+"T12:00:00Z");
        const lastDay=cycle.end<today?cycle.end:today;
        for(let n=0;n<370;n++){
          const date=cursor.toISOString().slice(0,10);
          if(date>lastDay)break;
          running+=dailyTotals[date]||0;
          trend.push({date,amount:Math.round(running*100)/100});
          cursor=new Date(cursor.getTime()+86400000);
        }
        const {data:oldRecord,error:attestError}=await db.from("crm_sales_cycle_attestations")
          .select("period_start,period_end,target_amount,manager_attested_goal_met,verified_revenue_amount")
          .eq("staff_slot","vendeuse_1").eq("period_start","2026-11-17").maybeSingle();
        if(attestError)throw attestError;
        const historical=(quotes||[]).filter(q=>q.crm_historical_sale===true&&
          saleCycleStart(q)==="2026-11-17");
        return res.status(200).json({success:true,cycle,target,revenue,sales_count:current.length,
          percent:target>0?Math.round(revenue/target*10000)/100:0,
          remaining:Math.max(0,Math.round((target-revenue)*100)/100),
          daily:trend,undated_sales_count:undatedSalesCount,historical:{period_start:"2026-11-17",period_end:"2026-12-16",
            recorded_sales:historical.length,amounts_pending:historical.filter(q=>q.sale_amount===null).length,
            manager_attested_goal_met:Boolean(oldRecord?.manager_attested_goal_met),
            verified_revenue_amount:oldRecord?.verified_revenue_amount}});
      }
      if(action==="sales_channels") {
        const fromDay=from||"2000-01-01",toDay=to||timezoneDay();
        let sales=db.from("quote_requests").select(
          "id,crm_ad_source,crm_ad_campaign,crm_ad_id,crm_ad_support,utm_source,utm_medium,gclid,gbraid,wbraid,fbclid,fbc,converted_to_sale,sale_amount,sale_date,crm_sales_cycle_start,crm_historical_sale,crm_source,assigned_to"
        ).eq("converted_to_sale",true).not("sale_amount","is",null).limit(10000);
        if(actor.role!=="manager")sales=sales.eq("assigned_to",actor.role);
        const {data,error}=await sales;
        if(error)throw error;
        const isCycleRange=Boolean(from&&to)&&from.slice(-3)==="-17"&&
          new Date(Date.UTC(Number(from.slice(0,4)),Number(from.slice(5,7)),16)).toISOString().slice(0,10)===to;
        const selectedSales=(data||[]).filter(q=>{
          if(!from&&!to)return true;
          if(isCycleRange)return saleCycleStart(q)===from;
          if(!q.sale_date)return false;
          const saleDay=moroccoDateOf(q.sale_date);
          return saleDay>=fromDay&&saleDay<=toDay;
        });
        const summary={ad:{count:0,amount:0},organic:{count:0,amount:0},direct:{count:0,amount:0}};
        const directSources={showroom:{count:0,amount:0},recommandation:{count:0,amount:0},telephone:{count:0,amount:0},autre:{count:0,amount:0}};
        for(const q of selectedSales){
          const kind=classifySaleOrigin(q);
          summary[kind].count++;
          summary[kind].amount+=Number(q.sale_amount||0);
          if(kind==="direct"){
            const source=Object.hasOwn(directSources,q.crm_source)?q.crm_source:"autre";
            directSources[source].count++;
            directSources[source].amount+=Number(q.sale_amount||0);
          }
        }
        for(const val of Object.values(summary))val.amount=Math.round(val.amount*100)/100;
        for(const val of Object.values(directSources))val.amount=Math.round(val.amount*100)/100;
        return res.status(200).json({success:true,channels:summary,directSources,
          from:fromDay,to:toDay,totalSales:Object.values(summary).reduce((a,c)=>a+c.count,0),
          totalAmount:Math.round(Object.values(summary).reduce((a,c)=>a+c.amount,0)*100)/100});
      }
      if(action==="quick_find") {
        const input=String(req.query?.phone||"");
        if(!validPhone(input))return bad(res,"Numéro marocain invalide");
        const phone=normalizePhone(input);
        let lookup=db.from("quote_requests").select("*").eq("phone",phone)
          .order("created_at",{ascending:false}).limit(30);
        if(actor.role!=="manager")lookup=lookup.eq("assigned_to",actor.role);
        const {data,error}=await lookup;
        if(error)throw error;
        const labeled=await enrichCrmAdNames(db,data||[]);
        return res.status(200).json({success:true,orders:labeled.map(safeQuote)});
      }

      if(id) {
        if(!idOk(id))return bad(res,"Commande inconnue");
        const {data:q,error}=await db.from("quote_requests").select("*").eq("id",Number(id)).maybeSingle();
        if(error)throw error;
        if(!q||!managerOrOwner(actor,q.assigned_to))return bad(res,"Commande non autorisée",403);
        const {data:h,error:he}=await db.from("quote_crm_history").select("*").eq("quote_id",q.id).order("created_at",{ascending:false}).limit(40);
        if(he)throw he;
        let imageUrl=null;
        if(q.crm_source==="telegram"&&!q.crm_product_image_path&&!q.crm_product_image_url&&!q.crm_image_checked_at&&q.crm_offer_number){
          const remoteImage=await resolveOfferImage(q.crm_offer_number);
          const {error:photoSaveError}=await db.from("quote_requests").update({
            crm_product_image_url:remoteImage,crm_image_checked_at:new Date().toISOString()
          }).eq("id",q.id);
          if(photoSaveError)console.error("CRM PHOTO DISCOVERY",photoSaveError);
          else q.crm_product_image_url=remoteImage;
        }
        if(q.crm_product_image_path){
          const {data:img,error:imgError}=await db.storage.from("crm-product-images").createSignedUrl(q.crm_product_image_path,3600);
          if(imgError)console.error("CRM IMAGE SIGN",imgError);
          else imageUrl=img?.signedUrl||null;
        }
        const [labeled]=await enrichCrmAdNames(db,[q]);
        return res.status(200).json({success:true,quote:safeQuote(labeled),history:h||[],imageUrl});
      }
      let q=db.from("quote_requests").select("*").order("created_at",{ascending:false}).limit(1000);
      // All orders are explicitly attributed to FARIDA; enforce per-salesperson ownership.
      if(actor.role!=="manager")q=q.eq("assigned_to",actor.role);
      const dateColumn=dateBasis==="received"?"created_at":"crm_assigned_at";
      if(from)q=q.gte(dateColumn,from+"T00:00:00");
      if(to)q=q.lte(dateColumn,to+"T23:59:59.999");
      const {data,error}=await q;
      if(error)throw error;
      const enriched=await enrichCrmAdNames(db,data||[]);
      return res.status(200).json({success:true,orders:enriched.map(safeQuote)});
    }
    const {action,id}=req.body||{};
    if(action==="telegram_archive") {
      if(actor.role!=="manager")return bad(res,"Réservé au directeur",403);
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
      // Cross-check previously recovered Telegram Web orders (which lack original message IDs).
      // Prefer source identity by message ID, then a tight time+phone+product match.
      if(receivedAt){
        const t=Date.parse(receivedAt);
        const {data:existing,error:existingError}=await db.from("quote_requests")
          .select("id").eq("crm_source","telegram")
          .eq("phone",parsed.phone).eq("product_name",parsed.product_name)
          .gte("created_at",new Date(t-120000).toISOString())
          .lte("created_at",new Date(t+120000).toISOString())
          .limit(1).maybeSingle();
        if(existingError)throw existingError;
        if(existing){
          await db.from("telegram_crm_imports").update({status:"imported",quote_id:existing.id,reason:"already in CRM"}).eq("id",claim.id);
          stats.duplicates++;continue;
        }
      }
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
    if(action==="photo") {
      if(!idOk(id))return bad(res,"Commande inconnue");
      const {data:order,error:loadError}=await db.from("quote_requests")
        .select("id,assigned_to,crm_product_image_path").eq("id",Number(id)).maybeSingle();
      if(loadError)throw loadError;
      if(!order||!managerOrOwner(actor,order.assigned_to))return bad(res,"Accès refusé",403);
      const data=String(req.body?.image_data||"");
      if(data.length>3000000)return bad(res,"Image trop volumineuse");
      const match=/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(data);
      if(!match)return bad(res,"Photo JPG, PNG ou WEBP requise");
      const bytes=Buffer.from(match[2],"base64");
      if(!bytes.length||bytes.length>2*1024*1024)return bad(res,"Photo trop grande (2 Mo maximum)");
      const jpeg=bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
      const png=bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
      const webp=bytes.toString("ascii",0,4)==="RIFF"&&bytes.toString("ascii",8,12)==="WEBP";
      if(!((match[1]==="image/jpeg"&&jpeg)||(match[1]==="image/png"&&png)||(match[1]==="image/webp"&&webp)))
        return bad(res,"Format d'image invalide");
      const ext=match[1]==="image/jpeg"?"jpg":match[1]==="image/png"?"png":"webp";
      const photoPath="orders/"+crypto.randomUUID()+"."+ext;
      const {error:uploadError}=await db.storage.from("crm-product-images").upload(photoPath,bytes,{contentType:match[1],upsert:false});
      if(uploadError)throw uploadError;
      const {error:saveError}=await db.from("quote_requests").update({crm_product_image_path:photoPath})
        .eq("id",order.id);
      if(saveError){await db.storage.from("crm-product-images").remove([photoPath]);throw saveError;}
      if(order.crm_product_image_path)await db.storage.from("crm-product-images").remove([order.crm_product_image_path]);
      return res.status(200).json({success:true});
    }
    if(action==="direct_sale") {
      const input=req.body||{};
      const {name,phone,city,product_name,source,source_detail,note,amount,
        request_key:requestKey,confirm_separate_sale:confirmSeparateSale}=input;
      const directSources=["showroom","recommandation","telephone","autre"];
      if(!directSources.includes(source))return bad(res,"Source de vente directe invalide");
      if(!cleanText(name,150)||!validPhone(phone)||!cleanText(product_name,200))
        return bad(res,"Nom, téléphone et produit sont obligatoires");
      if(!moneyOk(amount))return bad(res,"Montant réel de la vente requis");
      const key=String(requestKey||"");
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key))
        return bad(res,"Identifiant de transaction invalide");
      const normalized=normalizePhone(phone);
      const {data:existingKey,error:keyErr}=await db.from("quote_requests").select("id").eq("crm_direct_sale_key",key).maybeSingle();
      if(keyErr)throw keyErr;
      if(existingKey)return res.status(200).json({success:true,id:existingKey.id,alreadyRecorded:true});
      const {data:previous,error:previousError}=await db.from("quote_requests")
        .select("id,product_name,crm_status,converted_to_sale,created_at,sale_amount")
        .eq("phone",normalized).order("created_at",{ascending:false}).limit(20);
      if(previousError)throw previousError;
      if(previous?.length&&!confirmSeparateSale)
        return res.status(409).json({success:false,message:
          "Ce numéro possède déjà des commandes : choisissez une commande existante ou confirmez une nouvelle vente distincte.",
          existingOrders:previous.map(q=>({id:q.id,product_name:q.product_name,crm_status:q.crm_status,converted_to_sale:q.converted_to_sale}))});
      const similar=(previous||[]).find(q=>q.converted_to_sale===true&&
        q.product_name?.trim().toLowerCase()===String(product_name).trim().toLowerCase()&&
        Number(q.sale_amount)===Number(amount)&&
        new Date(q.created_at).getTime()>Date.now()-5*60*1000);
      if(similar)return bad(res,"Vente similaire déjà enregistrée récemment (commande #"+similar.id+"). Vérifiez avant de créer un doublon.",409);
      const now=new Date().toISOString();
      const owner=actor.role==="manager"?"vendeuse_1":actor.role;
      const extra=[cleanText(note,1000),source==="recommandation"&&cleanText(source_detail,200)?"Recommandé par : "+cleanText(source_detail,200):""]
        .filter(Boolean).join("\n");
      const payload={name:cleanText(name,150),client_name:cleanText(name,150),phone:normalized,
        city:cleanText(city,100)||null,product_name:cleanText(product_name,200),
        total_price:Number(amount),sale_amount:Number(amount),sale_date:now,
        converted_to_sale:true,status:"sold",crm_status:"vendue",crm_status_updated_at:now,
        crm_source:source,crm_source_detail:cleanText(source_detail,200)||null,
        crm_sale_origin:"direct",crm_sales_cycle_start:salesCycleForToday().start,crm_direct_sale_key:key,
        crm_note:extra||null,description:extra||null,
        crm_created_by:"direct_sale:"+String(actor.role),marketing_consent:false,
        assigned_to:owner,crm_assigned_at:now,crm_assigned_by:actor.label||actor.role};
      const {data:created,error:createError}=await db.from("quote_requests")
        .insert(payload).select("id").single();
      if(createError){
        if(createError.code==="23505"){
          const {data:race}=await db.from("quote_requests").select("id").eq("crm_direct_sale_key",key).maybeSingle();
          if(race)return res.status(200).json({success:true,id:race.id,alreadyRecorded:true});
        }
        throw createError;
      }
      const {error:historyError}=await db.from("quote_crm_history").insert({
        quote_id:created.id,old_status:null,new_status:"vendue",
        old_assigned_to:null,new_assigned_to:owner,
        note:"Vente directe enregistrée par "+(actor.label||actor.role),
        changed_by:actor.label||actor.role
      });
      if(historyError)console.error("DIRECT SALE HISTORY",historyError.code);
      try{await queueCrmPush("manager","direct:sale:"+created.id,
        "💰 Vente directe enregistrée",
        "Commande #"+created.id+" · "+cleanText(name,70)+" · "+Number(amount)+" DH",
        "/admin/sales");}catch(pushError){console.error("DIRECT SALE PUSH",pushError);}
      return res.status(200).json({success:true,id:created.id});
    }
    if(action==="create") {
      const {name,phone,city,product_name,total_price,source,source_detail,note,image_data:imageData}=req.body||{};
      if(!cleanText(name,150)||!validPhone(phone)||!cleanText(product_name,200))return bad(res,"Nom, téléphone marocain et produit sont obligatoires");
      if(!LEAD_SOURCES.includes(source))return bad(res,"Sélectionnez la source du contact");
      // A manually declared site referral remains unverified for Meta attribution.
      const amount=total_price===""||total_price==null?null:Number(total_price);
      if(amount!==null && (!Number.isFinite(amount)||amount<0||amount>100000000))return bad(res,"Montant estimé invalide");
      let imageBytes=null,imageType=null,imageExt=null;
      if(imageData){
        if(typeof imageData!=="string"||imageData.length>3000000)return bad(res,"Image trop volumineuse (maximum 2 Mo après compression)");
        const match=/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(imageData);
        if(!match)return bad(res,"Format d'image invalide");
        imageType=match[1];
        imageBytes=Buffer.from(match[2],"base64");
        if(!imageBytes.length||imageBytes.length>2*1024*1024)return bad(res,"Image maximum 2 Mo");
        const jpg=imageBytes[0]===0xff&&imageBytes[1]===0xd8&&imageBytes[2]===0xff;
        const png=imageBytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
        const webp=imageBytes.toString("ascii",0,4)==="RIFF"&&imageBytes.toString("ascii",8,12)==="WEBP";
        if(!((imageType==="image/jpeg"&&jpg)||(imageType==="image/png"&&png)||(imageType==="image/webp"&&webp)))
          return bad(res,"Le fichier ne correspond pas au format annoncé");
        imageExt=imageType==="image/jpeg"?"jpg":imageType==="image/png"?"png":"webp";
      }
      const now=new Date().toISOString();
      const payload={name:cleanText(name,150),client_name:cleanText(name,150),phone:normalizePhone(phone),
        city:cleanText(city,100)||null,product_name:cleanText(product_name,200),total_price:amount,
        description:cleanText(note,1500)||null,crm_note:cleanText(note,1500)||null,
        crm_source:source,crm_source_detail:cleanText(source_detail,250)||null,crm_status:"nouveau",
        assigned_to:actor.role==="manager"?null:actor.role,
        crm_assigned_at:actor.role==="manager"?null:now,crm_assigned_by:actor.role,
        crm_created_by:actor.label||actor.role,marketing_consent:false,status:"new"};
      let imagePath=null;
      if(imageBytes){
        imagePath=`orders/${crypto.randomUUID()}.${imageExt}`;
        const {error:uploadError}=await db.storage.from("crm-product-images")
          .upload(imagePath,imageBytes,{contentType:imageType,upsert:false,cacheControl:"3600"});
        if(uploadError){console.error("CRM IMAGE UPLOAD",uploadError);return bad(res,"Impossible d'enregistrer l'image privée",500);}
        payload.crm_product_image_path=imagePath;
      }
      const {data,error}=await db.from("quote_requests").insert(payload).select("id").single();
      if(error&&imagePath)await db.storage.from("crm-product-images").remove([imagePath]);
      if(error)throw error;
      try {await queueCrmPush("manager",`new:manual:${data.id}:manager`,"📥 Nouveau contact commercial",`Commande N°${data.id} · ${cleanText(name,70)} · source ${source}`,"/admin/sales");}
      catch(pushError){console.error("MANUAL ORDER PUSH",pushError);}
      return res.status(200).json({success:true,id:data.id});
    }
    if(action==="update") {
      if(!idOk(id))return bad(res,"Identifiant invalide");
      const {data:old,error:e}=await db.from("quote_requests").select("*").eq("id",Number(id)).maybeSingle();
      if(e)throw e;
      if(!old||!managerOrOwner(actor,old.assigned_to))return bad(res,"Accès refusé",403);
      const {status,assigned_to:assignee,follow_up_date:date,rejection_reason:reason,rejection_other:other,note,sale_amount:amount}=req.body;
      if(!CRM_STATUS.includes(status))return bad(res,"Statut invalide");
      if(old.crm_do_not_contact===true && status!=="demande_contestee")
        return bad(res,"Ce numéro est sur la liste de non-contact. Ne le réactivez pas depuis cette fiche.",409);
      if(old.crm_status==="demande_non_verifiee" && !["demande_non_verifiee","demande_contestee"].includes(status) && !old.whatsapp_confirmed_at)
        return bad(res,"Attendez la confirmation du client sur WhatsApp avant toute attribution ou appel.",409);
      if(["demande_non_verifiee","demande_contestee"].includes(status) && old.crm_source!=="site")
        return bad(res,"Ces statuts de vérification sont réservés aux demandes de marbredeclasse.com.",403);
      if(status==="demande_contestee" && actor.role!=="manager")
        return bad(res,"Seul le directeur peut enregistrer une demande contestée.",403);
      if(status==="demande_non_verifiee" && actor.role!=="manager")
        return bad(res,"Une demande non vérifiée ne peut pas être attribuée à une vendeuse.",403);
      const owner=["demande_non_verifiee","demande_contestee"].includes(status)
        ? null : actor.role==="manager"?(assignee||null):actor.role;
      if(!permittedOwner(owner))return bad(res,"Responsable inconnu");
      if(status==="reportee"&&(!validDay(date)||date<timezoneDay()))return bad(res,"Date de rappel invalide");
      const rejecting=["pas_interesse","annulee","commande_faute"].includes(status);
      if(rejecting && !REJECTION_REASONS.includes(reason))return bad(res,"Indiquez le motif de refus");
      if(rejecting&&reason==="autre"&&!cleanText(other,250))return bad(res,"Précisez le motif");
      if(status==="vendue"&&!owner)return bad(res,"Attribuez le responsable avant de confirmer la vente");
      if(status==="vendue"&&!moneyOk(amount))return bad(res,"Montant réel de vente requis");
      if(status==="vendue"&&!old.converted_to_sale&&!req.body.confirm_sale)return bad(res,"Confirmation explicite de la vente requise",409);
      const now=new Date().toISOString();
      const legacyStatus={demande_non_verifiee:"new",demande_contestee:"cancelled",interesse:"negotiation",pas_interesse:"closed",pas_reponse:"contacted",a_rappeler:"contacted",reportee:"contacted",confirmee:"confirmed",annulee:"cancelled",commande_faute:"cancelled",en_attente:"reviewing",en_production:"production",livree:"delivered",nouveau:"new"}[status];
      const patch={
        ...(legacyStatus?{status:legacyStatus}:{}),
        assigned_to:owner,crm_assigned_at:owner&&owner!==old.assigned_to?now:owner?old.crm_assigned_at:null,
        crm_assigned_by:owner!==old.assigned_to?actor.label:old.crm_assigned_by,
        crm_status:status,crm_status_updated_at:now,
        ...(status==="demande_contestee"?{crm_do_not_contact:true}:{}),
        crm_follow_up_date:status==="reportee"?date:null,
        crm_rejection_reason:rejecting?reason:null,crm_rejection_other:rejecting&&reason==="autre"?cleanText(other,250):null,
        // Quick status updates must preserve existing historical notes unchanged.
        crm_note:status==="demande_contestee"
          ? [note===undefined?old.crm_note:cleanText(note,900),"Le destinataire indique ne pas être à l'origine de cette demande. NE PAS RECONTACTER."]
              .filter(Boolean).join("\n").slice(0,1500)
          : note===undefined?old.crm_note:(cleanText(note,1500)||null),
      };
      if(status==="demande_contestee") {
        const normalized=normalizePhone(old.phone);
        if(normalized) {
          const phoneHash=hashIdentifier(normalized,"phone");
          const {error:suppressionError}=await db.from("crm_contact_suppressions").upsert({
            phone_hash:phoneHash,reason:"customer_disputed_request",source:"crm_manual",
            source_quote_id:old.id,note:"Demande contestée dans le CRM. Ne pas recontacter.",
            active:true,updated_at:now,
          },{onConflict:"phone_hash"});
          if(suppressionError)throw suppressionError;
          const openStatuses=["demande_non_verifiee","nouveau","interesse","a_rappeler","pas_reponse","reportee","confirmee"];
          const contestPatch={crm_status:"demande_contestee",status:"cancelled",crm_status_updated_at:now,crm_do_not_contact:true,
            assigned_to:null,crm_assigned_at:null,crm_assigned_by:null,whatsapp_confirmation_token_hash:null,whatsapp_confirmation_expires_at:null};
          await db.from("quote_requests").update({crm_do_not_contact:true}).eq("submission_phone_hash",phoneHash).eq("crm_source","site");
          await db.from("quote_requests").update(contestPatch).eq("submission_phone_hash",phoneHash).eq("crm_source","site").in("crm_status",openStatuses);
          const variants=[normalized,"+"+normalized,"0"+normalized.slice(3),"+212"+normalized.slice(3)];
          const phoneFilter=variants.map(value=>"phone.eq."+value).join(",");
          await db.from("quote_requests").update({crm_do_not_contact:true}).eq("crm_source","site").or(phoneFilter);
          await db.from("quote_requests").update(contestPatch).eq("crm_source","site").or(phoneFilter).in("crm_status",openStatuses);
        }
      }
      if(status==="vendue") {
        patch.status="sold";patch.converted_to_sale=true;patch.sale_amount=Number(amount);patch.sale_date=old.sale_date||now;
        patch.crm_sale_origin=classifySaleOrigin(old);
        patch.crm_sales_cycle_start=old.crm_sales_cycle_start||salesCycleForToday().start;
      } else if(old.converted_to_sale) {
        // Never silently erase a recorded sale. Manager correction requires a separate audited workflow.
        if(status!=="vendue")return bad(res,"Vente déjà enregistrée. Corrigez-la uniquement avec le directeur.",409);
      }
      const {data:saved,error:saveError}=await db.from("quote_requests").update(patch).eq("id",old.id)
        .select("*").single();
      if(saveError)throw saveError;
      if(owner && owner!=="manager" && owner!==old.assigned_to){
        try{await queueCrmPush(owner,`assigned:quote:${old.id}:${owner}:${now}`,"📥 Nouvelle commande attribuée",`Commande N°${old.id} · ${old.name||"Client"}`,"/admin/sales");}
        catch(pushError){console.error("QUOTE ASSIGNMENT PUSH",pushError);}
      }
      await db.from("quote_crm_history").insert({quote_id:old.id,old_status:old.crm_status,new_status:status,old_assigned_to:old.assigned_to,
        new_assigned_to:owner,follow_up_date:patch.crm_follow_up_date,rejection_reason:patch.crm_rejection_reason,
        note:patch.crm_note,changed_by:actor.label||actor.role});
      let googleStatus="non_applicable",googleWarning="";
      if(status==="vendue") {
        const synced=await syncGoogleOfflineSale({db,quote:saved,saleAmount:Number(amount),upload:uploadGoogleAdsOfflineConversion});
        googleStatus=synced.status;googleWarning=synced.warning||"";
        if(googleStatus==="envoye")saved.google_offline_conversion_sent_at=new Date().toISOString();
      }
      let meta={meta:"non_applicable"};
      if(status==="vendue") {
        try{meta=await trackedPurchase(saved,Number(amount));}
        catch(error){console.error("TRACKING PURCHASE",error);meta={meta:"erreur",metaWarning:"Vente enregistrée, suivi Meta non disponible."};}
      }
      return res.status(200).json({success:true,quote:safeQuote(saved),googleStatus,googleWarning,...meta});
    }
    return bad(res,"Action inconnue");
  }catch(error){console.error("ADMIN SALES ERROR",error);return bad(res,"Erreur du serveur",500);}
}

