import {useEffect,useMemo,useRef,useState} from "react";
import "./SalesFollowUpQueue.css";
import {salesCycleForToday,moroccoDateOf,saleCycleStart,salesCycleForDay} from "../../lib/crmSalesCycles.js";

const LABELS={
  nouveau:"Nouveau",interesse:"Intéressé",pas_interesse:"Pas intéressé",
  a_rappeler:"À rappeler",pas_reponse:"Pas de réponse",reportee:"Reportée",
  confirmee:"Confirmée",vendue:"Vendue",annulee:"Annulée",
  commande_faute:"Commande erronée",doublon:"Doublon",en_attente:"En attente",
  en_production:"En production",livree:"Livrée"
};
const REASONS=[
  ["prix","Prix trop élevé"],["livraison","Livraison"],
  ["couleur","Couleur"],["personnalisation","Personnalisation"],["autre","Autre"]
];
const FAST=[
  ["confirmee","✅ Confirmée"],["vendue","💰 Vendue"],
  ["pas_reponse","📵 Pas de réponse"],["reportee","📅 Reportée"],
  ["annulee","❌ Annulée"],["interesse","⭐ Intéressé"]
];
const PENDING=new Set(["nouveau","interesse","pas_reponse","a_rappeler","reportee","en_attente"]);
const STATUS_OPTIONS=[["pending","À traiter / à rappeler"],["all","Toutes les commandes"],["sales","Ventes réalisées (Vendue + Livrée)"],...Object.entries(LABELS)];
const CURRENT_CYCLE=salesCycleForToday();
const makeCycleOptions=()=>{
  const options=[];
  let cursor=new Date(CURRENT_CYCLE.start+"T12:00:00Z");
  for(let i=0;i<12;i++){
    const start=cursor.toISOString().slice(0,10);
    const end=new Date(Date.UTC(cursor.getUTCFullYear(),cursor.getUTCMonth()+1,17)).toISOString().slice(0,10);
    options.push({value:start,from:start,to:end,label:start+" → "+end+" (18→17)"});
    cursor=new Date(Date.UTC(cursor.getUTCFullYear(),cursor.getUTCMonth()-1,18,12));
  }
  options.push({value:"historical-launch",from:"2026-11-17",to:"2026-12-17",label:"17/11/2026 → 17/12/2026 · période historique"});
  return options;
};
const CYCLE_OPTIONS=makeCycleOptions();
const cash=n=>Number(n||0).toLocaleString("fr-FR")+" DH";
const localPhone=value=>{
  let n=String(value||"").replace(/\D/g,"");
  if(n.startsWith("00"))n=n.slice(2);
  if(n.startsWith("212")&&n.length===12)return "0"+n.slice(3);
  return n;
};
const internationalPhone=value=>{
  let n=String(value||"").replace(/\D/g,"");
  if(n.startsWith("00"))n=n.slice(2);
  if(/^0[67]\d{8}$/.test(n))n="212"+n.slice(1);
  if(/^[67]\d{8}$/.test(n))n="212"+n;
  return /^212\d{9}$/.test(n)?n:null;
};
const day=()=>new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
const priority=q=>q.crm_status==="nouveau"?0:q.crm_status==="a_rappeler"||
  (q.crm_status==="reportee"&&q.crm_follow_up_date&&q.crm_follow_up_date<=day())?1:
  PENDING.has(q.crm_status)?2:3;

