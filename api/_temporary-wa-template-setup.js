// Temporary, administrator-authorized, TEMPLATE-ONLY setup tool.
// Never sends customer messages and never returns WhatsApp credentials.
// Remove this endpoint and its WA_TEMPLATE_SETUP_TOKEN environment variable after setup.
import {timingSafeEqual} from "node:crypto";
const ACCOUNT="Marbre de classe - Pedro";
const BUSINESS_ID="200747447684751";
const TEMPLATE="mdc_demande_confirmation_v1";
const LANGUAGE="fr";
const clean=v=>String(v||"").normalize("NFKC").trim().toLowerCase();
const same=(a,b)=>{const x=Buffer.from(String(a||"")),y=Buffer.from(String(b||""));return x.length>0&&x.length===y.length&&timingSafeEqual(x,y);};
const reply=(res,status,data)=>res.status(status).json(data);
async function graph(path,method="GET",payload){
  const token=process.env.WHATSAPP_ACCESS_TOKEN;
  const response=await fetch("https://graph.facebook.com/v23.0"+path,{
    method,
    headers:{"Authorization":"Bearer "+token,...(payload?{"Content-Type":"application/json"}:{})},
    ...(payload?{body:JSON.stringify(payload)}:{}),
    signal:AbortSignal.timeout(10000)
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok||result.error){
    return {ok:false,status:response.status,code:result.error?.code||null,message:String(result.error?.message||"Graph API error").slice(0,200)};
  }
  return {ok:true,data:result};
}
async function listAccounts(){
  const categories=["owned_whatsapp_business_accounts","client_whatsapp_business_accounts"];
  const results=[],errors=[];
  for(const category of categories){
    const res=await graph("/"+BUSINESS_ID+"/"+category+"?fields=id,name&limit=100");
    if(res.ok)results.push(...(res.data.data||[]).map(x=>({...x,relationship:category})));
    else errors.push({scope:category,code:res.code,status:res.status});
  }
  return {accounts:results.filter((v,i,a)=>a.findIndex(x=>x.id===v.id)===i),errors};
}
export default async function handler(req,res){
  res.setHeader("Cache-Control","no-store");
  if(req.method!=="POST")return reply(res,405,{success:false,error:"method-not-allowed"});
  const pass=process.env.WA_TEMPLATE_SETUP_TOKEN;
  if(!pass||!same(req.headers["x-mdc-setup-key"],pass))return reply(res,403,{success:false,error:"forbidden"});
  if(!process.env.WHATSAPP_ACCESS_TOKEN||!process.env.WHATSAPP_PHONE_NUMBER_ID)return reply(res,503,{success:false,error:"whatsapp-config-missing"});
  const action=req.body?.action;
  if(!["probe","submit"].includes(action))return reply(res,400,{success:false,error:"unsupported-action"});
  try{
    const phone=await graph("/"+encodeURIComponent(process.env.WHATSAPP_PHONE_NUMBER_ID)+"?fields=id,display_phone_number,verified_name");
    const {accounts,errors}=await listAccounts();
    const target=accounts.find(a=>clean(a.name)===clean(ACCOUNT));
    if(!target)return reply(res,200,{success:true,found:false,phoneReadable:phone.ok,phoneVerifiedName:phone.ok?phone.data.verified_name:null,
      accounts:accounts.map(a=>({name:a.name})),lookupErrors:errors});
    const numbers=await graph("/"+target.id+"/phone_numbers?fields=id,display_phone_number,verified_name&limit=100");
    const paired=numbers.ok&&(numbers.data.data||[]).some(n=>String(n.id)===String(process.env.WHATSAPP_PHONE_NUMBER_ID));
    const existing=await graph("/"+target.id+"/message_templates?fields=name,language,status,category&limit=100");
    const match=existing.ok?(existing.data.data||[]).find(t=>t.name===TEMPLATE&&t.language===LANGUAGE):null;
    const base={success:true,found:true,account:target.name,phonePaired:paired,template:match?{id:match.id,status:match.status,category:match.category}:null,
      phoneReadError:phone.ok?null:phone.code,templateReadError:existing.ok?null:existing.code,numberReadError:numbers.ok?null:numbers.code};
    if(action==="probe")return reply(res,200,base);
    if(!paired||!phone.ok||!existing.ok)return reply(res,409,{...base,success:false,error:"account-or-phone-not-verified"});
    if(match)return reply(res,200,{...base,alreadyExists:true});
    const payload={name:TEMPLATE,language:LANGUAGE,category:"UTILITY",allow_category_change:false,
      components:[
        {type:"BODY",text:"Bonjour {{1}}, vous avez effectué une demande concernant {{2}} auprès de MARBRE DE CLASSE. Merci de confirmer si cette demande provient bien de vous. Si vous n'êtes pas à l'origine de cette demande, choisissez la deuxième réponse.",example:{body_text:[["Ahmed","une table en marbre"]]}},
        {type:"BUTTONS",buttons:[
          {type:"QUICK_REPLY",text:"Je confirme ma demande"},
          {type:"QUICK_REPLY",text:"Je n'ai rien demandé"}
        ]}
      ]};
    const created=await graph("/"+target.id+"/message_templates","POST",payload);
    if(!created.ok)return reply(res,502,{...base,success:false,error:"meta-rejected-template",metaCode:created.code,metaMessage:created.message});
    return reply(res,200,{...base,created:true,template:{id:created.data.id,status:created.data.status||"PENDING",category:created.data.category||"UTILITY"}});
  }catch(e){return reply(res,502,{success:false,error:"meta-connection-failed",reason:String(e).slice(0,120)});}
}
