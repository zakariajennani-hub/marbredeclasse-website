import crypto from "node:crypto";
export const SHOP_GROUP_NAME="marbredeclasseshop Group";
export const SHOP_BOT_USERNAME="marbredeclasseshop_bot";
export const CRM_BOT_USERNAME="MarbreDeClasseCRM_bot";
export const CRM_WEBHOOK_URL="https://www.marbredeclasse.com/api/telegram-shop-webhook";

export function telegramWebhookSecret() {
  const token=process.env.TELEGRAM_CRM_BOT_TOKEN;
  const admin=process.env.ADMIN_API_TOKEN;
  if(!token||!admin)throw Error("Telegram credentials missing");
  return crypto.createHmac("sha256",admin).update("telegram-crm-v1:"+token).digest("hex");
}
export async function callTelegram(method,payload={}){
  const token=process.env.TELEGRAM_CRM_BOT_TOKEN;
  if(!token)throw Error("Telegram Bot token missing");
  const response=await fetch("https://api.telegram.org/bot"+token+"/"+method,{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),
    signal:AbortSignal.timeout(9000)
  });
  const result=await response.json();
  if(!response.ok||!result.ok)throw Error(method+": "+String(result.description||"Telegram API error"));
  return result.result;
}
