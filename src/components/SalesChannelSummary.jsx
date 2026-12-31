import {useEffect,useState} from "react";
import "./SalesChannelSummary.css";

const KINDS=[
 {key:"ad",label:"Ventes via publicité",icon:"📣",note:"Meta Ads et Google Ads"},
 {key:"organic",label:"Ventes organiques",icon:"🌐",note:"Demandes du site sans publicité identifiable"},
 {key:"direct",label:"Ventes directes",icon:"🏬",note:"Showroom, recommandation, appels"}
];
const money=value=>Number(value||0).toLocaleString("fr-FR",{minimumFractionDigits:0,maximumFractionDigits:2})+" DH";
export default function SalesChannelSummary({request,from,to,revision=0}){
  const [result,setResult]=useState(null),[error,setError]=useState(""),[loading,setLoading]=useState(true);
  useEffect(()=>{
    let active=true;
    const get=async()=>{
      try{
        const params=new URLSearchParams({action:"sales_channels"});
        if(from)params.set("from",from);
        if(to)params.set("to",to);
        const data=await request("?"+params);
        if(active){setResult(data);setError("");}
      }catch(e){if(active)setError(e.message);}
      finally{if(active)setLoading(false);}
    };
    setLoading(true);get();
    const timer=setInterval(get,60000);
    return()=>{active=false;clearInterval(timer);};
  },[request,from,to,revision]);
  return <section className="scs-panel" aria-label="Répartition des ventes par origine">
    <div className="scs-head">
      <div><small>ANALYSE COMMERCIALE</small><h2>Répartition des ventes par origine</h2>
        <p>Uniquement les ventes réellement enregistrées (Vendue), pas les demandes ni les devis.</p></div>
      {result&&<span className="scs-range">{result.from==="2000-01-01"?"Toutes les ventes enregistrées":"Du "+result.from+" au "+result.to}</span>}
    </div>
    <div className="scs-cards">
      {KINDS.map(kind=><article key={kind.key} className={"scs-card scs-"+kind.key}>
        <span className="scs-icon" aria-hidden="true">{kind.icon}</span>
        <h3>{kind.label}</h3>
        <strong>{result?.channels?.[kind.key]?.count??"—"} <small>ventes</small></strong>
        <b>{result?money(result.channels?.[kind.key]?.amount):"—"}</b>
        <p>{kind.note}</p>
      </article>)}
    </div>
    {result&&Object.values(result.directSources||{}).some(x=>x.count>0)&&<div className="scs-direct-breakdown">
      <strong>Détail des ventes directes</strong>
      <div>{[
        ["showroom","Showroom"],["recommandation","Recommandation"],
        ["telephone","Appel téléphonique"],["autre","Autre"]
      ].map(([key,name])=><span key={key}>{name} : <b>{result.directSources[key]?.count||0}</b> · {money(result.directSources[key]?.amount)}</span>)}</div>
    </div>}
    {result&&<div className="scs-total"><span>Total des ventes CRM</span>
      <strong>{result.totalSales} ventes · {money(result.totalAmount)}</strong></div>}
    {loading&&!result&&<p>Chargement des ventes…</p>}
    {error&&<p className="scs-error" role="alert">Statistiques indisponibles : {error}</p>}
    <small className="scs-foot">Une vente enregistrée à partir d’une commande publicitaire conserve l’attribution d’origine. Une vente manuelle en showroom ou par recommandation est classée « Vente directe ».</small>
  </section>;
}