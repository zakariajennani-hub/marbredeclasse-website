import { useEffect, useState } from "react";
import { getClarityConsentDecision, setClarityConsent, isClarityLoaded } from "../utils/clarity.js";
import { getMarketingConsentDecision, setMeasurementPreference, trackPageView } from "../utils/analytics.js";

const labels = {
  fr: {title:"Mesure d’audience et publicité", text:"Votre choix ne change pas votre possibilité de commander. Les libellés généraux de campagne servent à nos statistiques internes. La mesure limitée autorise uniquement des signaux techniques à Google, sans cookies publicitaires ni données de contact. La mesure complète autorise aussi Meta et Google à mesurer les conversions et personnaliser les annonces.", limited:"Google · mesure limitée", full:"Meta + Google", none:"Tout refuser", clarity:"Autoriser Microsoft Clarity : analyse des clics, du défilement et des sessions pour améliorer le site.", clarityOnly:"Clarity uniquement", privacy:"Confidentialité", settings:"Préférences de confidentialité", restart:"Changer une préférence déjà active recharge la page.", selected:"Mesure", active:"Complète", light:"Google limitée", off:"Désactivée", unset:"Non sélectionnée"},
  ar: {title:"قياس الزيارات والإعلانات", text:"اختيارك لا يمنع الطلب. نستخدم أسماء الحملات العامة لإحصائياتنا الداخلية. القياس المحدود يسمح بإشارات تقنية إلى Google دون ملفات إعلانية أو بيانات التواصل. القياس الكامل يسمح أيضًا لـ Meta وGoogle بقياس التحويلات وتخصيص الإعلانات.", limited:"Google · قياس محدود", full:"Meta + Google", none:"رفض الكل", clarity:"السماح لـ Microsoft Clarity بتحليل النقرات والتمرير والجلسات لتحسين الموقع.", clarityOnly:"Clarity فقط", privacy:"الخصوصية", settings:"خيارات الخصوصية", restart:"تغيير خيار فعّال يعيد تحميل الصفحة.", selected:"القياس", active:"كامل", light:"Google محدود", off:"متوقف", unset:"غير محدد"},
};
const eventName="mdc-measurement-preference";
const openEvent="mdc-open-preferences";
export const openMeasurementPreferences = () => window.dispatchEvent(new Event(openEvent));
export function MeasurementStatus({ar=false}) {
  const [choice,setChoice]=useState(getMarketingConsentDecision);
  useEffect(()=>{
    const update=()=>setChoice(getMarketingConsentDecision());
    window.addEventListener(eventName,update);return()=>window.removeEventListener(eventName,update);
  },[]);
  const t=labels[ar?"ar":"fr"];
  return <div style={{fontSize:13,lineHeight:1.5,color:"inherit"}}>{t.selected} : {choice==="accepted"?t.active:choice==="limited"?t.light:choice==="declined"?t.off:t.unset}.{" "}
    <button type="button" onClick={openMeasurementPreferences} style={{border:0,background:"transparent",padding:0,textDecoration:"underline",font:"inherit",color:"inherit",cursor:"pointer"}}>{t.settings}</button>.
  </div>;
}
export default function MeasurementPreferences({ar=false,onChange,trackOnChange=true}) {
  const [choice,setChoice]=useState(getMarketingConsentDecision);
  const [clarity,setClarity]=useState(()=>getClarityConsentDecision()==="accepted");
  const [open,setOpen]=useState(()=>getMarketingConsentDecision()===null||getClarityConsentDecision()===null);
  useEffect(()=>{
    const show=()=>{setClarity(getClarityConsentDecision()==="accepted");setOpen(true);};
    window.addEventListener(openEvent,show);return()=>window.removeEventListener(openEvent,show);
  },[]);
  const t=labels[ar?"ar":"fr"];
  function decide(next,allowClarity=clarity) {
    const previous=getMarketingConsentDecision();
    const previousClarity=getClarityConsentDecision();
    const wasLoaded=isClarityLoaded();
    const current=previous===next?previous:setMeasurementPreference(next);
    setClarity(setClarityConsent(allowClarity));
    setChoice(current);setOpen(false);
    window.dispatchEvent(new Event(eventName));
    if(previous!==next)onChange?.(current);
    // Leaving already-loaded third-party scripts behind could bypass the new preference.
    if((previous!==next&&(previous==="accepted"||previous==="limited"))||(wasLoaded&&previousClarity==="accepted"&&!allowClarity)) {window.location.reload();return;}
    if(trackOnChange&&previous!==next)trackPageView();
  }
  if(!open)return <button type="button" onClick={()=>setOpen(true)} style={{position:"fixed",bottom:12,left:12,zIndex:1000,background:"#fffdf7",color:"#3e4932",border:"1px solid #a9b19e",borderRadius:20,padding:"7px 12px",fontSize:11,cursor:"pointer"}}>{t.settings}</button>;
  return <aside aria-label={t.title} style={{position:"fixed",bottom:0,left:0,right:0,zIndex:10000,background:"#fffdf7",color:"#30372b",borderTop:"1px solid #d4d9cc",boxShadow:"0 -6px 24px #292d2619",padding:"14px max(16px,5vw)",font:"14px/1.45 system-ui,sans-serif"}}>
    <strong>{t.title}</strong><p style={{margin:"5px 0 10px"}}>{t.text} <a href="/politique-confidentialite" target="_blank" rel="noopener noreferrer" style={{textDecoration:"underline",color:"inherit"}}>{t.privacy}</a>.</p>
    <label style={{display:"flex",alignItems:"center",gap:8,marginBottom:10}}><input type="checkbox" checked={clarity} onChange={e=>setClarity(e.target.checked)}/>{t.clarity}</label>
    <div style={{display:"flex",flexWrap:"wrap",gap:8}}>
      {[["declined",t.none],["limited",t.limited],["accepted",t.full]].map(([value,label])=><button key={value} type="button" aria-pressed={choice===value} onClick={()=>decide(value,value==="declined"?false:clarity)} style={{border:"1px solid #536149",borderRadius:8,padding:"9px 13px",background:choice===value?"#e9ecdf":"white",color:"#37432e",font:"inherit",cursor:"pointer"}}>{label}</button>)}
      <button type="button" onClick={()=>decide("declined",true)} style={{border:"1px solid #536149",borderRadius:8,padding:"9px 13px",background:"white",color:"#37432e",font:"inherit",cursor:"pointer"}}>{t.clarityOnly}</button>
    </div>
    {(choice==="accepted"||choice==="limited")&&<small>{t.restart}</small>}
  </aside>;
}
