// Confirmation template sender. Disabled by default; never sends before Meta approval and explicit activation.
// Does not send promotional messages, and never logs phone numbers or access credentials.
const normalizePhone=value=>{
  let digits=String(value||"").replace(/\D/g,"");
  if(digits.startsWith("00"))digits=digits.slice(2);
  if(digits.startsWith("0"))digits="212"+digits.slice(1);
  if(/^[67]\d{8}$/.test(digits))digits="212"+digits;
  return /^212[67]\d{8}$/.test(digits)?digits:null;
};
const compact=(v,n)=>String(v||"").replace(/[\r\n\t]/g," ").trim().slice(0,n);

export async function sendQuoteConfirmation({quote,phone,clientName,productName}){
  const mode=String(process.env.WHATSAPP_CONFIRMATION_SEND_MODE||"off").toLowerCase();
  if(!["test","live"].includes(mode))return {skipped:true,reason:"disabled"};
  if(process.env.WHATSAPP_CONFIRMATION_APPROVED!=="true")return {skipped:true,reason:"template-not-approved"};
  if(process.env.WHATSAPP_CONFIRMATION_WABA_VERIFIED!=="true")return {skipped:true,reason:"waba-not-verified"};
  const to=normalizePhone(phone);
  const testNumber=normalizePhone(process.env.WHATSAPP_CONFIRMATION_TEST_NUMBER);
  if(!to)return {skipped:true,reason:"invalid-number"};
  if(mode==="test"&&(!testNumber||to!==testNumber))return {skipped:true,reason:"not-test-number"};
  const token=process.env.WHATSAPP_ACCESS_TOKEN;
  const sender=process.env.WHATSAPP_PHONE_NUMBER_ID;
  if(!token||!sender)return {skipped:true,reason:"whatsapp-not-configured"};
  const templateName=String(process.env.WHATSAPP_CONFIRMATION_TEMPLATE_NAME||"mdc_demande_confirmation_v1");
  const language=String(process.env.WHATSAPP_CONFIRMATION_TEMPLATE_LANGUAGE||"fr");
  if(templateName!=="mdc_demande_confirmation_v1"||language!=="fr")return {skipped:true,reason:"wrong-template-config"};
  const body={
    messaging_product:"whatsapp",
    recipient_type:"individual",
    to,
    type:"template",
    template:{name:templateName,language:{code:language},components:[{
      type:"body",parameters:[
        {type:"text",text:compact(clientName,80)||"Client"},
        {type:"text",text:compact(productName,190)||"votre demande"}
      ]
    }]}
  };
  const response=await fetch("https://graph.facebook.com/v23.0/"+encodeURIComponent(sender)+"/messages",{
    method:"POST",
    headers:{"Authorization":"Bearer "+token,"Content-Type":"application/json"},
    body:JSON.stringify(body),
    signal:AbortSignal.timeout(8000)
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok||result.error||!result.messages?.[0]?.id){
    const err=new Error("WhatsApp confirmation template delivery request failed");
    err.code=result.error?.code||response.status;
    throw err;
  }
  return {sent:true,messageId:result.messages[0].id,quoteId:quote?.id};
}
