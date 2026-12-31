import { useMemo, useState } from "react";
import { campaignReport, productReport } from "../../lib/campaignReport.js";
const money=n=>Number(n).toLocaleString("fr-FR",{maximumFractionDigits:2})+" DH";
export default function CampaignReport({orders,from,to,dateBasis}) {
  const rows=useMemo(()=>campaignReport(orders),[orders]);
  const products=useMemo(()=>productReport(orders),[orders]);
  const [costs,setCosts]=useState({});
  const period=[from,to,dateBasis].join("|");
  return <details className="sales-targets">
    <summary>Campagnes · commandes et ventes réelles</summary>
    <p>Statistiques des {orders.length} commandes affichées pour la période sélectionnée ({dateBasis==="received"?"date de réception":"date d’attribution"}). Les libellés UTM indiquent une provenance déclarée, pas une attribution publicitaire vérifiée. Les commandes sans campagne sont conservées.</p>
    {orders.length>=1000&&<p>La liste est limitée aux 1 000 commandes les plus récentes. Réduisez la période pour un résultat complet.</p>}
    <p>Saisissez, si vous le souhaitez, les dépenses de chaque campagne en DH pour cette même période. Les montants saisis servent uniquement à cette estimation et ne sont pas enregistrés.</p>
    <div style={{overflowX:"auto"}}>
      <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
        <thead><tr>{["Campagne","Demandes CRM","Accord pub.","Lead CAPI confirmé","Google ventes transmises","Google éligibles non transmises","Ventes","CA","Dépense DH","Coût / demande"].map(h=><th key={h} style={{padding:8,textAlign:"left",borderBottom:"1px solid #ddd"}}>{h}</th>)}</tr></thead>
        <tbody>{rows.map(r=>{
          const k=period+"|"+r.key, raw=costs[k]??"", cost=Number(raw);
          return <tr key={r.key}><td style={{padding:8,borderBottom:"1px solid #ddd"}}><strong>{r.campaign}</strong><br/><small>{r.platform}</small></td>
            <td>{r.requests}</td><td>{r.accepted}</td><td>{r.metaConfirmed}</td><td>{r.googleConfirmed}</td><td>{r.googlePending}</td><td>{r.sales}</td><td>{money(r.revenue)}</td>
            <td><input aria-label={"Dépense "+r.campaign} type="number" min="0" step="0.01" inputMode="decimal" value={raw} onChange={e=>setCosts(p=>({...p,[k]:e.target.value}))} placeholder="—" style={{width:100,padding:6}}/></td>
            <td>{raw!==""&&Number.isFinite(cost)&&cost>=0?money(cost/r.requests):"—"}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    {!rows.length&&<p>Aucune commande pour cette période.</p>}
    {products.length>0&&<details style={{marginTop:16}}>
      <summary>Commandes et ventes par produit</summary>
      <p>Statistiques internes des commandes CRM, indépendamment de l’accord publicitaire.</p>
      <div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
        <thead><tr>{["Produit","Demandes","Ventes","CA"].map(h=><th key={h} style={{padding:8,textAlign:"left",borderBottom:"1px solid #ddd"}}>{h}</th>)}</tr></thead>
        <tbody>{products.map(r=><tr key={r.product}><td style={{padding:8}}>{r.product}</td><td>{r.requests}</td><td>{r.sales}</td><td>{money(r.revenue)}</td></tr>)}</tbody>
      </table></div>
    </details>}

  </details>;
}
