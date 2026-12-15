import {crmDb as db} from "./_crmSecurity.js";
import {callTelegram,telegramWebhookSecret,SHOP_GROUP_NAME,CRM_BOT_USERNAME,CRM_WEBHOOK_URL} from "../lib/telegramCrmConfig.js";

// Idempotent self-setup only. No user-controlled chat IDs, webhook addresses or bot tokens.
// Safe to run once after deployment; settings remain private in Supabase.
export default async function handler(req,res) {
  res.setHeader("Cache-Control","no-store");
  if(req.method!=="GET")return res.status(405).json({success:false});
  try {
    const me=await callTelegram("getMe");
    if(String(me.username||"").toLowerCase()!==CRM_BOT_USERNAME.toLowerCase()) {
      return res.status(409).json({success:false,reason:"unexpected_bot"});
    }
    // Enable Telegram's official Bot-to-Bot mode programmatically (Bot API setMySettings).
    await callTelegram("setMySettings",{can_communicate_with_bots:true,can_read_all_group_messages:true});
    const {data:existing,error:loadError}=await db.from("telegram_crm_settings").select("*").eq("id",1).maybeSingle();
    if(loadError)throw loadError;
    const webhook=await callTelegram("getWebhookInfo");
    if(existing && webhook.url===CRM_WEBHOOK_URL) {
      const membership=await callTelegram("getChatMember",{chat_id:existing.chat_id,user_id:me.id});
      const isAdmin=["administrator","creator"].includes(membership.status);
      return res.status(200).json({
        success:true,connected:true,group:existing.chat_title||SHOP_GROUP_NAME,
        webhook:true,pending_updates:webhook.pending_update_count||0,
        bot_is_group_admin:isAdmin,
        bot_can_read_all_group_messages:me.can_read_all_group_messages===true,
        webhook_delivery_error:Boolean(webhook.last_error_message),
        webhook_last_error_date:webhook.last_error_date||null
      });
    }
    if(webhook.url && webhook.url!==CRM_WEBHOOK_URL){
      return res.status(409).json({success:false,reason:"existing_different_webhook"});
    }

    let group=existing?{id:existing.chat_id,title:existing.chat_title}:null;
    // The following two candidates come from the Telegram Web group ID in the user's screenshot.
    // Always verify the returned chat title and type before binding.
    if(!group){
      for(const id of ["-1005464791822","-5464791822"]){
        try {
          const chat=await callTelegram("getChat",{chat_id:id});
          if(chat && String(chat.title||"").trim()===SHOP_GROUP_NAME && ["group","supergroup"].includes(chat.type)){
            group={id:chat.id,title:chat.title};
            break;
          }
        }catch{/* Candidate may not map to the Bot API chat ID. */}
      }
    }
    if(!group) {
      const updates=await callTelegram("getUpdates",{limit:100,timeout:0,allowed_updates:["message","my_chat_member","chat_member"]});
      const chats=updates.map(u=>u.message?.chat||u.my_chat_member?.chat||u.chat_member?.chat)
        .filter(c=>c && c.title===SHOP_GROUP_NAME && ["group","supergroup"].includes(c.type));
      const ids=[...new Set(chats.map(c=>String(c.id)))];
      if(ids.length===1)group={id:ids[0],title:SHOP_GROUP_NAME};
    }
    if(!group){
      return res.status(200).json({success:false,connected:false,reason:"group_not_identified",bot:me.username});
    }
    const result=await callTelegram("setWebhook",{
      url:CRM_WEBHOOK_URL,
      secret_token:telegramWebhookSecret(),
      allowed_updates:["message","channel_post","my_chat_member"],
      drop_pending_updates:false,
      max_connections:10
    });
    if(result!==true)throw Error("Telegram did not accept webhook");
    const {error:saveError}=await db.from("telegram_crm_settings").upsert({
      id:1,chat_id:String(group.id),chat_title:group.title,bot_username:me.username,webhook_connected_at:new Date().toISOString()
    },{onConflict:"id"});
    if(saveError)throw saveError;
    return res.status(200).json({success:true,connected:true,group:group.title,webhook:true});
  }catch(e){
    console.error("TELEGRAM CRM SETUP",String(e.message).slice(0,200));
    return res.status(500).json({success:false,reason:"setup_error"});
  }
}
