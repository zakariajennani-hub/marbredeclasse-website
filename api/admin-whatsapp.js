import { createClient } from "@supabase/supabase-js";

const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const authorized = (req) => Boolean(process.env.ADMIN_API_TOKEN) && req.headers["x-admin-token"] === process.env.ADMIN_API_TOKEN;
const validId = (id) => /^\d{10,16}$/.test(String(id || ""));

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!authorized(req)) return res.status(401).json({ success: false, message: "Accès non autorisé" });
  if (!["GET", "POST"].includes(req.method)) return res.status(405).json({ success: false, message: "Méthode non autorisée" });
  try {
    if (req.method === "GET") {
      const waId = String(req.query?.wa_id || "");
      if (waId) {
        if (!validId(waId)) return res.status(400).json({ success: false, message: "Identifiant incorrect" });
        const [{ data: conversation, error: cError }, { data: messages, error: mError }] = await Promise.all([
          db.from("whatsapp_conversations").select("*").eq("wa_id", waId).maybeSingle(),
          db.from("whatsapp_messages").select("id,wa_id,role,message,created_at").eq("wa_id", waId).order("created_at", { ascending: false }).limit(200)
        ]);
        if (cError || mError) throw cError || mError;
        return res.status(200).json({ success: true, conversation, messages: (messages || []).reverse() });
      }
      const { data: conversations, error } = await db.from("whatsapp_conversations")
        .select("wa_id,client_name,city,handling_mode,preferred_language,current_stage,updated_at,created_at")
        .order("updated_at", { ascending: false }).limit(150);
      if (error) throw error;
      return res.status(200).json({ success: true, conversations: conversations || [] });
    }

    const { action, wa_id: waId, message } = req.body || {};
    if (!validId(waId)) return res.status(400).json({ success: false, message: "Client invalide" });
    if (action === "takeover" || action === "resume") {
      const mode = action === "takeover" ? "human" : "ai";
      const { data, error } = await db.from("whatsapp_conversations").update({
        handling_mode: mode, updated_at: new Date().toISOString()
      }).eq("wa_id", waId).select("wa_id,handling_mode").maybeSingle();
      if (error) throw error;
      if (!data) return res.status(404).json({ success: false, message: "Conversation introuvable" });
      return res.status(200).json({ success: true, mode: data.handling_mode });
    }
    if (action !== "send") return res.status(400).json({ success: false, message: "Action inconnue" });
    const text = typeof message === "string" ? message.trim() : "";
    if (!text || text.length > 3000) return res.status(400).json({ success: false, message: "Message requis (max. 3000 caractères)" });
    const { data: conversation, error: cError } = await db.from("whatsapp_conversations")
      .select("handling_mode").eq("wa_id", waId).maybeSingle();
    if (cError) throw cError;
    if (!conversation || conversation.handling_mode !== "human") {
      return res.status(409).json({ success: false, message: "Prenez d'abord la main sur cette conversation." });
    }
    // A free-form reply is only allowed within 24h of the latest customer message.
    const { data: inbound, error: inboundError } = await db.from("whatsapp_messages")
      .select("created_at").eq("wa_id", waId).eq("role", "user")
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (inboundError) throw inboundError;
    if (!inbound || Date.now() - new Date(inbound.created_at).getTime() >= 24 * 60 * 60 * 1000) {
      return res.status(409).json({ success: false, message: "Fenêtre WhatsApp de 24 h expirée. Un modèle de message approuvé est nécessaire." });
    }
    const meta = await fetch(`https://graph.facebook.com/v23.0/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: waId, type: "text", text: { body: text } })
    });
    const metaResult = await meta.json();
    if (!meta.ok) {
      console.error("HUMAN WHATSAPP SEND ERROR", meta.status, JSON.stringify(metaResult).slice(0, 400));
      return res.status(502).json({ success: false, message: "WhatsApp a refusé le message. Vérifiez la fenêtre de 24 h et la configuration du numéro." });
    }
    const { error: saveError } = await db.from("whatsapp_messages").insert({
      wa_id: waId, role: "human", message: text
    });
    if (saveError) {
      console.error("HUMAN MESSAGE SENT BUT LOG FAILED", saveError);
      return res.status(200).json({ success: true, warning: "Message envoyé, mais l'archivage a échoué. Vérifiez WhatsApp." });
    }
    await db.from("whatsapp_conversations").update({ updated_at: new Date().toISOString() }).eq("wa_id", waId);
    return res.status(200).json({ success: true });
  } catch (error) {
    console.error("ADMIN WHATSAPP ERROR", error);
    return res.status(500).json({ success: false, message: "Erreur serveur" });
  }
}
