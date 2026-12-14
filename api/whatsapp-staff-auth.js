import { createClient } from "@supabase/supabase-js";
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const isAdmin = (req) => Boolean(process.env.ADMIN_API_TOKEN) && req.headers["x-admin-token"] === process.env.ADMIN_API_TOKEN;
const allowedSlots = new Set(["vendeuse_1","vendeuse_2","vendeuse_3","vendeuse_4"]);

export default async function handler(req,res) {
  res.setHeader("Cache-Control","no-store");
  if (req.method !== "POST" && req.method !== "GET") return res.status(405).json({success:false,message:"Méthode non autorisée"});
  try {
    const {action,email,password,slot,display_name:displayName} = req.body || {};
    if (req.method === "POST" && action === "login") {
      const loginClient = createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
      const {data,error} = await loginClient.auth.signInWithPassword({email:String(email||"").trim().toLowerCase(),password:String(password||"")});
      if(error || !data?.session) return res.status(401).json({success:false,message:"Identifiants incorrects"});
      const {data:staff,error:staffError} = await db.from("whatsapp_staff").select("slot,display_name,email,active").eq("user_id",data.user.id).maybeSingle();
      if(staffError || !staff?.active) return res.status(403).json({success:false,message:"Compte non autorisé"});
      return res.status(200).json({success:true,token:data.session.access_token,expires_at:data.session.expires_at,staff});
    }
    // Mot de passe géré uniquement par le directeur via la console interne.
    if (req.method === "POST" && action === "change_password") return res.status(403).json({success:false,message:"Seul le directeur peut modifier les mots de passe."});
    if (false) {
      const bearer = String(req.headers.authorization||"").replace(/^Bearer\s+/i,"");
      const {data:userData,error:userError} = await db.auth.getUser(bearer);
      if(userError || !userData?.user) return res.status(401).json({success:false,message:"Session expirée"});
      const {data:staff}=await db.from("whatsapp_staff").select("active").eq("user_id",userData.user.id).maybeSingle();
      if(!staff?.active) return res.status(403).json({success:false,message:"Non autorisé"});
      if(typeof password !== "string" || password.length < 12 || password.length > 128) return res.status(400).json({success:false,message:"Nouveau mot de passe: 12 caractères minimum"});
      const {error}=await db.auth.admin.updateUserById(userData.user.id,{password});
      if(error) throw error;
      return res.status(200).json({success:true});
    }
    if(!isAdmin(req)) return res.status(401).json({success:false,message:"Accès administrateur requis"});
    if(req.method === "GET") {
      const {data,error}=await db.from("whatsapp_staff").select("email,display_name,slot,active,created_at,work_start_date,monthly_target").order("slot");
      if(error) throw error;
      return res.status(200).json({success:true,staff:data||[]});
    }
    if(action === "create") {
      const e=String(email||"").trim().toLowerCase();
      if(!allowedSlots.has(slot) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || typeof password!=="string" || password.length<12 || password.length>128)
        return res.status(400).json({success:false,message:"Rôle, email ou mot de passe invalide (12 caractères min.)"});
      const {data:existing}=await db.from("whatsapp_staff").select("slot").eq("slot",slot).maybeSingle();
      if(existing) return res.status(409).json({success:false,message:"Ce poste est déjà attribué"});
      const {data:created,error:createError}=await db.auth.admin.createUser({email:e,password,email_confirm:true,app_metadata:{marbre_staff:true}});
      if(createError || !created?.user) return res.status(409).json({success:false,message:createError?.message||"Impossible de créer le compte"});
      const {error:insertError}=await db.from("whatsapp_staff").insert({user_id:created.user.id,email:e,slot,display_name:String(displayName||slot).trim().slice(0,100)});
      if(insertError) {
        await db.auth.admin.deleteUser(created.user.id);
        throw insertError;
      }
      return res.status(200).json({success:true});
    }
    if(action === "update_settings") {
      const start=req.body?.work_start_date || null;
      const goal=Number(req.body?.monthly_target);
      if(!allowedSlots.has(slot) || (start && (!/^\d{4}-\d{2}-\d{2}$/.test(start) || Number.isNaN(Date.parse(start)))) || !Number.isFinite(goal) || goal<0 || goal>100000000) {
        return res.status(400).json({success:false,message:"Date de début ou objectif de chiffre d'affaires invalide"});
      }
      const {data,error}=await db.from("whatsapp_staff")
        .update({work_start_date:start,monthly_target:goal}).eq("slot",slot)
        .select("slot").maybeSingle();
      if(error) throw error;
      if(!data)return res.status(404).json({success:false,message:"Compte non trouvé"});
      return res.status(200).json({success:true});
    }
    if(action === "disable" || action === "enable") {
      if(!allowedSlots.has(slot)) return res.status(400).json({success:false,message:"Poste invalide"});
      const {data,error}=await db.from("whatsapp_staff").update({active:action==="enable"}).eq("slot",slot).select("slot").maybeSingle();
      if(error) throw error;
      if(!data) return res.status(404).json({success:false,message:"Compte introuvable"});
      return res.status(200).json({success:true});
    }
    return res.status(400).json({success:false,message:"Action non reconnue"});
  }catch(err){console.error("STAFF AUTH ERROR",err);return res.status(500).json({success:false,message:"Erreur serveur"});}
}