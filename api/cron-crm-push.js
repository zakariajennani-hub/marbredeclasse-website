import {createClient} from "@supabase/supabase-js";
import {queueCrmPush,processPendingPush} from "../lib/crmPush.js";
const db=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY);
function moroccoDay(){
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:"Africa/Casablanca",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  const part=t=>parts.find(p=>p.type===t)?.value;
  return part("year")+"-"+part("month")+"-"+part("day");
}
export default async function handler(req,res) {
  res.setHeader("Cache-Control","no-store");
  if(req.method!=="GET")return res.status(405).json({success:false});
  if(!process.env.CRON_SECRET||req.headers.authorization!==`Bearer ${process.env.CRON_SECRET}`)
    return res.status(401).json({success:false});
  try {
    const day=moroccoDay();
    const [orders,chats]=await Promise.all([
      db.from("quote_requests").select("id,assigned_to,crm_follow_up_date,name,crm_status")
        .eq("crm_status","reportee").lte("crm_follow_up_date",day).limit(200),
      db.from("whatsapp_conversations").select("wa_id,assigned_to,follow_up_date,client_name,crm_status")
        .eq("crm_status","reportee").lte("follow_up_date",day).limit(200)
    ]);
    if(orders.error||chats.error)throw orders.error||chats.error;
    let reminders=0;
    for(const o of orders.data||[]){
      const recipients=new Set(["manager",...(o.assigned_to&&o.assigned_to!=="manager"?[o.assigned_to]:[])]);
      for(const role of recipients){
        await queueCrmPush(role,`reminder:order:${o.id}:${day}:${role}`,"📅 Rappel commercial",`Commande N°${o.id} · ${o.name||"Client"} · date prévue ${o.crm_follow_up_date}`,"/admin/sales");
        reminders++;
      }
    }
    for(const c of chats.data||[]){
      const recipients=new Set(["manager",...(c.assigned_to&&c.assigned_to!=="manager"?[c.assigned_to]:[])]);
      for(const role of recipients){
        await queueCrmPush(role,`reminder:chat:${c.wa_id}:${day}:${role}`,"📅 Rappel WhatsApp",`Client ${c.client_name||c.wa_id} · date prévue ${c.follow_up_date}`,"/admin/whatsapp");
        reminders++;
      }
    }
    const retried=await processPendingPush(40);
    return res.status(200).json({success:true,day,reminders,retried});
  }catch(e){console.error("CRM CRON PUSH",e);return res.status(500).json({success:false});}
}
