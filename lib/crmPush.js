import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const db=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY);
const raw=(s)=>Buffer.from(s.replace(/-/g,"+").replace(/_/g,"/"),"base64");
const b64=b=>Buffer.from(b).toString("base64url");
const extract=(salt,key)=>crypto.createHmac("sha256",salt).update(key).digest();
function expand(prk,info,length){
  let out=Buffer.alloc(0),last=Buffer.alloc(0),counter=1;
  while(out.length<length){
    last=crypto.createHmac("sha256",prk).update(Buffer.concat([last,Buffer.from(info),Buffer.from([counter++])])).digest();
    out=Buffer.concat([out,last]);
  }
  return out.subarray(0,length);
}
function getVapidHeaders(endpoint){
  const publicBytes=raw(process.env.CRM_VAPID_PUBLIC_KEY||"");
  const privateBytes=raw(process.env.CRM_VAPID_PRIVATE_KEY||"");
  if(publicBytes.length!==65||privateBytes.length!==32)throw Error("VAPID keys not configured");
  const key=crypto.createPrivateKey({key:{kty:"EC",crv:"P-256",x:b64(publicBytes.subarray(1,33)),y:b64(publicBytes.subarray(33,65)),d:b64(privateBytes)},format:"jwk"});
  const url=new URL(endpoint);
  const claims={aud:url.origin,exp:Math.floor(Date.now()/1000)+3600,sub:"mailto:contact@marbredeclasse.com"};
  const header=b64(Buffer.from(JSON.stringify({typ:"JWT",alg:"ES256"})));
  const body=b64(Buffer.from(JSON.stringify(claims)));
  const unsigned=header+"."+body;
  const signature=crypto.sign("sha256",Buffer.from(unsigned),{key,dsaEncoding:"ieee-p1363"});
  return "vapid t="+unsigned+"."+b64(signature)+", k="+process.env.CRM_VAPID_PUBLIC_KEY;
}
export function validPushEndpoint(endpoint){
  try{
    const url=new URL(endpoint);
    return url.protocol==="https:"&&url.username===""&&url.password===""&&(
      url.hostname==="fcm.googleapis.com"||
      url.hostname==="updates.push.services.mozilla.com"||
      url.hostname==="web.push.apple.com"||
      url.hostname.endsWith(".push.apple.com")||
      url.hostname==="wns2-pn1p.notify.windows.com"||
      url.hostname.endsWith(".notify.windows.com")
    );
  }catch{return false;}
}
function encryptedPayload(subscription,text){
  const recipient=raw(subscription.p256dh),auth=raw(subscription.auth_secret);
  if(recipient.length!==65||recipient[0]!==4||auth.length<16)throw Error("Invalid push subscription keys");
  const ecdh=crypto.createECDH("prime256v1");
  const sender=ecdh.generateKeys();
  const secret=ecdh.computeSecret(recipient);
  const keyInfo=Buffer.concat([Buffer.from("WebPush: info\0"),recipient,sender]);
  const ikm=expand(extract(auth,secret),keyInfo,32);
  const salt=crypto.randomBytes(16),prk=extract(salt,ikm);
  const cek=expand(prk,Buffer.from("Content-Encoding: aes128gcm\0"),16);
  const nonce=expand(prk,Buffer.from("Content-Encoding: nonce\0"),12);
  const plain=Buffer.concat([Buffer.from(text),Buffer.from([2])]);
  const cipher=crypto.createCipheriv("aes-128-gcm",cek,nonce);
  const encrypted=Buffer.concat([cipher.update(plain),cipher.final(),cipher.getAuthTag()]);
  const record=Buffer.alloc(5);record.writeUInt32BE(4096,0);record[4]=sender.length;
  return Buffer.concat([salt,record,sender,encrypted]);
}
async function sendToBrowser(subscription,event){
  if(!validPushEndpoint(subscription.endpoint))throw Error("Unexpected push service endpoint");
  const payload=JSON.stringify({title:event.title,body:event.body,link:event.link||"/admin/sales",tag:event.event_key});
  const response=await fetch(subscription.endpoint,{
    method:"POST",headers:{
      Authorization:getVapidHeaders(subscription.endpoint),
      "Content-Type":"application/octet-stream",
      "Content-Encoding":"aes128gcm",TTL:"86400",Urgency:"normal"
    },
    body:encryptedPayload(subscription,payload),
    signal:AbortSignal.timeout(6000)
  });
  if(response.status===404||response.status===410){
    await db.from("crm_push_subscriptions").delete().eq("id",subscription.id);
    return {expired:true};
  }
  if(!response.ok)throw Error("Push service HTTP "+response.status);
  return {sent:true};
}
export async function dispatchPushEvent(event){
  const {data:subscribers,error}=await db.from("crm_push_subscriptions").select("id,endpoint,p256dh,auth_secret")
    .eq("owner_role",event.recipient_role).limit(100);
  if(error)throw error;
  const results=await Promise.allSettled((subscribers||[]).map(s=>sendToBrowser(s,event)));
  const failed=results.filter(r=>r.status==="rejected");
  if(failed.length)console.error("CRM WEB PUSH DELIVERY FAILED",event.id,failed.map(r=>String(r.reason)).slice(0,3));
  if(!failed.length){
    await db.from("crm_push_outbox").update({sent_at:new Date().toISOString(),attempts:(event.attempts||0)+1,last_error:null}).eq("id",event.id);
  }else{
    await db.from("crm_push_outbox").update({attempts:(event.attempts||0)+1,last_error:String(failed[0].reason).slice(0,300)}).eq("id",event.id);
  }
  return {success:failed.length===0,devices:results.length};
}
export async function queueCrmPush(recipient_role,event_key,title,body,link="/admin/sales"){
  if(!["manager","vendeuse_1","vendeuse_2","vendeuse_3","vendeuse_4"].includes(recipient_role))return null;
  const payload={recipient_role,event_key:String(event_key).slice(0,190),title:String(title).slice(0,100),body:String(body).slice(0,220),link};
  const {data,error}=await db.from("crm_push_outbox").upsert(payload,{onConflict:"event_key",ignoreDuplicates:true}).select("*").maybeSingle();
  if(error)throw error;
  if(data)await dispatchPushEvent(data);
  return data?.id||null;
}
export async function processPendingPush(limit=50){
  const {data,error}=await db.from("crm_push_outbox").select("*").is("sent_at",null)
    .lt("attempts",5).order("created_at",{ascending:true}).limit(limit);
  if(error)throw error;
  let sent=0,failed=0;
  for(const item of data||[]){
    const result=await dispatchPushEvent(item);
    if(result.success)sent++;else failed++;
  }
  return {sent,failed};
}
