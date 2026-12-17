import {useEffect, useRef, useState} from "react";
import {normalizeMA, photos, price, regions} from "../../lib/offer14.js";
import {begin, consentGiven, setConsent, startMeasurement, trackingFields, savedLead} from "../utils/offer14Tracking.js";
import copy from "./offer14.json";
import offerStyles from "./Offer14.css?inline";

const preview = location.hostname.endsWith(".vercel.app");
const reviewPhotos = [5,8,1,6,2,7,3,4].map(n=>"/offer14/real-v2-0"+n+"-800.webp");
const amount = n => n.toLocaleString("fr-FR")+" DH";
const stars = <span className="o-stars" aria-label="5/5">★★★★★</span>;

// Basic Consent Mode: queue instructions before loading any measurement script.
function queueConsent(command, state) {
  function enqueue() { (window.dataLayer ||= []).push(arguments); }
  enqueue("consent", command, {
    analytics_storage:state, ad_storage:state, ad_user_data:state, ad_personalization:state
  });
}
if (!preview) queueConsent("default","denied");

function initialChoice() {
  try { return !["accepted","declined"].includes(localStorage.getItem("marbre_marketing_consent")); }
  catch { return true; }
}

const choiceStyles = `
.offer14 .o-choice{background:#fffdf7;border-bottom:1px solid var(--line);padding:12px 4%;display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap;font-size:14px}
.offer14 .o-choice p{margin:0;max-width:680px}
.offer14 .o-choice a,.offer14 .o-settings{text-decoration:underline;text-underline-offset:3px}
.offer14 .o-choice div{display:flex;gap:10px}
.offer14 .o-choice button{min-width:98px;min-height:44px;padding:8px 16px;border:1px solid var(--olive);border-radius:12px;color:var(--olive)}
.offer14 .o-choice button:hover{background:#eeefe7}
.offer14 .o-settings{display:block;margin:0 auto;padding:14px;font-size:14px}
`;

