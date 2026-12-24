// Look up official advertising names server-side; never expose advertising access tokens.
const numericId=value=>/^\d{9,25}$/.test(String(value||"").trim());
const cleanName=value=>String(value||"").trim().slice(0,200);
const missCooldown=new Map();
const canTry=key=>{
  const now=Date.now();
  if((missCooldown.get(key)||0)>now)return false;
  missCooldown.set(key,now+20*60*1000);
  if(missCooldown.size>1000)missCooldown.clear();
  return true;
};
function sourcePlatform(q){
  const source=String(q.crm_ad_source||q.utm_source||"").trim().toLowerCase();
  if(["fb","ig","meta","facebook","instagram","facebook_ads","instagram_ads","meta_ads"].includes(source))return "meta";
  if(["google","google_ads","googleads","gads","adwords","youtube"].includes(source))return "google";
  if(q.gclid||q.gbraid||q.wbraid)return "google";
  if(q.fbclid||q.fbc)return "meta";
  return null;
}
function attributionIds(q){
  const platform=sourcePlatform(q);
  const ad=String(q.crm_ad_id||"").trim();
  const campaign=String(q.crm_ad_campaign||q.utm_campaign||"").trim();
  const adId=numericId(ad)?ad:null;
  const campaignId=numericId(campaign)?campaign:null;
  if(!platform&&!adId&&!campaignId&&!campaign)return null;
  return {platform:platform||null,adId,campaignId,utmCampaign:campaign};
}
async function resolveMeta(id,type){
  const token=process.env.META_ACCESS_TOKEN;
  if(!token||!canTry("meta:"+id))return null;
  try{
    const fields=type==="ad"?"id,name,campaign{id,name}":"id,name";
    const response=await fetch("https://graph.facebook.com/v23.0/"+id+"?fields="+encodeURIComponent(fields),{
      headers:{"Authorization":"Bearer "+token},
      signal:AbortSignal.timeout(3200)
    });
    if(!response.ok)return null;
    const data=await response.json();
    if(String(data.id)!==id||!cleanName(data.name))return null;
    return {platform:"meta",object_id:id,object_type:type,object_name:cleanName(data.name),
      campaign_id:type==="ad"?String(data.campaign?.id||"")||null:id,
      campaign_name:type==="ad"?cleanName(data.campaign?.name)||null:cleanName(data.name),
      verified_source:"meta_graph_api"};
  }catch{return null;}
}
async function resolveGoogleCampaigns(ids){
  if(!ids.length)return [];
  const env=process.env;
  const customer=String(env.GOOGLE_ADS_CUSTOMER_ID||"").replace(/\D/g,"");
  if(!customer||!env.GOOGLE_ADS_CLIENT_ID||!env.GOOGLE_ADS_CLIENT_SECRET||
     !env.GOOGLE_ADS_REFRESH_TOKEN||!env.GOOGLE_ADS_DEVELOPER_TOKEN)return [];
  const candidates=ids.filter(id=>canTry("google:"+id)).slice(0,30);
  if(!candidates.length)return [];
  try{
    const oauth=await fetch("https://oauth2.googleapis.com/token",{
      method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},
      body:new URLSearchParams({client_id:env.GOOGLE_ADS_CLIENT_ID,
        client_secret:env.GOOGLE_ADS_CLIENT_SECRET,refresh_token:env.GOOGLE_ADS_REFRESH_TOKEN,
        grant_type:"refresh_token"}),
      signal:AbortSignal.timeout(3200)
    });
    if(!oauth.ok)return [];
    const access=(await oauth.json()).access_token;
    if(!access)return [];
    const headers={"Authorization":"Bearer "+access,
      "developer-token":env.GOOGLE_ADS_DEVELOPER_TOKEN,
      "Content-Type":"application/json"};
    if(env.GOOGLE_ADS_LOGIN_CUSTOMER_ID)headers["login-customer-id"]=String(env.GOOGLE_ADS_LOGIN_CUSTOMER_ID).replace(/\D/g,"");
    const google=await fetch("https://googleads.googleapis.com/v24/customers/"+customer+"/googleAds:searchStream",{
      method:"POST",headers,
      body:JSON.stringify({query:"SELECT campaign.id, campaign.name FROM campaign WHERE campaign.id IN ("+candidates.join(",")+")"}),
      signal:AbortSignal.timeout(4000)
    });
    if(!google.ok)return [];
    const pages=await google.json();
    return (Array.isArray(pages)?pages:[]).flatMap(page=>page.results||[]).map(row=>({
      platform:"google",object_id:String(row.campaign?.id||""),
      object_type:"campaign",object_name:cleanName(row.campaign?.name),
      campaign_id:String(row.campaign?.id||""),campaign_name:cleanName(row.campaign?.name),
      verified_source:"google_ads_api"
    })).filter(row=>numericId(row.object_id)&&row.object_name);
  }catch{return [];}
}
// Runs only within an authenticated CRM API route.
export async function enrichCrmAdNames(db,orders){
  if(!Array.isArray(orders)||!orders.length)return orders;
  const requested=new Map();
  for(const order of orders){
    const a=attributionIds(order);
    if(!a)continue;
    const platforms=a.platform?[a.platform]:["meta","google"];
    for(const platform of platforms){
      if(a.adId)requested.set(platform+":"+a.adId,{platform,object_id:a.adId,object_type:"ad",resolve:Boolean(a.platform)});
      if(a.campaignId)requested.set(platform+":"+a.campaignId,
        {platform,object_id:a.campaignId,object_type:"campaign",resolve:Boolean(a.platform)});
    }
  }
  const ids=[...requested.values()].map(x=>x.object_id);
  const known=new Map();
  if(ids.length){
    const {data,error}=await db.from("crm_ad_name_lookup").select("platform,object_id,object_type,object_name,campaign_name")
      .in("object_id",ids.slice(0,500));
    if(error)console.error("CRM AD LABELS",error.code);
    for(const entry of data||[])known.set(entry.platform+":"+entry.object_id,entry);
  }
  const missing=[...requested.entries()].filter(([key,value])=>value.resolve&&!known.has(key)).map(([,value])=>value);
  if(missing.length){
    const meta=missing.filter(x=>x.platform==="meta").slice(0,8);
    const google=missing.filter(x=>x.platform==="google"&&x.object_type==="campaign").map(x=>x.object_id);
    const [metaResult,googleResult]=await Promise.all([
      Promise.all(meta.map(x=>resolveMeta(x.object_id,x.object_type))),
      resolveGoogleCampaigns(google)
    ]);
    const results=[...metaResult.filter(Boolean),...googleResult];
    for(const item of results)known.set(item.platform+":"+item.object_id,item);
    if(results.length){
      const {error}=await db.from("crm_ad_name_lookup").upsert(results,{onConflict:"platform,object_id"});
      if(error)console.error("CRM AD NAME CACHE",error.code);
    }
  }
  return orders.map(order=>{
    const a=attributionIds(order);
    if(!a)return {...order,crm_ad_name:null,crm_campaign_name:null,crm_ad_platform:null};
    const lookup=id=>{
      if(!id)return null;
      if(a.platform)return known.get(a.platform+":"+id)||null;
      return known.get("meta:"+id)||known.get("google:"+id)||null;
    };
    const ad=lookup(a.adId);
    const campaign=lookup(a.campaignId);
    const inferredPlatform=a.platform||ad?.platform||campaign?.platform||null;
    const adName=ad?.object_type==="ad"?ad.object_name:null;
    const campaignName=campaign?.campaign_name||campaign?.object_name||ad?.campaign_name||null;
    const utmLabel=!campaignName&&!numericId(a.utmCampaign)?cleanName(a.utmCampaign)||null:null;
    return {...order,crm_ad_platform:inferredPlatform,crm_ad_name:adName||null,
      crm_campaign_name:campaignName||null,crm_campaign_utm_label:utmLabel};
  });
}
