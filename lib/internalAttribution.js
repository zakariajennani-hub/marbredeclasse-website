// First-party campaign labels only. No click ID, person ID, referrer, IP or URL.
const sources = new Set(["meta","meta_ads","facebook","facebook_ads","fb","instagram","instagram_ads","ig","google","google_ads","googleads","gads","adwords","youtube","newsletter","email","organic","chatgpt","chatgpt_ads","tiktok","tiktok_ads","bing","bing_ads","direct"]);
const mediums = new Set(["paid","paid_social","paid_search","cpc","ppc","ads","ad","sponsored","pmax","display","search","social","organic","email","referral"]);
const normalize = v => typeof v==="string" ? v.trim().toLowerCase() : "";
export function cleanCampaignLabels(input={}) {
  const source=normalize(input.utm_source);
  const medium=normalize(input.utm_medium);
  const raw=typeof input.utm_campaign==="string"?input.utm_campaign.trim().slice(0,100):"";
  // Accept shared campaign names/IDs, reject URLs, emails, phone-like digit strings.
  const campaign=/^[\p{L}\p{N} _.-]{1,100}$/u.test(raw) &&
    !/^(?:0[567]\d{8}|212[567]\d{8})$/.test(raw) &&
    !/\b0[567]\d{8}\b|\b212[567]\d{8}\b/.test(raw) &&
    !/https?\.|www\./i.test(raw) ? raw : "";
  if(!sources.has(source))return {};
  return {utm_source:source,...(mediums.has(medium)?{utm_medium:medium}:{}),...(campaign?{utm_campaign:campaign}:{})};
}
