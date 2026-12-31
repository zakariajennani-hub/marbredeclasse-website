export function campaignReport(orders) {
  const map=new Map();
  for(const q of orders||[]) {
    const campaign=q.crm_campaign_name||q.crm_campaign_utm_label||q.utm_campaign||q.crm_ad_campaign||"Non identifiée";
    const platform=q.crm_ad_platform||((q.utm_source||"").toLowerCase())||"unknown";
    const key=platform+"|"+String(campaign);
    if(!map.has(key))map.set(key,{key,platform,campaign:String(campaign),requests:0,accepted:0,metaConfirmed:0,googleConfirmed:0,googlePending:0,sales:0,revenue:0});
    const row=map.get(key);
    row.requests++;
    if(q.marketing_consent===true)row.accepted++;
    if(q.meta_lead_confirmed===true)row.metaConfirmed++;
    if(q.google_offline_confirmed===true)row.googleConfirmed++;
    if(q.google_offline_eligible===true)row.googlePending++;
    if(q.converted_to_sale===true||q.crm_status==="vendue") {
      row.sales++;
      row.revenue+=Math.max(0,Number(q.sale_amount)||0);
    }
  }
  return [...map.values()].sort((a,b)=>b.requests-a.requests);
}


// Pure first-party statistics from the existing CRM orders, including orders without marketing consent.
export function productReport(orders) {
  const map=new Map();
  for(const q of orders||[]) {
    const product=String(q.product_name||"Non identifié");
    if(!map.has(product))map.set(product,{product,requests:0,sales:0,revenue:0});
    const row=map.get(product);
    row.requests++;
    if(q.converted_to_sale===true||q.crm_status==="vendue") {
      row.sales++;
      row.revenue+=Math.max(0,Number(q.sale_amount)||0);
    }
  }
  return [...map.values()].sort((a,b)=>b.requests-a.requests||a.product.localeCompare(b.product));
}