export default function SalesFollowUpQueue({orders,request,refresh,canEdit,staffName="FARIDA",externalFilter=null,onPeriodChange}){
  const [term,setTerm]=useState("");
  const [view,setView]=useState("all");
  const [periodPreset,setPeriodPreset]=useState(CURRENT_CYCLE.start);
  const [from,setFrom]=useState(CURRENT_CYCLE.start);
  const [to,setTo]=useState(CURRENT_CYCLE.end);
  const [limit,setLimit]=useState(30);
  const [selected,setSelected]=useState(null);
  const [status,setStatus]=useState("");
  const [reason,setReason]=useState("");
  const [other,setOther]=useState("");
  const [due,setDue]=useState("");
  const [sale,setSale]=useState("");
  const [saving,setSaving]=useState(false);
  const [feedback,setFeedback]=useState("");
  const [error,setError]=useState("");
  const [localUpdates,setLocalUpdates]=useState({});
  const rootRef=useRef(null);

  const enriched=useMemo(()=>orders.map(q=>localUpdates[q.id]?
    {...q,...localUpdates[q.id]}:q),[orders,localUpdates]);
  // Historical sales were confirmed per distinct phone, even when older duplicate
  // requests used the same phone. Do not ask FARIDA to contact the same historical
  // customer again; leave the older records intact for audit and full-list viewing.
  const historicSoldPhones=useMemo(()=>new Set(enriched.filter(q=>
    q.crm_historical_sale===true&&q.crm_status==="vendue").map(q=>internationalPhone(q.phone)).filter(Boolean)),[enriched]);
  const needsFollowUp=q=>PENDING.has(q.crm_status)&&!(
    q.crm_historical_sale!==true&&q.created_at&&
    String(q.created_at).slice(0,10)<"2026-12-18"&&
    historicSoldPhones.has(internationalPhone(q.phone))
  );
  const pendingCount=enriched.filter(needsFollowUp).length;
  const closedCount=enriched.length-pendingCount;
  const today=day();
  const standardCycle=(from==="2026-11-17"&&to==="2026-12-17")||
    (/^\\d{4}-\\d{2}-18$/.test(from)&&salesCycleForDay(from).end===to);
  const salePeriodDate=q=>{
    if(standardCycle)return q.crm_sales_cycle_start||saleCycleStart(q)||null;
    return q.sale_date?moroccoDateOf(q.sale_date):null;
  };
  const orderDate=q=>{
    if(view==="sales")return salePeriodDate(q);
    if(q.crm_status==="vendue")return salePeriodDate(q)||q.crm_status_updated_at||q.created_at;
    if(["livree","confirmee","annulee","reportee","pas_interesse","pas_reponse","a_rappeler","commande_faute","en_production","en_attente","interesse"].includes(q.crm_status))return q.crm_status_updated_at||q.created_at;
    return q.created_at;
  };
  const dateMatches=q=>{
    const value=orderDate(q);if(!value)return false;
    const date=String(value).slice(0,10);
    return (!from||date>=from)&&(!to||date<=to);
  };
  const sorted=useMemo(()=>{
    const query=term.trim().toLowerCase();
    const digits=query.replace(/\D/g,"");
    return enriched.filter(q=>{
      if(view==="pending"&&!needsFollowUp(q))return false;
      if(view==="sales"&&q.converted_to_sale!==true)return false;
      if(view!=="pending"&&view!=="all"&&view!=="sales"&&q.crm_status!==view)return false;
      if(!dateMatches(q))return false;
      if(!query)return true;
      const target=[q.name,q.product_name,q.crm_campaign_name,q.city,String(q.id),
        q.phone,localPhone(q.phone)].join(" ").toLowerCase();
      return target.includes(query)||(digits.length>=4&&
        String(q.phone||"").replace(/\D/g,"").includes(digits.replace(/^0/,"")));
    }).sort((a,b)=>priority(a)-priority(b)||
      new Date(b.created_at||0)-new Date(a.created_at||0));
  },[enriched,term,view,from,to]);
  const periodStats=useMemo(()=>{
    const inRange=value=>{if(!value)return false;const date=String(value).slice(0,10);return (!from||date>=from)&&(!to||date<=to);};
    const periodOrders=enriched.filter(dateMatches);
    const sales=enriched.filter(q=>q.converted_to_sale===true&&q.sale_amount!==null&&
      inRange(salePeriodDate(q)));
    const delivered=enriched.filter(q=>q.crm_status==="livree"&&inRange(q.crm_status_updated_at));
    return {orders:periodOrders.length,sales:sales.length,revenue:sales.reduce((sum,q)=>sum+Number(q.sale_amount||0),0),delivered:delivered.length};
  },[enriched,from,to,view,standardCycle]);
  const selectedOrder=enriched.find(q=>q.id===selected)||null;
  const canSave=selectedOrder&&canEdit(selectedOrder)&&!selectedOrder.converted_to_sale;

  useEffect(()=>{
    setStatus("");setReason("");setOther("");setDue("");setSale("");setError("");
  },[selected]);
  useEffect(()=>{setLimit(30);},[view,term,from,to]);
  useEffect(()=>{
    if(!externalFilter)return;
    setView(externalFilter.status||"vendue");
    setFrom(externalFilter.from||CURRENT_CYCLE.start);
    setTo(externalFilter.to||CURRENT_CYCLE.end);
    setPeriodPreset(CYCLE_OPTIONS.find(p=>p.from===(externalFilter.from||CURRENT_CYCLE.start)&&p.to===(externalFilter.to||CURRENT_CYCLE.end))?.value||"custom");
    setSelected(null);setLimit(30);setFeedback("");
    requestAnimationFrame(()=>rootRef.current?.scrollIntoView({behavior:"smooth",block:"start"}));
  },[externalFilter?.key]);
  const chooseOrder=id=>{
    setSelected(id);setError("");setFeedback("");
  };
  const openNext=afterId=>{
    const list=sorted.filter(q=>needsFollowUp(q)&&q.id!==afterId);
    if(list.length){
      const pos=sorted.findIndex(q=>q.id===afterId);
      const after=sorted.slice(pos+1).find(q=>needsFollowUp(q)&&q.id!==afterId);
      const next=after||list[0];
      setSelected(next.id);
      const idx=sorted.findIndex(q=>q.id===next.id);
      if(idx>=limit)setLimit(idx+1);
    }else{
      setSelected(null);
      setFeedback("Tous les contacts de cette liste ont une situation enregistrée.");
    }
  };
  const save=async e=>{
    e.preventDefault();
    if(!canSave||!status||saving)return;
    if(status==="vendue"&&!window.confirm("Confirmer une vente réelle pour la commande #"+
      selectedOrder.id+" d'un montant de "+cash(sale)+" ?"))return;
    setSaving(true);setError("");setFeedback("");
    const currentId=selectedOrder.id;
    try{
      const payload={action:"update",id:currentId,status,
        assigned_to:selectedOrder.assigned_to,
        ...(status==="reportee"?{follow_up_date:due}:{}),
        ...(["annulee","pas_interesse","commande_faute"].includes(status)?
          {rejection_reason:reason,rejection_other:reason==="autre"?other:""}:{}),
        ...(status==="vendue"?{sale_amount:sale,confirm_sale:true}:{})
      };
      const response=await request("",{method:"POST",body:JSON.stringify(payload)});
      setLocalUpdates(prev=>({...prev,[currentId]:{
        crm_status:status,crm_follow_up_date:status==="reportee"?due:null,
        converted_to_sale:status==="vendue"?true:selectedOrder.converted_to_sale,
        sale_amount:status==="vendue"?Number(sale):selectedOrder.sale_amount
      }}));
      setFeedback("✓ Commande #"+currentId+" · "+LABELS[status]+" enregistré.");
      await refresh();
      openNext(currentId);
      if(response.googleWarning||response.metaWarning)
        setFeedback("✓ Statut enregistré. "+(response.googleWarning||response.metaWarning));
    }catch(ex){setError(ex.message||"Impossible d'enregistrer le statut.");}
    finally{setSaving(false);}
  };
  return <section ref={rootRef} className="sfq" aria-label="Suivi simplifié des commandes">
    <header className="sfq-header sfq-header-compact">
      <h2>📋 {view==="pending"?"Commandes à traiter":view==="all"?"Toutes les commandes":view==="sales"?"Ventes réalisées":LABELS[view]||"Commandes"} <span>({sorted.length})</span></h2>
    </header>
    <div className="sfq-period-summary">
      <div><strong>{periodStats.orders}</strong><span>Commandes dans la période</span></div>
      <div><strong>{periodStats.sales}</strong><span>Ventes réelles</span></div>
      <div><strong>{cash(periodStats.revenue)}</strong><span>Chiffre d’affaires</span></div>
      <div><strong>{periodStats.delivered}</strong><span>Commandes livrées</span></div>
    </div>
    <div className="sfq-toolbar">
      <label>Statut
        <select value={view} onChange={e=>{setView(e.target.value);setSelected(null);}}>
          {STATUS_OPTIONS.map(([value,name])=><option key={value} value={value}>
            {name}{value==="pending"?" ("+pendingCount+")":value==="all"?" ("+enriched.length+")":""}
          </option>)}
        </select>
      </label>
      <label>Période commerciale
        <select value={periodPreset} onChange={e=>{
          const value=e.target.value;setPeriodPreset(value);
          const preset=CYCLE_OPTIONS.find(p=>p.value===value);
          if(preset){setFrom(preset.from);setTo(preset.to);onPeriodChange?.(preset.from,preset.to);}
        }}>
          {CYCLE_OPTIONS.map(p=><option key={p.value} value={p.value}>{p.label}</option>)}
          <option value="custom">Dates personnalisées</option>
        </select>
      </label>
      <label>Du
        <input type="date" value={from} max={to||undefined} onChange={e=>{setFrom(e.target.value);setPeriodPreset("custom");onPeriodChange?.(e.target.value,to);}}/>
      </label>
      <label>Au
        <input type="date" value={to} min={from||undefined} onChange={e=>{setTo(e.target.value);setPeriodPreset("custom");onPeriodChange?.(from,e.target.value);}}/>
      </label>
      <button type="button" className="sfq-reset-period" onClick={()=>{setFrom(CURRENT_CYCLE.start);setTo(CURRENT_CYCLE.end);setPeriodPreset(CURRENT_CYCLE.start);setView("all");setSelected(null);onPeriodChange?.(CURRENT_CYCLE.start,CURRENT_CYCLE.end);}}>
        Cycle actuel (18→17)
      </button>
      <label>Rechercher
        <input type="search" placeholder="Numéro, client, campagne..." value={term}
          onChange={e=>setTerm(e.target.value)}/>
      </label>

    </div>
    <div className="sfq-grid">
      <div className="sfq-list" aria-label="Liste des clients">
        {sorted.slice(0,limit).map(q=>{
          const phone=internationalPhone(q.phone),active=selected===q.id;
          return <article className={"sfq-client "+(active?"sfq-selected":"")} key={q.id}>
            <div className="sfq-client-main">
              <div className="sfq-name">
                <strong>#{q.id} · {q.name||"Client"}</strong>
                <span className={"sfq-state sfq-state-"+q.crm_status}>{LABELS[q.crm_status]||q.crm_status}</span>
              </div>
              <a className="sfq-phone" href={phone?"tel:+"+phone:undefined} aria-label={"Appeler "+(q.name||"client")}>
                {localPhone(q.phone)||"Numéro manquant"}
              </a>
              <p>{q.product_name||"Produit non précisé"}</p>
              <small>{q.crm_campaign_name||q.crm_source_detail||q.crm_source||"Source non précisée"}</small>
              <small>{q.created_at?new Date(q.created_at).toLocaleDateString("fr-FR"):"Date inconnue"}</small>
            </div>
            <div className="sfq-actions">
              {phone?<a className="sfq-wa" href={"https://wa.me/"+phone}
                target="_blank" rel="noopener noreferrer" onClick={()=>chooseOrder(q.id)}
                aria-label={"Ouvrir WhatsApp pour "+(q.name||"client")}>
                <span aria-hidden="true">◉</span> WhatsApp
              </a>:<span className="sfq-unavailable">Numéro invalide</span>}
              {phone&&<a className="sfq-call" href={"tel:+"+phone}>☎ Appeler</a>}
              <button className="sfq-treat" type="button" onClick={()=>chooseOrder(q.id)}>
                {active?"Sélectionné":"Statut"}
              </button>
            </div>
          </article>;
        })}
        {sorted.length===0&&<p className="sfq-empty">Aucune commande trouvée pour ces critères et cette période.</p>}
        {sorted.length>limit&&<button type="button" className="sfq-more"
          onClick={()=>setLimit(n=>n+30)}>Afficher 30 autres ({sorted.length-limit} restantes)</button>}
      </div>
      <div className={"sfq-editor "+(selectedOrder?"sfq-editor-open":"")} aria-live="polite">
        {!selectedOrder?<div className="sfq-placeholder">
          <strong>Choisissez un client</strong>
          <p>Son numéro et son produit sont déjà dans la liste. Cliquez sur WhatsApp, puis sur « Statut » pour enregistrer le résultat.</p>
          {sorted.length>0&&<button type="button" onClick={()=>chooseOrder(sorted[0].id)}>
            Commencer par la première commande
          </button>}
        </div>:<form onSubmit={save}>
          <div className="sfq-editor-top">
            <button className="sfq-close" aria-label="Fermer" type="button" onClick={()=>setSelected(null)}>×</button>
            <strong>{selectedOrder.name||"Client"} · #{selectedOrder.id}</strong>
            <span>{localPhone(selectedOrder.phone)}</span>
            <small>{selectedOrder.product_name||"Produit non précisé"}</small>
            <p>Statut actuel : <b>{LABELS[selectedOrder.crm_status]||selectedOrder.crm_status}</b></p>
            {internationalPhone(selectedOrder.phone)&&<a className="sfq-wa sfq-wide"
              href={"https://wa.me/"+internationalPhone(selectedOrder.phone)}
              target="_blank" rel="noopener noreferrer">◉ Ouvrir la conversation WhatsApp</a>}
          </div>
          {!canSave?<p className="sfq-locked">Cette vente est déjà enregistrée ou cette commande n'est pas attribuée à votre compte. Aucune modification rapide autorisée.</p>:<>
            <label className="sfq-status-label">Résultat du contact</label>
            <div className="sfq-choices">{FAST.map(([value,name])=>
              <button type="button" key={value} className={status===value?"sfq-active":""}
                onClick={()=>setStatus(value)}>{name}</button>)}
            </div>
            <label className="sfq-other-label">Autre statut
              <select value={status} onChange={e=>setStatus(e.target.value)} required>
                <option value="">Choisir le statut</option>
                {Object.entries(LABELS).map(([value,name])=><option key={value} value={value}>{name}</option>)}
              </select>
            </label>
            {status==="vendue"&&<label>Montant réellement vendu (DH)
              <input required type="number" min="0.01" step="0.01" value={sale}
                onChange={e=>setSale(e.target.value)} placeholder="Prix réel de la vente"/>
            </label>}
            {status==="reportee"&&<label>Date de rappel
              <input required type="date" min={today} value={due} onChange={e=>setDue(e.target.value)}/>
            </label>}
            {["pas_interesse","annulee","commande_faute"].includes(status)&&<>
              <label>Motif
                <select required value={reason} onChange={e=>setReason(e.target.value)}>
                  <option value="">Choisir une raison</option>
                  {REASONS.map(([v,n])=><option key={v} value={v}>{n}</option>)}
                </select>
              </label>
              {reason==="autre"&&<label>Précisez la raison
                <input required value={other} maxLength={250} onChange={e=>setOther(e.target.value)}/>
              </label>}
            </>}
            <button className="sfq-save" type="submit" disabled={!status||saving}>
              {saving?"Enregistrement…":"✓ Enregistrer et passer au suivant"}
            </button>
          </>}
          <button className="sfq-next" type="button" onClick={()=>openNext(selectedOrder.id)}>
            Passer au client suivant (sans changer l'état)
          </button>
        </form>}
        {feedback&&<p className="sfq-feedback" role="status">{feedback}</p>}
        {error&&<p className="sfq-error" role="alert">{error}</p>}
      </div>
    </div>
  </section>;
}
