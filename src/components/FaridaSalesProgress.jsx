import {useEffect,useMemo,useState} from "react";
import {salesCycleForToday} from "../../lib/crmSalesCycles.js";
import "./FaridaSalesProgress.css";

const money=value=>Number(value||0).toLocaleString("fr-FR",{maximumFractionDigits:0})+" DH";
const prettyDate=value=>value?new Intl.DateTimeFormat("fr-FR",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"}).format(new Date(value+"T12:00:00Z")):"—";
const makePeriods=()=>{
  const options=[];
  const current=salesCycleForToday();
  let cursor=new Date(current.start+"T12:00:00Z");
  for(let i=0;i<12;i++){
    const start=cursor.toISOString().slice(0,10);
    const end=new Date(Date.UTC(cursor.getUTCFullYear(),cursor.getUTCMonth()+1,16)).toISOString().slice(0,10);
    options.push({value:start,from:start,to:end,label:prettyDate(start)+" → "+prettyDate(end)+" (17→16)"});
    cursor=new Date(Date.UTC(cursor.getUTCFullYear(),cursor.getUTCMonth()-1,17,12));
  }
  options.push({value:"historical-launch",from:"2026-11-17",to:"2026-12-16",label:"17 nov. → 16 déc. 2026 · historique"});
  return options;
};
const PERIODS=makePeriods();

export default function FaridaSalesProgress({request,onOpenSales,onPeriodChange,period=null}){
  const initial=salesCycleForToday();
  const [from,setFrom]=useState(initial.start);
  const [to,setTo]=useState(initial.end);
  const [preset,setPreset]=useState(initial.start);
  const [data,setData]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState("");
  useEffect(()=>{
    if(!period)return;
    setFrom(period.start);setTo(period.end);
    setPreset(PERIODS.find(p=>p.from===period.start&&p.to===period.end)?.value||"custom");
  },[period?.start,period?.end]);
  useEffect(()=>{
    let active=true;
    const refresh=async()=>{
      try{
        const params=new URLSearchParams({action:"farida_progress",from,to});
        const response=await request("?"+params.toString());
        if(active){setData(response);setError("");}
      }catch(e){if(active)setError(e.message);}
      finally{if(active)setLoading(false);}
    };
    setLoading(true);refresh();
    const timer=setInterval(refresh,30000);
    return()=>{active=false;clearInterval(timer);};
  },[request,from,to]);
  const updatePeriod=(start,end)=>{
    if(!start||!end||start>end)return;
    setFrom(start);setTo(end);
    setPreset(PERIODS.find(p=>p.from===start&&p.to===end)?.value||"custom");
    onPeriodChange?.(start,end);
  };
  const percent=Number(data?.percent||0);
  const ringPercent=Math.max(0,Math.min(100,percent));
  const points=useMemo(()=>{
    const values=data?.daily||[];
    if(!values.length)return "";
    const max=Math.max(Number(data?.target||1),...values.map(v=>Number(v.amount||0)));
    return values.map((v,i)=>{
      const x=values.length===1?20:20+(i/(values.length-1))*560;
      const y=125-(Number(v.amount||0)/max)*103;
      return x.toFixed(1)+","+y.toFixed(1);
    }).join(" ");
  },[data]);
  const endValue=data?.daily?.length?data.daily[data.daily.length-1].amount:0;
  return <section className="fsp" aria-label="Objectif commercial du cycle de FARIDA">
    <div className="fsp-title">
      <div><small>OBJECTIF DE FARIDA</small><h2>📈 Mon chiffre d'affaires</h2>
        <p>Du {prettyDate(from)} au {prettyDate(to)}</p>
      </div>
      {data&&<span className="fsp-target">Objectif {money(data.target)}</span>}
    </div>
    <div className="fsp-period-controls">
      <label>Période commerciale
        <select value={preset} onChange={e=>{
          const value=e.target.value;const p=PERIODS.find(item=>item.value===value);
          if(p)updatePeriod(p.from,p.to);else setPreset("custom");
        }}>
          {PERIODS.map(p=><option key={p.value} value={p.value}>{p.label}</option>)}
          <option value="custom">Dates personnalisées</option>
        </select>
      </label>
      <label>Du
        <input type="date" value={from} max={to} onChange={e=>updatePeriod(e.target.value,to)}/>
      </label>
      <label>Au
        <input type="date" value={to} min={from} onChange={e=>updatePeriod(from,e.target.value)}/>
      </label>
      <button type="button" onClick={()=>updatePeriod(initial.start,initial.end)}>Cycle actuel (17→16)</button>
    </div>
    {loading&&!data&&<p>Calcul du chiffre d'affaires…</p>}
    {error&&<p role="alert" className="fsp-error">{error}</p>}
    {data&&<>
      <div className="fsp-content">
        <div className="fsp-donut" style={{background:`conic-gradient(#318158 ${ringPercent}%,#e8e4da 0)`}} role="img" aria-label={percent+" % de l'objectif"}>
          <div className="fsp-hole"><strong>{Math.round(percent)}%</strong><small>atteint</small></div>
        </div>
        <div className="fsp-figures">
          <strong>{money(data.revenue)}</strong>
          <span className="fsp-revenue-count">{data.sales_count} commande(s) vendue(s) dans cette période · sur {money(data.target)}</span>
          <div className="fsp-bar"><div style={{width:ringPercent+"%"}}/></div>
          <p><b>{money(data.remaining)}</b> pour atteindre la prime</p>
          <small>{data.sales_count} vente(s) comptabilisées dans la période sélectionnée</small>
          {data.revenue>=data.target&&<span className="fsp-achieved">🎉 Objectif atteint !</span>}
        </div>
      </div>
      <div className="fsp-trend fsp-trend-clickable" role="button" tabIndex={0}
        aria-label="Afficher les ventes de la période sélectionnée"
        onClick={()=>onOpenSales?.(from,to)}
        onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();onOpenSales?.(from,to);}}}>
        <div><strong>Évolution cumulée des ventes</strong><small>{prettyDate(from)} → {prettyDate(to)} · Cliquez pour voir les commandes de cette période</small></div>
        {data.undated_sales_count>0&&<p className="fsp-undated-note">{data.undated_sales_count} vente(s) incluse(s) sans date exacte de vente. La courbe utilise la date de réception lorsqu’elle est disponible dans cette période, sinon le dernier jour.</p>}
        <svg viewBox="0 0 600 140" role="img" aria-label={"Courbe du chiffre d'affaires de "+from+" à "+to}>
          <line x1="20" y1="125" x2="580" y2="125" stroke="#d8d1c6" strokeWidth="1.3"/>
          <line x1="20" y1="22" x2="580" y2="22" stroke="#decfb9" strokeWidth="1" strokeDasharray="5 5"/>
          {points&&<polyline fill="none" stroke="#327d56" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" points={points}/>}
          {data.daily?.length>0&&<circle cx={data.daily.length===1?20:580}
            cy={125-(Number(endValue)/Math.max(Number(data.target||1),Number(data.revenue||0),1))*103}
            r="5" fill="#327d56" stroke="#fff" strokeWidth="2"/>}
        </svg>
        <div className="fsp-graph-dates"><span>{prettyDate(from)}</span><span>{prettyDate(to)}</span></div>
      </div>
      {from==="2026-11-17"&&to==="2026-12-16"&&<details className="fsp-previous" open>
        <summary>📁 Cycle historique : 17 nov. – 16 déc. 2026</summary>
        <p><strong>{data.historical.recorded_sales} ventes historiques</strong> enregistrées séparément.</p>
        {data.historical.verified_revenue_amount!==null&&data.historical.verified_revenue_amount!==undefined&&
          <p>Chiffre d'affaires historique confirmé : <strong>{money(data.historical.verified_revenue_amount)}</strong>.</p>}
        {data.historical.manager_attested_goal_met&&<p>✅ Objectif précédent de {money(100000)} atteint. Prime à valider selon les règles de l'entreprise.</p>}
        {data.historical.amounts_pending>0&&<p>Montants individuels à compléter : {data.historical.amounts_pending}. Aucun montant estimé n'a été ajouté au CA.</p>}
      </details>}
    </>}
  </section>;
}
