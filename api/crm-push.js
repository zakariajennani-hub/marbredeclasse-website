import crypto from "node:crypto";
import { getCrmActor,crmDb as db } from "./_crmSecurity.js";
import {validPushEndpoint,queueCrmPush} from "../lib/crmPush.js";
const bad=(res,msg,status=400)=>res.status(status).json({success:false,message:msg});
const base64safe=s=>/^[A-Za-z0-9_\-+=/]+$/.test(String(s||""));
export default async function handler(req,res){
  res.setHeader("Cache-Control","no-store");
  if(!["GET","POST"].includes(req.method))return bad(res,"Méthode non autorisée",405);
  const actor=await getCrmActor(req);
  if(!actor)return bad(res,"Accès non autorisé",401);
  try{
    if(req.method==="GET"){
      if(!process.env.CRM_VAPID_PUBLIC_KEY)return bad(res,"Notifications Push non configurées",503);
      const {count,error}=await db.from("crm_push_subscriptions").select("id",{count:"exact",head:true})
        .eq("owner_role",actor.role).eq("owner_id",String(actor.id));
      if(error)throw error;
      return res.status(200).json({success:true,publicKey:process.env.CRM_VAPID_PUBLIC_KEY,deviceCount:count||0});
    }
    const {action,subscription,endpoint}=req.body||{};
    if(action==="subscribe"){
      const p=subscription;
      if(!p||!validPushEndpoint(p.endpoint)||p.endpoint.length>1600||
        !base64safe(p.keys?.p256dh)||!base64safe(p.keys?.auth)||p.keys.p256dh.length>200||p.keys.auth.length>200)
        return bad(res,"Abonnement Push invalide");
      const data={endpoint:p.endpoint,p256dh:p.keys.p256dh,auth_secret:p.keys.auth,
        owner_id:String(actor.id),owner_role:actor.role,updated_at:new Date().toISOString()};
      const {error}=await db.from("crm_push_subscriptions").upsert(data,{onConflict:"endpoint"});
      if(error)throw error;
      return res.status(200).json({success:true});
    }
    if(action==="status"){
      if(!validPushEndpoint(endpoint))return res.status(200).json({success:true,subscribed:false});
      const {count,error}=await db.from("crm_push_subscriptions").select("id",{count:"exact",head:true})
        .eq("endpoint",endpoint).eq("owner_role",actor.role).eq("owner_id",String(actor.id));
      if(error)throw error;
      return res.status(200).json({success:true,subscribed:(count||0)>0});
    }
    if(action==="unsubscribe"){
      if(!validPushEndpoint(endpoint))return bad(res,"Abonnement Push invalide");
      const {error}=await db.from("crm_push_subscriptions").delete().eq("endpoint",endpoint)
        .eq("owner_role",actor.role).eq("owner_id",String(actor.id));
      if(error)throw error;
      return res.status(200).json({success:true});
    }
    if(action==="test"){
      await queueCrmPush(actor.role,"test:"+actor.role+":"+crypto.randomUUID(),"MARBRE DE CLASSE","Notifications Push activées avec succès.","/admin/sales");
      return res.status(200).json({success:true});
    }
    return bad(res,"Action inconnue");
  }catch(e){console.error("CRM PUSH REGISTRATION",e);return bad(res,"Erreur du système Push",500);}
}
