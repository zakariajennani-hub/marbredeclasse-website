import { createClient } from "@supabase/supabase-js";
export const crmDb=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY);
export const STAFF_SLOTS=["vendeuse_1","vendeuse_2","vendeuse_3","vendeuse_4"];
export const CRM_STATUS=["demande_non_verifiee","demande_contestee","nouveau","interesse","pas_interesse","a_rappeler","pas_reponse","reportee","confirmee","vendue","annulee","commande_faute","doublon","en_attente","en_production","livree"];
export const REJECTION_REASONS=["prix","livraison","couleur","personnalisation","autre"];
export const LEAD_SOURCES=["site","recommandation","instagram_story","instagram_dm","whatsapp","telephone","showroom","autre","telegram"];
export const normalizePhone=(value)=>{
  let n=String(value||"").replace(/\D/g,"");
  if(n.startsWith("00"))n=n.slice(2);
  if(n.startsWith("0"))n="212"+n.slice(1);
  if(!n.startsWith("212")&&n.length===9)n="212"+n;
  return n;
};
export const validPhone=value=>/^212\d{9}$/.test(normalizePhone(value));
export const validDay=value=>{try{return /^\d{4}-\d{2}-\d{2}$/.test(String(value||""))&&new Date(value+"T12:00:00Z").toISOString().slice(0,10)===value;}catch{return false;}};
export async function getCrmActor(req){
  if(process.env.ADMIN_API_TOKEN && req.headers["x-admin-token"]===process.env.ADMIN_API_TOKEN)return {role:"manager",id:"manager",label:"Directeur"};
  const bearer=String(req.headers.authorization||"").replace(/^Bearer\s+/i,"");
  if(!bearer)return null;
  const {data,error}=await crmDb.auth.getUser(bearer);
  if(error||!data?.user)return null;
  const {data:staff,error:staffError}=await crmDb.from("whatsapp_staff").select("slot,display_name,active").eq("user_id",data.user.id).maybeSingle();
  if(staffError||!staff?.active)return null;
  return {role:staff.slot,id:data.user.id,label:staff.display_name};
}
export function managerOrOwner(actor,assignedTo){return actor.role==="manager"||Boolean(assignedTo&&assignedTo===actor.role);}
export const cleanText=(value,max=600)=>String(value||"").trim().slice(0,max);
