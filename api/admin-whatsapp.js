import { createClient } from "@supabase/supabase-js";
import { uploadMetaPurchase } from "./update-quote-sale.js";
import {queueCrmPush} from "../lib/crmPush.js";

const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const statuses = new Set(["nouveau","interesse","pas_interesse","a_rappeler","pas_reponse","reportee","confirmee","vendue","annulee","commande_faute","doublon","en_attente","en_production","livree"]);
const slots = new Set(["manager","vendeuse_1","vendeuse_2","vendeuse_3","vendeuse_4"]);
const validId = id => /^\d{10,16}$/.test(String(id || ""));
const normalize = phone => {
  let n = String(phone||"").replace(/\D/g,"");
  if(n.startsWith("00")) n=n.slice(2);
  if(n.startsWith("0")) n="212"+n.slice(1);
  if(!n.startsWith("212") && n.length===9)n="212"+n;
  return n;
};
const isoDate = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value||"")) && !Number.isNaN(Date.parse(value+"T12:00:00Z")) && new Date(value+"T12:00:00Z").toISOString().slice(0,10)===value;

async function getActor(req) {
  if(process.env.ADMIN_API_TOKEN && req.headers["x-admin-token"]===process.env.ADMIN_API_TOKEN)
    return {role:"manager",id:"manager"};
  const bearer=String(req.headers.authorization||"").replace(/^Bearer\s+/i,"");
  if(!bearer) return null;
  const {data,error}=await db.auth.getUser(bearer);
  if(error || !data?.user)return null;
  const {data:staff, error:staffError}=await db.from("whatsapp_staff").select("slot,display_name,active").eq("user_id",data.user.id).maybeSingle();
  if(staffError || !staff?.active)return null;
  return {role:staff.slot,id:data.user.id,display_name:staff.display_name};
}
function allowed(actor,conv) {
  return actor.role==="manager" || Boolean(conv?.assigned_to && conv.assigned_to===actor.role);
}

