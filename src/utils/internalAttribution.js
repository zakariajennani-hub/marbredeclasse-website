import { cleanCampaignLabels } from "../../lib/internalAttribution.js";
let campaign={};
export function captureInternalAttribution(search=typeof window!=="undefined"?window.location.search:"") {
  const params=new URLSearchParams(search);
  const next=cleanCampaignLabels(Object.fromEntries(["utm_source","utm_medium","utm_campaign"].map(k=>[k,params.get(k)])));
  if(next.utm_source)campaign=next;
  return {...campaign};
}
export function internalAttribution() { return {...captureInternalAttribution()}; }