export default function Offer14() {
  const [ar,language]=useState(()=>new URLSearchParams(location.search).get("lang")==="ar");
  const t=copy[ar?"ar":"fr"];
  const [photo,show]=useState(0);
  const [region,choose]=useState("");
  const [sending,busy]=useState(false);
  const [error,warn]=useState("");
  const [receipt,confirm]=useState(null);
  const [showChoice,showOptions]=useState(initialChoice);
  const [storageError,setStorageError]=useState(false);
  const initialized=useRef(false);
  function decide(allowed) {
    if (allowed && !consentGiven()) queueConsent("update","granted");
    initialized.current=true;
    setConsent(allowed);
    if (initialChoice() || allowed!==consentGiven()) {
      queueConsent("update","denied");
      setStorageError(true);
      return;
    }
    setStorageError(false);
    showOptions(false);
  }
  const [review,selectReview]=useState(null);
  const dialog=useRef(null), start=useRef(0), locked=useRef(false), request=useRef({});
  const fee=regions.find(([key])=>key===region)?.[1];
  const change = delta => show(i=>(i+delta+photos.length)%photos.length);
  const open = i => { selectReview(i); dialog.current.showModal(); };
  useEffect(()=>{
    document.documentElement.lang=ar?"ar":"fr";
    document.documentElement.dir=ar?"rtl":"ltr";
    document.title=t.title;
    if (!preview && !initialized.current && consentGiven()) {
      initialized.current=true;
      queueConsent("update","granted");
      startMeasurement();
    }
  },[ar,t]);
  function switchLang(value) {
    const url=new URL(location.href);
    url.searchParams.set("lang",value?"ar":"fr");
    history.replaceState(null,"",url);
    language(value);
    warn("");
  }

  async function submit(event) {
    event.preventDefault();
    if (locked.current || receipt) return;
    const fields=Object.fromEntries(new FormData(event.currentTarget));
    const phone=normalizeMA(fields.phone);
    if (!phone) return warn(ar?"أدخل رقم هاتف مغربي صحيحًا.":"Indiquez un numéro de téléphone marocain valide.");
    if (fields.client_name.trim().length<2 || (region==="Other" && fields.city.trim().length<2))
      return warn(ar?"تأكد من الاسم والمدينة.":"Vérifiez votre prénom et votre ville.");
    const signature=JSON.stringify([fields.client_name.trim(),phone,region,fields.city]);
    if (request.current.signature!==signature) request.current={signature,id:crypto.randomUUID()};
    const requestId=request.current.id;
    locked.current=true;
    busy(true);
    warn("");
    try {
      if (preview) {
        confirm("DEMO");
        return;
      }
      const marketing=consentGiven();
      const response=await fetch("/api/save-quote",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({...fields,phone,offer:"14",requestId,...(marketing?trackingFields():{})}),
        signal:AbortSignal.timeout(25000)
      });
      const result=await response.json();
      if (!response.ok || !result.success || !result.quote?.id) throw new Error();
      confirm(result.quote.id);
      if (marketing) {
        try { savedLead(result.quote.id,requestId); } catch { /* CRM already saved */ }
      }
    } catch {
      locked.current=false;
      warn(ar?"تعذّر تأكيد الاستلام. أعد المحاولة بنفس البيانات.":"Réception non confirmée. Réessayez avec les mêmes informations.");
    } finally {busy(false);}
  }
  const thumbs=<a className="o-score" href="#reviews">{stars} <span>32 {t.reviewsNoun}</span></a>;
  return <div className="offer14">
    <style>{offerStyles+choiceStyles}</style>
    {!preview&&showChoice&&<section className="o-choice" aria-label={ar?"خيارات الخصوصية":"Préférences de confidentialité"}>
      <p>{ar?"هل تسمح باستخدام ملفات تعريف الارتباط من Google وMeta لقياس الزيارات والطلبات وتخصيص الإعلانات؟ يمكنك الطلب حتى عند الرفض.":"Autorisez-vous les cookies Google et Meta pour mesurer les visites et commandes et personnaliser les annonces ? Vous pouvez commander même en cas de refus."}{" "}
      <a href="/politique-confidentialite" target="_blank" rel="noreferrer">{t.privacyTitle}</a></p>
      <div>
        <button type="button" onClick={()=>decide(true)}>{ar?"قبول":"Accepter"}</button>
        <button type="button" onClick={()=>decide(false)}>{ar?"رفض":"Refuser"}</button>
      </div>
      {storageError&&<span role="status">{ar?"تعذر حفظ اختيارك. يمكنك متابعة الطلب.":"Choix non enregistré. Vous pouvez commander."}</span>}
    </section>}
    <div className="o-strip">{preview ? (ar?"معاينة تجريبية · لن يُرسَل أي طلب":"Aperçu · Aucune commande ne sera envoyée") : t.delivery}</div>
    <div className="o-nav o-wrap">
      <a><img src="/offer14/logo.webp" alt="Marbre de Classe" width="178"/></a>
      <a className="o-jump" href="#contact">{t.formTitle}</a>
      <div className="o-langs" dir="ltr">{["FR","العربية"].map((label,i)=>
        <button key={label} aria-pressed={ar===!!i} onClick={()=>switchLang(!!i)}>{label}</button>)}</div>
    </div>
    <div className="o-back"><div className="o-wrap"><a>{ar?"طاولات الطعام":"Tables à manger"}</a></div></div>
    <main className="o-wrap o-grid">
      <div className="o-title"><h1>{t.headline}</h1>{thumbs}</div>
      <div className="o-gallery">
        <div className="o-frame" dir="ltr" onTouchStart={e=>start.current=e.touches[0].clientX}
          onTouchEnd={e=>{const x=start.current-e.changedTouches[0].clientX;if(Math.abs(x)>45)change(Math.sign(x));}}>
          <button className="o-hero" aria-label={t.enlarge} onClick={()=>open(null)}>
            <img src={photos[photo]} alt={t["photo"+(photo+1)]} fetchPriority="high"/>
          </button>
          <span>0{photo+1} / 04</span>
          <button className="o-prev" aria-label={t.previous} onClick={()=>change(-1)}>‹</button>
          <button className="o-next" aria-label={t.next} onClick={()=>change(1)}>›</button>
          <button className="o-zoom" aria-label={t.enlarge} onClick={()=>open(null)}>⤢</button>
        </div>
        <div className="o-thumbs" dir="ltr">{photos.map((src,i)=>
          <button key={src} onClick={()=>show(i)} aria-pressed={photo===i}><img src={src} alt={t["photo"+(i+1)]}/></button>)}</div>
      </div>
      <div className="o-info">
        <div className="o-price" dir="ltr"><strong>6 999 <small>DH</small></strong><del>13 998 DH</del></div>
        <div className="o-spec"><span>{t.naturalStone}</span><bdi dir="ltr">160 × 90 cm</bdi><span>{t.fabricShort}</span></div>
        <div className="o-proof">{thumbs}<div>{reviewPhotos.map((src,i)=>
          <button key={src} onClick={()=>open(i)}><img src={src} alt={t.reviews[i][1]}/></button>)}</div></div>
        <section id="contact" className="o-card">
          {receipt?<div role="status"><h2>{t.successTitle}</h2><p>{preview ? (ar?"محاكاة فقط، لم نرسل طلبًا.":"Simulation uniquement. Aucune commande envoyée.") : t.successCopy}</p>
            <strong dir="ltr">#{receipt} · {amount(price+fee)}</strong></div>:
          <form onSubmit={submit}>
            <h2>{t.formTitle}</h2>
            <fieldset disabled={sending}>
              <label>{t.nameLabel}<input name="client_name" required autoComplete="given-name" minLength="2" maxLength="80" onChange={begin} placeholder={t.namePlaceholder}/></label>
              <label>{t.phoneLabel}<input name="phone" type="tel" dir="ltr" autoComplete="tel" required maxLength="22" onChange={begin} placeholder="06 00 00 00 00"/></label>
              <label>{t.deliveryRegionLabel}<select name="region" value={region} required onChange={e=>{choose(e.target.value);begin();}}>
                <option value="">{t.deliveryRegionPlaceholder}</option>
                {regions.map(([key])=><option key={key} value={key}>{t["deliveryRegion"+key]}</option>)}
              </select></label>
              {region==="Other"&&<label>{t.deliveryRegionCustomLabel}<input name="city" minLength="2" maxLength="90" required placeholder={t.deliveryRegionCustomPlaceholder}/></label>}
              <input name="website" hidden tabIndex="-1" autoComplete="off"/>
              {fee!=null&&<div className="o-total" aria-live="polite">
                <span>{ar?"التوصيل":"Livraison"} <bdi>{amount(fee)}</bdi></span>
                <strong>{ar?"المجموع":"Total"} <bdi>{amount(price+fee)}</bdi></strong></div>}
              {error&&<p role="alert">{error}</p>}
              <button className="o-submit" type="submit">{sending?t.sending:preview?(ar?"تجربة الطلب":"Simuler la commande"):t.submit}</button>
              <small>{t.consent} <a href="/politique-confidentialite" target="_blank" rel="noreferrer">{t.privacyTitle}</a></small>
            </fieldset>
          </form>}
        </section>
        <details><summary>{t.specsTitle}</summary><p>{[t.includedValue,t.dimensions,t.naturalStone,t.tableLegsValue,t.fabricShort].join(" · ")}</p></details>
        <details><summary>{t.deliveryTitle}</summary><p>{t.deliveryCopy}</p></details>
      </div>
    </main>
    <section className="o-wrap o-reviews" id="reviews"><h2>{t.reviewsTitle}</h2>
      <div>{t.reviews.map(([body,author],i)=><button key={i} onClick={()=>open(i)}>
        {reviewPhotos[i]&&<img loading="lazy" src={reviewPhotos[i]} alt=""/>}{stars}<p>{body}</p><strong>{author}</strong>
      </button>)}</div>
    </section>
    <dialog ref={dialog} aria-label={t.enlarge} onClick={e=>{if(e.target===dialog.current)dialog.current.close();}}>
      <button aria-label={t.close} onClick={()=>dialog.current.close()}>×</button>
      {review===null?<img src={photos[photo]} alt={t["photo"+(photo+1)]}/>:<>
        {reviewPhotos[review]&&<img src={reviewPhotos[review]} alt=""/>}<p>{t.reviews[review][0]}</p><strong>{t.reviews[review][1]}</strong></>}
    </dialog>
    {!preview&&<button type="button" className="o-settings" onClick={()=>{showOptions(true);window.scrollTo(0,0);}}>{ar?"تغيير خيارات الخصوصية":"Modifier mes préférences de confidentialité"}</button>}
    <div className="o-end">MARBRE DE CLASSE</div>
  </div>;
}