export default async function handler(req,res) {
  res.setHeader("Cache-Control","no-store");
  if(!["GET","POST"].includes(req.method))return res.status(405).json({success:false,message:"Méthode non autorisée"});
  const actor=await getActor(req);
  if(!actor)return res.status(401).json({success:false,message:"Accès non autorisé"});
  try {
    if(req.method==="GET") {
      const waId=String(req.query?.wa_id||"");
      if(!waId) {
        let q=db.from("whatsapp_conversations").select("wa_id,client_name,city,handling_mode,preferred_language,current_stage,crm_status,assigned_to,crm_assigned_at,follow_up_date,related_quote_id,sale_amount,updated_at,created_at").order("updated_at",{ascending:false}).limit(250);
        if(actor.role!=="manager")q=q.eq("assigned_to",actor.role);
        const {data,error}=await q;
        if(error)throw error;
        return res.status(200).json({success:true,role:actor.role,conversations:data||[]});
      }
      if(!validId(waId))return res.status(400).json({success:false,message:"Identifiant invalide"});
      const {data:conversation,error:cError}=await db.from("whatsapp_conversations").select("*").eq("wa_id",waId).maybeSingle();
      if(cError)throw cError;
      if(!conversation || !allowed(actor,conversation))return res.status(403).json({success:false,message:"Conversation non attribuée"});
      const [{data:messages,error:mError},{data:history,error:hError},{data:rawQuotes,error:qError}]=await Promise.all([
        db.from("whatsapp_messages").select("id,wa_id,role,message,created_at").eq("wa_id",waId).order("created_at",{ascending:false}).limit(200),
        db.from("whatsapp_crm_history").select("id,old_status,new_status,old_assigned_to,new_assigned_to,follow_up_date,note,changed_by,created_at").eq("wa_id",waId).order("created_at",{ascending:false}).limit(40),
        db.from("quote_requests").select("id,phone,product_name,total_price,status,marketing_consent,meta_purchase_sent_at,created_at").ilike("phone",`%${waId.slice(-9)}`).order("created_at",{ascending:false}).limit(30)
      ]);
      if(mError||hError||qError)throw mError||hError||qError;
      let matchingQuotes=(rawQuotes||[]).filter(q=>normalize(q.phone)===normalize(waId));
      // Older records may contain spaces in phone numbers, so the suffix query may miss them.
      if(matchingQuotes.length===0) {
        const {data:recent,error:fallbackError}=await db.from("quote_requests")
          .select("id,phone,product_name,total_price,status,marketing_consent,meta_purchase_sent_at,created_at")
          .order("created_at",{ascending:false}).limit(500);
        if(fallbackError)throw fallbackError;
        matchingQuotes=(recent||[]).filter(q=>normalize(q.phone)===normalize(waId));
      }
      const quotes=matchingQuotes.filter(q=>actor.role==="manager" || q.assigned_to===actor.role).map(({phone,...q})=>q);
      return res.status(200).json({success:true,conversation,messages:(messages||[]).reverse(),history:history||[],quotes,role:actor.role});
    }
    const {action,wa_id:waId,message}=req.body||{};
    if(!validId(waId))return res.status(400).json({success:false,message:"Client invalide"});
    const {data:conversation,error:cError}=await db.from("whatsapp_conversations").select("*").eq("wa_id",waId).maybeSingle();
    if(cError)throw cError;
    if(!conversation || !allowed(actor,conversation))return res.status(403).json({success:false,message:"Accès refusé pour ce client"});

    if(action==="takeover"||action==="resume") {
      const mode=action==="takeover"?"human":"ai";
      if(false) {
        const {data:claim,error:claimError}=await db.from("whatsapp_conversations")
          .update({assigned_to:actor.role}).eq("wa_id",waId).is("assigned_to",null)
          .select("wa_id").maybeSingle();
        if(claimError)throw claimError;
        if(!claim)return res.status(409).json({success:false,message:"La conversation vient d'être attribuée à une autre personne. Actualisez la page."});
      }
      const {error}=await db.from("whatsapp_conversations").update({handling_mode:mode,updated_at:new Date().toISOString()}).eq("wa_id",waId);
      if(error)throw error;
      return res.status(200).json({success:true,mode});
    }

    if(action==="update_crm") {
      const {status,assigned_to:assignee,follow_up_date:followUpDate,crm_note:note,related_quote_id:quoteId,sale_amount:saleAmount}=req.body||{};
      if(!statuses.has(status))return res.status(400).json({success:false,message:"Statut invalide"});
      const assigneeValue=assignee || null;
      if(assigneeValue && !slots.has(assigneeValue))return res.status(400).json({success:false,message:"Responsable invalide"});
      if(actor.role!=="manager" && assigneeValue && assigneeValue!==actor.role)
        return res.status(403).json({success:false,message:"Un commercial ne peut attribuer que son propre poste"});
      const owner=actor.role==="manager"?assigneeValue:actor.role;
      const rejecting=["pas_interesse","annulee","commande_faute"].includes(status);
      const rejectionReason=req.body.rejection_reason||null;
      const rejectionOther=String(req.body.rejection_other||"").trim().slice(0,250);
      if(rejecting && !["prix","livraison","couleur","personnalisation","autre"].includes(rejectionReason))
        return res.status(400).json({success:false,message:"Sélectionnez le motif de refus"});
      if(rejecting && rejectionReason==="autre" && !rejectionOther)
        return res.status(400).json({success:false,message:"Précisez le motif de refus"});
      if(status==="reportee" && !isoDate(followUpDate))
        return res.status(400).json({success:false,message:"Choisissez la date complète du report"});
      if(status==="reportee" && followUpDate<new Date().toISOString().slice(0,10))
        return res.status(400).json({success:false,message:"La date de rappel doit être aujourd'hui ou plus tard"});
      const amount=Number(saleAmount);
      let matchedQuote=null;
      if(status==="vendue") {
        if(!owner)return res.status(400).json({success:false,message:"Choisissez le responsable de cette vente"});
        if(!Number.isFinite(amount)||amount<=0)
          return res.status(400).json({success:false,message:"Pour Vendue, indiquez le montant final de la vente"});
        if(quoteId) {
          if(!Number.isInteger(Number(quoteId))||Number(quoteId)<=0)
            return res.status(400).json({success:false,message:"Identifiant du devis invalide"});
          const {data,error}=await db.from("quote_requests").select("*").eq("id",Number(quoteId)).maybeSingle();
          if(error)throw error;
          if(!data || normalize(data.phone)!==normalize(waId))
            return res.status(400).json({success:false,message:"Ce devis ne correspond pas au numéro de téléphone du client"});
          matchedQuote=data;
          if(conversation.crm_status==="vendue" && conversation.related_quote_id && conversation.related_quote_id!==Number(quoteId))
            return res.status(409).json({success:false,message:"Vente déjà associée à un autre devis. Vérification du directeur nécessaire."});
        }
      }
      const payload={
        crm_status:status,assigned_to:owner,
        crm_rejection_reason:rejecting?rejectionReason:null,
        crm_rejection_other:rejecting&&rejectionReason==="autre"?rejectionOther:null,
        crm_sold_at:status==="vendue"?(conversation.crm_sold_at||new Date().toISOString()):conversation.crm_sold_at,
        follow_up_date:status==="reportee"?followUpDate:null,
        crm_assigned_at:owner && owner!==conversation.assigned_to?new Date().toISOString():conversation.crm_assigned_at,
        crm_note:typeof note==="string"?note.slice(0,2500):null,
        related_quote_id:status==="vendue"?(matchedQuote?.id||null):(conversation.related_quote_id||null),
        sale_amount:status==="vendue"?amount:(conversation.sale_amount||null),
        crm_status_updated_at:new Date().toISOString()
      };
      const {data:saved,error:saveError}=await db.from("whatsapp_conversations").update(payload).eq("wa_id",waId).select("*").single();
      if(saveError)throw saveError;
      if(owner && owner!=="manager" && owner!==conversation.assigned_to){
        try{await queueCrmPush(owner,`assigned:chat:${waId}:${owner}:${saved.crm_assigned_at||Date.now()}`,"📥 Conversation WhatsApp attribuée",`${saved.client_name||waId} · prise en charge demandée`,"/admin/whatsapp");}
        catch(pushError){console.error("WHATSAPP ASSIGNMENT PUSH",pushError);}
      }
      const {error:historyError}=await db.from("whatsapp_crm_history").insert({
        wa_id:waId,old_status:conversation.crm_status,new_status:status,
        old_assigned_to:conversation.assigned_to,new_assigned_to:owner,
        follow_up_date:payload.follow_up_date,note:payload.crm_note,changed_by:actor.role==="manager"?"Directeur":actor.display_name||actor.role
      });
      if(historyError)console.error("CRM AUDIT FAILED",historyError);
      let meta=status==="vendue"&&!matchedQuote?"sans_devis":"non_applicable",metaWarning=null;
      if(matchedQuote) {
        if(actor.role!=="manager" && matchedQuote.assigned_to!==actor.role)
          return res.status(403).json({success:false,message:"Commande non attribuée à votre compte"});
        // Only Vendue counts as a purchase. Match to an actual, phone-verified quote.
        const {error:quoteError}=await db.from("quote_requests").update({
          status:"sold",converted_to_sale:true,sale_amount:amount,
          assigned_to:owner,crm_assigned_at:matchedQuote.crm_assigned_at||new Date().toISOString(),
          crm_status:"vendue",crm_status_updated_at:new Date().toISOString(),
          sale_date:matchedQuote.sale_date||new Date().toISOString(),
          final_status_updated_at:new Date().toISOString()
        }).eq("id",matchedQuote.id);
        if(quoteError){metaWarning="Le CRM est enregistré, mais la mise à jour du devis a échoué.";console.error("QUOTE UPDATE FAILED",quoteError);}
        else if(matchedQuote.meta_purchase_sent_at)meta="deja_envoye";
        else if(matchedQuote.marketing_consent!==true)meta="sans_consentement";
        else {
          // A conditional claim limits duplicate sends from simultaneous CRM updates.
          const now=new Date().toISOString();
          const {data:claimed,error:claimError}=await db.from("quote_requests")
            .update({crm_meta_processing_at:now}).eq("id",matchedQuote.id)
            .is("meta_purchase_sent_at",null).is("crm_meta_processing_at",null)
            .select("id").maybeSingle();
          if(claimError){console.error("META CLAIM ERROR",claimError);metaWarning="Événement Meta non démarré : verrou indisponible";}
          else if(!claimed)meta="deja_en_cours";
          else {
            let acceptedByMeta=false;
            try {
              const event=await uploadMetaPurchase({quote:{...matchedQuote,status:"sold",sale_amount:amount,sale_date:matchedQuote.sale_date||now},saleAmount:amount,actionSource:"business_messaging"});
              if(Number(event?.response?.events_received||0)<1)throw new Error("Meta n'a confirmé aucun événement");
              acceptedByMeta=true;
              const {error:flagError}=await db.from("quote_requests").update({meta_purchase_sent_at:new Date().toISOString(),crm_meta_processing_at:null}).eq("id",matchedQuote.id);
              if(flagError)throw flagError;
              meta="envoye";
            }catch(metaError) {
              console.error("META PURCHASE ERROR",metaError);
              if(!acceptedByMeta)await db.from("quote_requests").update({crm_meta_processing_at:null}).eq("id",matchedQuote.id);
              meta="erreur";metaWarning=acceptedByMeta
                ? "Meta a accepté l'événement, mais l'archivage a échoué. Vérifiez avant toute nouvelle tentative."
                : "La vente a été enregistrée, mais Meta n'a pas confirmé la conversion. Vérifiez le suivi avant de réessayer.";
            }
          }
        }
      }
      return res.status(200).json({success:true,conversation:saved,meta,metaWarning,historyWarning:historyError?"Historique non enregistré":null});
    }

    if(action!=="send")return res.status(400).json({success:false,message:"Action inconnue"});
    const text=typeof message==="string"?message.trim():"";
    if(!text||text.length>3000)return res.status(400).json({success:false,message:"Message requis (max. 3000 caractères)"});
    if(conversation.handling_mode!=="human")return res.status(409).json({success:false,message:"Prenez d'abord la main sur cette conversation"});
    const {data:inbound,error:inboundError}=await db.from("whatsapp_messages").select("created_at")
      .eq("wa_id",waId).eq("role","user").order("created_at",{ascending:false}).limit(1).maybeSingle();
    if(inboundError)throw inboundError;
    if(!inbound||Date.now()-new Date(inbound.created_at).getTime()>=86400000)
      return res.status(409).json({success:false,message:"Fenêtre WhatsApp 24 h expirée. Un modèle approuvé est nécessaire."});
    const metaResp=await fetch(`https://graph.facebook.com/v23.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,{
      method:"POST",headers:{Authorization:`Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,"Content-Type":"application/json"},
      body:JSON.stringify({messaging_product:"whatsapp",recipient_type:"individual",to:waId,type:"text",text:{body:text}})
    });
    if(!metaResp.ok){console.error("WHATSAPP MANUAL SEND FAILED",metaResp.status,(await metaResp.text()).slice(0,300));return res.status(502).json({success:false,message:"WhatsApp a refusé le message"});}
    const {error:messageError}=await db.from("whatsapp_messages").insert({wa_id:waId,role:"human",message:text});
    if(messageError)return res.status(200).json({success:true,warning:"Message envoyé, mais son archivage a échoué."});
    await db.from("whatsapp_conversations").update({updated_at:new Date().toISOString()}).eq("wa_id",waId);
    return res.status(200).json({success:true});
  }catch(err){console.error("ADMIN WHATSAPP CRM ERROR",err);return res.status(500).json({success:false,message:"Erreur serveur"});}
}
