// Server-only verification. Never expose TURNSTILE_SECRET_KEY to the browser or logs.
// Required mode is enabled separately after a successful end-to-end rollout.
export const turnstileRequired=()=>process.env.TURNSTILE_REQUIRED==="true";

const PRODUCTION_HOSTS=new Set(["marbredeclasse.com","www.marbredeclasse.com"]);
const isTestSecret=secret=>secret==="1x0000000000000000000000000000000AA";

export async function verifyTurnstileRequest({token,requestId}={}){
  const required=turnstileRequired();
  const secret=String(process.env.TURNSTILE_SECRET_KEY||"");
  const response=typeof token==="string"?token.trim():"";
  if(!secret){
    if(required)return {ok:false,status:503,reason:"missing-config"};
    return {ok:true,reason:"not-configured"};
  }
  if(!response){
    if(required)return {ok:false,status:403,reason:"missing-token"};
    return {ok:true,reason:"not-provided"};
  }
  if(response.length>2048)return {ok:!required,status:403,reason:"invalid-length"};
  try{
    const body={secret,response};
    if(typeof requestId==="string"&&/^[a-f0-9-]{36}$/i.test(requestId))body.idempotency_key=requestId;
    const upstream=await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify",{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify(body),
      signal:AbortSignal.timeout(6000)
    });
    if(!upstream.ok)throw Error("upstream-unavailable");
    const result=await upstream.json();
    const allowedHostname=PRODUCTION_HOSTS.has(String(result.hostname||"").toLowerCase());
    const testHostAllowed=process.env.VERCEL_ENV==="preview" &&
      (/\\.vercel\\.app$/.test(String(result.hostname||""))||isTestSecret(secret));
    const verified=result.success===true&&(allowedHostname||testHostAllowed);
    if(verified)return {ok:true,reason:"verified"};
    // In observation mode, record the result without stopping legitimate traffic.
    return {ok:!required,status:403,reason:"verification-failed"};
  }catch{
    return {ok:!required,status:503,reason:"verification-unavailable"};
  }
}
