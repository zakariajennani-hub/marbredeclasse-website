// Extract the actual product image advertised by the external shop.
// Source URL is never accepted from an arbitrary client; it is rebuilt from the numeric offer.
export function offerPageUrl(offer) {
  const id=String(offer||"").trim();
  return /^\d{1,7}$/.test(id)?"https://marbredeclasse.shop/offers/"+id+"/":null;
}
function decodeHtml(str) {
  return String(str||"").replace(/&amp;/gi,"&").replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'").replace(/&lt;/gi,"<").replace(/&gt;/gi,">");
}
function safeImage(value,base) {
  try {
    const url=new URL(decodeHtml(value).trim(),base);
    if(url.protocol!=="https:"||url.username||url.password||url.href.length>1800)return null;
    const host=url.hostname.toLowerCase();
    if(host==="localhost"||host.endsWith(".local")||host.endsWith(".internal")||host==="169.254.169.254"||/^\d+\.\d+\.\d+\.\d+$/.test(host))return null;
    if(!/\.(?:jpg|jpeg|png|webp|avif)(?:$|\?)/i.test(url.pathname+url.search) &&
       !/\/(?:storage|image|images|media|upload|cdn)\b/i.test(url.pathname)) {
      // Many CDN image APIs omit file extensions, accept only advertised image meta tags.
      return url.href;
    }
    return url.href;
  }catch{return null;}
}
export async function resolveOfferImage(offer) {
  const page=offerPageUrl(offer);
  if(!page)return null;
  try {
    const response=await fetch(page,{headers:{"User-Agent":"MARBREDECLASSE-CRM/1.0","Accept":"text/html"},redirect:"follow",signal:AbortSignal.timeout(6000)});
    if(!response.ok||!String(response.headers.get("content-type")||"").includes("text/html"))return null;
    const html=(await response.text()).slice(0,350000);
    const tags=html.match(/<meta\b[^>]*>/gi)||[];
    for(const tag of tags) {
      const pairs={};
      for(const match of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))pairs[match[1].toLowerCase()]=match[2]??match[3];
      if(["og:image","og:image:url","twitter:image","twitter:image:src"].includes((pairs.property||pairs.name||"").toLowerCase())){
        const image=safeImage(pairs.content,page);
        if(image)return image;
      }
    }
    for(const script of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){
      try {
        const json=JSON.parse(script[1]);
        const candidates=Array.isArray(json)?json:[json];
        for(const candidate of candidates) {
          const image=candidate?.image||candidate?.["@graph"]?.find?.(n=>n.image)?.image;
          const source=typeof image==="string"?image:Array.isArray(image)?image[0]:image?.url;
          const url=safeImage(source,page);if(url)return url;
        }
      }catch{}
    }
    return null;
  }catch(error){console.warn("OFFER IMAGE LOOKUP",String(error.message).slice(0,100));return null;}
}
