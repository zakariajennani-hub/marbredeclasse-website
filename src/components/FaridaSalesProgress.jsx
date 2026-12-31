import {useEffect,useMemo,useState} from "react";
import "./FaridaSalesProgress.css";
const money=value=>Number(value||0).toLocaleString("fr-FR",{maximumFractionDigits:0})+" DH";
const prettyDate=value=>value?new Intl.DateTimeFormat("fr-FR",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"}).format(new Date(value+"T12:00:00Z")):"—";
export default function FaridaSalesProgress({request,onOpenSales}){
  const [data,setData]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState("");
  useEffect(()=>{
    let active=true;
    const refresh=async()=>{
      try{
        const response=await request("?action=farida_progress");
        if(active){setData(response);setError("");}
      }catch(e){if(active)setError(e.message);}
      finally{if(active)setLoading(false);}
    };
    refresh();
    const timer=setInterval(refresh,30000);
    return()=>{active=false;clearInterval(timer);};
  },[request]);
  const percent=Math.max(0,Math.min(100,Number(data?.percent||0)));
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
  return <section className="fsp" aria-label="Objectif commercial du cycle de FARIDA">
    <div className="fsp-title">
      <div><small>OBJECTIF DE FARIDA</small><h2>📈 Mon chiffre d'affaires</h2>
        {data&&<p>Du {prettyDate(data.cycle.start)} au {prettyDate(data.cycle.end)}</p>}
      </div>
      {data&&<span className="fsp-target">Objectif {money(data.target)}</span>}
    </div>
    {loading&&!data&&<p>Calcul du chiffre d'affaires…</p>}
    {error&&<p role="alert" className="fsp-error">{error}</p>}
    {data&&<>
      <div className="fsp-content">
        <div className="fsp-donut" style={{background:`conic-gradient(#318158 ${percent}%,#e8e4da 0)`}} role="img" aria-label={data.percent+" % de l'objectif"}>
          <div className="fsp-hole"><strong>{Math.round(data.percent)}%</strong><small>atteint</small></div>
        </div>
        <div className="fsp-figures">
          <strong>{money(data.revenue)}</strong>
          <span>de {money(data.target)}</span>
          <div className="fsp-bar"><div style={{width:percent+"%"}}/></div>
          <p><b>{money(data.remaining)}</b> pour atteindre la prime</p>
          <small>{data.sales_count} vente(s) comptabilisées dans le cycle en cours</small>
          {data.revenue>=data.target&&<span className="fsp-achieved">🎉 Objectif atteint !</span>}
        </div>
      </div>
      <div className="fsp-trend fsp-trend-clickable" role="button" tabIndex={0}
        aria-label="Afficher la liste des ventes de cette période"
        onClick={()=>onOpenSales?.(data.cycle.start,data.cycle.end)}
        onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();onOpenSales?.(data.cycle.start,data.cycle.end);}}}>
        <div><strong>Évolution cumulée des ventes</strong><small>Cycle en cours uniquement · Cliquez pour voir les ventes</small></div>
        <svg viewBox="0 0 600 140" role="img" aria-label="Courbe des ventes cumulées du cycle en cours">
          <line x1="20" y1="125" x2="580" y2="125" stroke="#d8d1c6" strokeWidth="1.3"/>
          <line x1="20" y1="22" x2="580" y2="22" stroke="#decfb9" strokeWidth="1" strokeDasharray="5 5"/>
          {points&&<polyline fill="none" stroke="#327d56" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" points={points}/>}
          {data.daily?.length>0&&<circle cx={data.daily.length===1?20:580}
            cy={125-(data.revenue/Math.max(data.target,data.revenue,1))*103}
            r="5" fill="#327d56" stroke="#fff" strokeWidth="2"/>}
        </svg>
        <div className="fsp-graph-dates"><span>{prettyDate(data.cycle.start)}</span><span>Aujourd'hui</span></div>
      </div>
      <details className="fsp-previous">
        <summary>📁 Cycle précédent : 17 nov. – 17 déc. 2026</summary>
        <p><strong>{data.historical.recorded_sales} ventes historiques</strong> enregistrées séparément.</p>
        {data.historical.manager_attested_goal_met&&
          <p>✅ Le directeur a confirmé l'atteinte de l'objectif précédent de {money(100000)}. Prime à valider selon les règles de l'entreprise.</p>}
        {data.historical.amounts_pending>0&&
          <p>Montants individuels à compléter : {data.historical.amounts_pending}. Aucun montant estimé n'a été ajouté au CA.</p>}
      </details>
    </>}
  </section>;
}
