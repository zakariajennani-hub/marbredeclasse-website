import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import "./SalesAlerts.css";

const formatDay=(d)=>new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Casablanca",year:"numeric",month:"2-digit",day:"2-digit"}).format(d);
export default function SalesAlerts({headers,role}) {
  const [leads,setLeads]=useState([]);
  const [chats,setChats]=useState([]);
  const [permission,setPermission]=useState(typeof Notification==="undefined"?"unsupported":Notification.permission);
  const [open,setOpen]=useState(false);
  const initialized=useRef(false);
  const identity=role||"manager";
  const getKey=(part)=>"marbre_sales_alert_"+identity+"_"+part;
  const poll=useCallback(async()=>{
    if(!role)return;
    try{
      const [ordersResponse,chatsResponse]=await Promise.all([
        fetch("/api/admin-sales",{headers}),
        fetch("/api/admin-whatsapp",{headers})
      ]);
      if(!ordersResponse.ok||!chatsResponse.ok)return;
      const orders=await ordersResponse.json();
      const conversations=await chatsResponse.json();
      if(!orders.success||!conversations.success)return;
      const os=orders.orders||[], cs=conversations.conversations||[];
      setLeads(os);setChats(cs);
      const old=localStorage.getItem(getKey("cursor"));
      const time=Date.now();
      if(!old) {
        localStorage.setItem(getKey("cursor"),String(time));
        initialized.current=true;
        return;
      }
      const cursor=Number(old);
      const today=formatDay(new Date());
      const newlyAssigned=os.filter(q=>{
        const date=role==="manager"?q.created_at:q.crm_assigned_at;
        return date && new Date(date).getTime()>cursor;
      });
      const newlyAssignedChats=cs.filter(c=>{
        const date=role==="manager"?c.created_at:c.crm_assigned_at;
        return date && new Date(date).getTime()>cursor && (role!=="manager"||c.assigned_to===role);
      });
      const due=[
        ...os.filter(q=>q.crm_status==="reportee"&&q.crm_follow_up_date&&q.crm_follow_up_date<=today).map(q=>({id:"order-"+q.id,label:"Commande N°"+q.id,day:q.crm_follow_up_date})),
        ...cs.filter(c=>c.crm_status==="reportee"&&c.follow_up_date&&c.follow_up_date<=today).map(c=>({id:"chat-"+c.wa_id,label:"Conversation "+(c.client_name||c.wa_id),day:c.follow_up_date}))
      ];
      const dueAlerts=due.filter(x=>!localStorage.getItem(getKey("due_"+x.id+"_"+today)));
      if(permission==="granted"&&typeof Notification!=="undefined"){
        const newItems=[...newlyAssigned.map(q=>({label:"Commande N°"+q.id+" reçue ou attribuée",body:q.name||q.phone||"Nouvelle commande"})),
          ...newlyAssignedChats.map(c=>({label:"Nouveau contact WhatsApp",body:c.client_name||c.wa_id}))];
        for(const n of newItems.slice(0,5))new Notification("MARBRE DE CLASSE — "+n.label,{body:n.body,tag:"marbre-inbound"});
        for(const d of dueAlerts.slice(0,5))new Notification("Rappel à effectuer aujourd'hui",{body:d.label+" · "+d.day,tag:"marbre-due-"+d.id});
        dueAlerts.forEach(d=>localStorage.setItem(getKey("due_"+d.id+"_"+today),"1"));
      }
      if(initialized.current || Number.isFinite(cursor))localStorage.setItem(getKey("cursor"),String(time));
      initialized.current=true;
    }catch(error){console.warn("CRM ALERT FETCH",error);}
  },[headers,role,permission]);
  useEffect(()=>{
    poll();
    const interval=setInterval(poll,20000);
    return()=>clearInterval(interval);
  },[poll]);
  const today=formatDay(new Date());
  const due=useMemo(()=>[
    ...leads.filter(q=>q.crm_status==="reportee"&&q.crm_follow_up_date&&q.crm_follow_up_date<=today).map(q=>({id:"q-"+q.id,label:"Commande N°"+q.id,day:q.crm_follow_up_date})),
    ...chats.filter(c=>c.crm_status==="reportee"&&c.follow_up_date&&c.follow_up_date<=today).map(c=>({id:"c-"+c.wa_id,label:c.client_name||c.wa_id,day:c.follow_up_date}))
  ],[leads,chats,today]);
  const unassigned=role==="manager"?
    leads.filter(q=>!q.assigned_to&&q.crm_status==="nouveau"&&!["sold","closed","cancelled"].includes(q.status)).length+chats.filter(c=>!c.assigned_to&&c.crm_status==="nouveau").length:0;
  async function enable() {
    if(typeof Notification==="undefined")return;
    const value=await Notification.requestPermission();
    setPermission(value);
  }
  return <section className="sales-alerts" aria-label="Alertes du centre commercial">
    <div className="sales-alert-heading">
      <strong>🔔 Alertes de suivi</strong>
      <span>{due.length} rappel(s) à traiter{role==="manager"?" · "+unassigned+" non attribué(s)":""}</span>
      <button type="button" onClick={()=>setOpen(!open)}>{open?"Masquer":"Détails"}</button>
      {permission==="default"&&<button type="button" onClick={enable}>Activer les notifications navigateur</button>}
      {permission==="denied"&&<small>Notifications du navigateur bloquées. Les rappels restent visibles ici.</small>}
    </div>
    {open&&<div className="sales-alert-body">
      {due.length?due.slice(0,30).map(item=><p key={item.id}><strong>À rappeler :</strong> {item.label} · {item.day}</p>):<p>Aucun rappel en retard.</p>}
      {role==="manager"&&<p><Link to="/admin/sales">Voir les nouvelles commandes et les attribuer ({unassigned})</Link></p>}
      <small>Alertes dans le tableau de bord tant qu'il est ouvert. Les notifications du navigateur nécessitent votre autorisation et un onglet ouvert.</small>
    </div>}
  </section>;
}
