import { useCallback,useEffect,useMemo,useState } from "react";
import {Link} from "react-router-dom";
import "./SalesAlerts.css";

const formatDay=d=>{
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:"Africa/Casablanca",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(d);
  return ["year","month","day"].map(type=>parts.find(p=>p.type===type)?.value).join("-");
};
const base64ToBytes=key=>{
  const base64=key.replace(/-/g,"+").replace(/_/g,"/");
  const raw=atob(base64.padEnd(Math.ceil(base64.length/4)*4,"="));
  return Uint8Array.from(raw,c=>c.charCodeAt(0));
};
export default function SalesAlerts({headers,role}){
  const [leads,setLeads]=useState([]),[chats,setChats]=useState([]);
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false);
  const [pushEnabled,setPushEnabled]=useState(false),[pushSupported,setPushSupported]=useState(true);
  const [message,setMessage]=useState(""),[deviceCount,setDeviceCount]=useState(0);
  const request=useCallback(async(options={})=>{
    const response=await fetch("/api/crm-push",{
      ...options,headers:{...headers,...(options.body?{"Content-Type":"application/json"}:{})}
    });
    const data=await response.json();
    if(!response.ok||!data.success)throw Error(data.message||"Erreur des notifications");
    return data;
  },[headers]);
  useEffect(()=>{
    let cancelled=false;
    (async()=>{
      const supported=typeof window!=="undefined"&&"serviceWorker" in navigator&&
        "PushManager" in window&&"Notification" in window&&window.isSecureContext;
      if(!supported){if(!cancelled)setPushSupported(false);return;}
      try{
        const registered=await navigator.serviceWorker.getRegistration("/admin/");
        const subscription=registered?await registered.pushManager.getSubscription():null;
        const config=await request();
        if(!cancelled)setDeviceCount(config.deviceCount);
        if(subscription){
          const status=await request({method:"POST",body:JSON.stringify({action:"status",endpoint:subscription.endpoint})});
          if(!cancelled)setPushEnabled(status.subscribed);
        }else if(!cancelled)setPushEnabled(false);
      }catch(e){if(!cancelled)setMessage(e.message);}
    })();
    return()=>{cancelled=true;};
  },[request]);

  const poll=useCallback(async()=>{
    if(!role)return;
    try{
      const [a,b]=await Promise.all([
        fetch("/api/admin-sales",{headers}),
        fetch("/api/admin-whatsapp",{headers})
      ]);
      if(!a.ok||!b.ok)return;
      const orders=await a.json(),conversations=await b.json();
      if(orders.success)setLeads(orders.orders||[]);
      if(conversations.success)setChats(conversations.conversations||[]);
    }catch(error){console.warn("CRM ALERT FETCH",error);}
  },[headers,role]);
  useEffect(()=>{
    poll();const interval=setInterval(poll,20000);
    return()=>clearInterval(interval);
  },[poll]);
  async function enablePush(){
    setBusy(true);setMessage("");
    try{
      if(!pushSupported)throw Error("Ce navigateur ne prend pas en charge les notifications Push.");
      const permission=await Notification.requestPermission();
      if(permission!=="granted")throw Error("Autorisez les notifications dans les paramètres du navigateur.");
      const config=await request();
      const worker=await navigator.serviceWorker.register("/sw-sales.js",{scope:"/admin/"});
      await navigator.serviceWorker.ready;
      let subscription=await worker.pushManager.getSubscription();
      if(!subscription)subscription=await worker.pushManager.subscribe({
        userVisibleOnly:true,applicationServerKey:base64ToBytes(config.publicKey)
      });
      await request({method:"POST",body:JSON.stringify({action:"subscribe",subscription:subscription.toJSON()})});
      setPushEnabled(true);setDeviceCount(config.deviceCount+1);
      setMessage("Notifications Push actives sur cet appareil, même lorsque la page est fermée.");
    }catch(e){setMessage("Activation impossible : "+e.message);}
    finally{setBusy(false);}
  }
  async function disablePush(){
    setBusy(true);setMessage("");
    try{
      const registered=await navigator.serviceWorker.getRegistration("/admin/");
      const subscription=registered?await registered.pushManager.getSubscription():null;
      if(subscription){
        await request({method:"POST",body:JSON.stringify({action:"unsubscribe",endpoint:subscription.endpoint})});
        await subscription.unsubscribe();
      }
      setPushEnabled(false);setMessage("Notifications Push désactivées sur cet appareil.");
    }catch(e){setMessage("Désactivation : "+e.message);}
    finally{setBusy(false);}
  }
  async function testPush(){
    setBusy(true);setMessage("");
    try{
      await request({method:"POST",body:JSON.stringify({action:"test"})});
      setMessage("Notification de test demandée. Vérifiez le centre de notifications.");
    }catch(e){setMessage("Test impossible : "+e.message);}
    finally{setBusy(false);}
  }
  const today=formatDay(new Date());
  const due=useMemo(()=>[
    ...leads.filter(q=>q.crm_status==="reportee"&&q.crm_follow_up_date&&q.crm_follow_up_date<=today).map(q=>({id:"q-"+q.id,label:"Commande N°"+q.id,day:q.crm_follow_up_date})),
    ...chats.filter(c=>c.crm_status==="reportee"&&c.follow_up_date&&c.follow_up_date<=today).map(c=>({id:"c-"+c.wa_id,label:c.client_name||c.wa_id,day:c.follow_up_date}))
  ],[leads,chats,today]);
  const unassigned=role==="manager"?
    leads.filter(q=>!q.assigned_to&&q.crm_status==="nouveau"&&!["sold","closed","cancelled"].includes(q.status)).length+
    chats.filter(c=>!c.assigned_to&&c.crm_status==="nouveau").length:0;
  if(pushEnabled) return null;
  return <section className="sales-alerts" aria-label="Alertes commerciales et notifications Push">
    <div className="sales-alert-heading">
      <strong>🔔 Notifications Push</strong>
      <span>{due.length} rappel(s) à traiter{role==="manager"?" · "+unassigned+" nouveau(x) non attribué(s)":""}</span>
      <button type="button" onClick={()=>setOpen(!open)}>{open?"Masquer":"Détails"}</button>
      {pushSupported?(pushEnabled?
        <><button type="button" disabled={busy} onClick={testPush}>Tester Push</button>
        <button type="button" disabled={busy} onClick={disablePush}>Désactiver sur cet appareil</button></>:
        <button type="button" disabled={busy} onClick={enablePush}>Activer Push sur cet appareil</button>):
        <small>Ce navigateur ne prend pas en charge Web Push. Essayez Chrome sur Android ou l'application installée sur iPhone.</small>}
    </div>
    {pushEnabled&&<p className="sales-alert-confirm">✅ Push activé pour votre compte sur cet appareil.</p>}
    {message&&<p className="sales-alert-message" role="status">{message}</p>}
    {open&&<div className="sales-alert-body">
      {due.length?due.slice(0,30).map(item=><p key={item.id}><strong>À rappeler :</strong> {item.label} · {item.day}</p>):<p>Aucun rappel en retard.</p>}
      {role==="manager"&&<p><Link to="/admin/sales">Distribuer les demandes non attribuées ({unassigned})</Link></p>}
      <small>Push : nouvelles demandes pour le directeur, nouvelles attributions pour les vendeuses, rappels programmés chaque jour. Les notifications s'affichent même avec la page fermée si le système autorise les notifications du navigateur.</small>
    </div>}
  </section>;
}
