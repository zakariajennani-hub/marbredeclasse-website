import CampaignReport from "../components/CampaignReport";
import { useCallback,useEffect,useMemo,useState } from "react";
import { Link } from "react-router-dom";
import SalesAlerts from "./SalesAlerts";
import SalesFollowUpQueue from "../components/SalesFollowUpQueue";
import DirectSaleForm from "../components/DirectSaleForm";
import SalesChannelSummary from "../components/SalesChannelSummary";
import FaridaSalesProgress from "../components/FaridaSalesProgress";
import { MOROCCO_CITIES, CRM_PRODUCTS } from "../data/moroccoCities";
import "./AdminSalesPage.css";

const ADMIN_KEY="marbre_admin_token",STAFF_KEY="marbre_staff_access";
const STATUS=[["demande_non_verifiee","Demande non vérifiée"],["demande_contestee","Demande contestée — ne pas contacter"],["nouveau","Nouveau"],["interesse","Intéressé"],["pas_interesse","Pas intéressé"],["a_rappeler","À rappeler"],["pas_reponse","Pas de réponse"],["reportee","Reportée"],["confirmee","Confirmée"],["vendue","Vendue"],["annulee","Annulée"],["commande_faute","Commande erronée"],["doublon","Doublon"],["en_attente","En attente"],["en_production","En production"],["livree","Livrée"]];
const SOURCES=[["telegram","Telegram — marbredeclasse.shop"],["site","Site web"],["recommandation","Recommandation d’un client"],["instagram_story","Story Instagram"],["instagram_dm","Message Instagram"],["whatsapp","WhatsApp"],["telephone","Appel téléphonique"],["showroom","Showroom"],["autre","Autre"]];
const OWNERS=[["","Non attribué"],["manager","Directeur"],["vendeuse_1","Vendeuse 1"],["vendeuse_2","Vendeuse 2"],["vendeuse_3","Vendeuse 3"],["vendeuse_4","Vendeuse 4"]];
const REASONS=[["prix","Prix trop élevé"],["livraison","Délai de livraison"],["couleur","Couleur non disponible"],["personnalisation","Personnalisation de la commande"],["autre","Autre raison"]];
const today=()=>new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
const money=n=>Number(n||0).toLocaleString("fr-FR").replace(/[\u202f\u00a0]/g," ")+" DH";
const label=(options,value)=>options.find(x=>x[0]===value)?.[1]||value||"—";
// Normalize Moroccan numbers for searching regardless of 06..., +2126... or 002126....
const searchablePhone=value=>{
  let d=String(value||"").replace(/\D/g,"");
  if(d.startsWith("00"))d=d.slice(2);
  if(d.startsWith("212")&&d.length===12)d="0"+d.slice(3);
  else if(d.length===9&&/^[67]/.test(d))d="0"+d;
  return d;
};
const matchingOrder=(q,query)=>{
  const needle=String(query||"").trim().toLowerCase();
  if(!needle)return true;
  const text=[q.name,q.phone,q.city,q.product_name,q.id,q.crm_offer_reference].join(" ").toLowerCase();
  if(text.includes(needle))return true;
  const digits=needle.replace(/\D/g,"");
  return digits.length>=5&&searchablePhone(q.phone).includes(searchablePhone(digits));
};

// Distinguer le domaine du site de la provenance publicitaire (deux informations différentes).
const originSite=q=>{
  const evidence=[q.crm_product_page_url,q.landing_page,q.crm_source_detail].filter(Boolean).join(" ").toLowerCase();
  if(q.crm_source==="telegram"||evidence.includes("marbredeclasse.shop"))return "shop";
  if(evidence.includes("marbredeclasse.com")||q.crm_source==="site")return "com";
  return "other";
};
const adPlatform=q=>{
  if(q.crm_ad_platform==="meta"||q.crm_ad_platform==="google")return q.crm_ad_platform;
  const source=String(q.crm_ad_source||q.utm_source||"").trim().toLowerCase();
  const support=String(q.crm_ad_support||q.utm_medium||"").trim().toLowerCase();
  const hasPaid=/\b(paid|cpc|ppc|ads|ad|sponsored|pmax|display|search|paid_social)\b/.test(support);
  const google=Boolean(q.has_google_click)||/\b(google_ads|googleads|adwords|pmax)\b/.test(source)||
    ((/^(google|gads|youtube)$/.test(source))&&(hasPaid||Boolean(q.crm_ad_campaign)));
  const meta=/\b(meta_ads|facebook_ads|instagram_ads)\b/.test(source)||
    ((/^(ig|fb|meta|instagram|facebook)$/.test(source))&&(hasPaid||Boolean(q.crm_ad_campaign)));
  if(google&&meta)return "unknown";
  if(google)return "google";
  if(meta)return "meta";
  return "unknown";
};
const SourceBadges=({order})=>{
  const site=originSite(order),platform=adPlatform(order);
  return <span className="sales-source-badges">
    <span className={"sales-origin-badge sales-origin-"+site} title="Site de réception de la commande">
      {site==="com"?"🌐 MARBREDECLASSE.COM":site==="shop"?"🛍 MARBREDECLASSE.SHOP":"◌ Autre canal"}
    </span>
    <span className={"sales-ad-badge sales-ad-"+platform} title={platform==="unknown"?"Aucune preuve fiable d'une campagne Meta ou Google Ads": "Source publicitaire identifiée"}>
      {platform==="meta"?"Ⓜ Meta Ads":platform==="google"?"Ⓖ Google Ads":"◌ Pub non identifiée"}
    </span>
    {(order.crm_campaign_name||order.crm_campaign_utm_label||order.crm_ad_campaign||order.crm_ad_id)&&
      <span className="sales-ad-creative-name" title={order.crm_campaign_name?"Nom de campagne vérifié dans Meta Ads":order.crm_campaign_utm_label?"Nom de campagne fourni par UTM, non vérifié":"Identifiant de campagne conservé ; nom non disponible"}>
        <span aria-hidden="true">📣</span> {order.crm_campaign_name?"Campagne : "+order.crm_campaign_name:
          order.crm_campaign_utm_label?"Campagne UTM : "+order.crm_campaign_utm_label:
          "Campagne non identifiée · #"+(order.crm_ad_campaign||order.crm_ad_id)}
      </span>}
    {order.crm_ad_name&&order.crm_ad_name!==order.crm_campaign_name&&
      <span className="sales-ad-creative-pending" title="Nom de l'annonce, distinct du nom de la campagne">
        Annonce : {order.crm_ad_name}
      </span>}
  </span>;
};

const getSaleCategory=q=>{
  if(!q.converted_to_sale)return null;
  if(["ad","organic","direct"].includes(q.crm_sale_origin))return q.crm_sale_origin;
  if(q.crm_ad_campaign||q.crm_ad_id||q.has_google_click||q.has_meta_click||
     q.gclid||q.fbclid||q.fbc||adPlatform(q)!=="unknown")return "ad";
  if(["showroom","recommandation","telephone","autre","instagram_story","instagram_dm","whatsapp"].includes(q.crm_source))return "direct";
  return "organic";
};
const SALE_CATEGORIES=[["ad","📣 Vente via publicité"],["organic","🌐 Vente organique"],["direct","🏬 Vente directe"]];
const emptyLead={name:"",phone:"",city:"",product_name:"",total_price:"",source:"recommandation",source_detail:"",note:""};
const formFrom=q=>({status:q?.crm_status||"nouveau",assigned_to:q?.assigned_to||"",follow_up_date:q?.crm_follow_up_date||"",
  rejection_reason:q?.crm_rejection_reason||"",rejection_other:q?.crm_rejection_other||"",note:q?.crm_note||"",sale_amount:q?.sale_amount==null?"":String(q.sale_amount)});

export default function AdminSalesPage(){
  const [admin,setAdmin]=useState(()=>localStorage.getItem(ADMIN_KEY)||"");
  const [staff,setStaff]=useState(()=>{try{const x=JSON.parse(sessionStorage.getItem(STAFF_KEY)||"null");return x?.expires_at*1000>Date.now()?x:null;}catch{return null;}});
  const [mode,setMode]=useState("admin"),[loginPassword,setLoginPassword]=useState(""),[email,setEmail]=useState("");
  const [orders,setOrders]=useState([]),[metrics,setMetrics]=useState([]),[team,setTeam]=useState([]);
  const [chosen,setChosen]=useState(null),[history,setHistory]=useState([]),[form,setForm]=useState(formFrom(null));
  const [sourceFilter,setSourceFilter]=useState("all"),[ownerFilter,setOwnerFilter]=useState("all"),[statusFilter,setStatusFilter]=useState("all");
  const [siteFilter,setSiteFilter]=useState("all"),[adFilter,setAdFilter]=useState("all");
  const [adNameFilter,setAdNameFilter]=useState("");
  const [saleCategoryFilter,setSaleCategoryFilter]=useState("all"),[salesRevision,setSalesRevision]=useState(0);
  const [faridaQueueFilter,setFaridaQueueFilter]=useState(null);
  const [faridaPeriod,setFaridaPeriod]=useState(null);
  const [search,setSearch]=useState(""),[from,setFrom]=useState(""),[to,setTo]=useState(""),[dateBasis,setDateBasis]=useState(()=>{if(localStorage.getItem(ADMIN_KEY))return "received";try{return JSON.parse(sessionStorage.getItem(STAFF_KEY)||"null")?.staff?.slot==="vendeuse_1"?"received":"assigned";}catch{return "assigned";}});
  const [newLead,setNewLead]=useState(emptyLead),[showCreate,setShowCreate]=useState(false),[busy,setBusy]=useState(false);
  const [newImage,setNewImage]=useState(""),[detailImage,setDetailImage]=useState(null);
  const [detailPhotoData,setDetailPhotoData]=useState(""),[imageBroken,setImageBroken]=useState(false);
  const [error,setError]=useState(""),[notice,setNotice]=useState("");
  const [teamSettings,setTeamSettings]=useState({});
  const [archiveBusy,setArchiveBusy]=useState(false),[archiveProgress,setArchiveProgress]=useState(null);
  const [quickPhone,setQuickPhone]=useState(""),[quickMatches,setQuickMatches]=useState([]);
  const [quickSelectedId,setQuickSelectedId]=useState(""),[quickStatus,setQuickStatus]=useState("");
  const [quickDate,setQuickDate]=useState(""),[quickReason,setQuickReason]=useState("");
  const [quickOther,setQuickOther]=useState(""),[quickSaleAmount,setQuickSaleAmount]=useState("");
  const [quickLookupLoading,setQuickLookupLoading]=useState(false),[quickSaving,setQuickSaving]=useState(false);
  const [quickError,setQuickError]=useState(""),[quickDone,setQuickDone]=useState("");
  const isManager=Boolean(admin),logged=Boolean(admin||staff?.token),role=isManager?"manager":staff?.staff?.slot;
  const faridaSharedView=role==="vendeuse_1";
  const canEditChosen=Boolean(chosen&&!chosen.crm_do_not_contact&&(isManager||chosen.assigned_to===role));
  const headers=useMemo(()=>isManager?{"x-admin-token":admin}:{Authorization:"Bearer "+staff?.token},[admin,isManager,staff]);
  const request=useCallback(async(path="",options={})=>{
    const response=await fetch("/api/admin-sales"+path,{...options,headers:{...headers,...(options.body?{"Content-Type":"application/json"}:{})}});
    const data=await response.json();
    if(response.status===401){localStorage.removeItem(ADMIN_KEY);sessionStorage.removeItem(STAFF_KEY);setAdmin("");setStaff(null);throw Error("Session expirée : reconnectez-vous.");}
    if(!response.ok||!data.success)throw Error(data.message||"Erreur serveur");
    return data;
  },[headers]);
  const quickNormalizedPhone=searchablePhone(quickPhone);
  const quickPhoneValid=/^0[67]\d{8}$/.test(quickNormalizedPhone);
  const quickOrder=quickMatches.find(q=>String(q.id)===quickSelectedId)||null;
  useEffect(()=>{
    if(!logged||!quickPhoneValid){
      setQuickMatches([]);setQuickSelectedId("");setQuickLookupLoading(false);return;
    }
    let cancelled=false;
    setQuickLookupLoading(true);setQuickError("");setQuickDone("");
    const task=setTimeout(async()=>{
      try{
        const response=await request("?"+new URLSearchParams({action:"quick_find",phone:quickNormalizedPhone}));
        if(cancelled)return;
        const found=response.orders||[];
        setQuickMatches(found);
        setQuickSelectedId(found.length===1?String(found[0].id):"");
      }catch(error){
        if(!cancelled){setQuickMatches([]);setQuickSelectedId("");setQuickError(error.message);}
      }finally{if(!cancelled)setQuickLookupLoading(false);}
    },350);
    return()=>{cancelled=true;clearTimeout(task);};
  },[logged,quickNormalizedPhone,quickPhoneValid,request]);
  useEffect(()=>{
    setQuickStatus("");setQuickDate("");setQuickReason("");setQuickOther("");setQuickSaleAmount("");
    setQuickDone("");
  },[quickSelectedId]);
  const fetchOrders=useCallback(async()=>{
    if(!logged)return;
    try{
      const p=new URLSearchParams();
      if(from)p.set("from",from);
      if(to)p.set("to",to);
      p.set("date_basis",dateBasis);
      const data=await request("?"+p.toString());
      setOrders(data.orders||[]);
    }catch(e){setError(e.message);}
  },[logged,request,from,to,dateBasis]);
  const fetchMetrics=useCallback(async()=>{
    if(!logged)return;
    try{
      const p=new URLSearchParams({action:"metrics"});
      if(from)p.set("from",from);if(to)p.set("to",to);
      const d=await request("?"+p.toString());setMetrics(d.metrics||[]);
    }catch(e){setError(e.message);}
  },[logged,request,from,to]);
  const fetchTeam=useCallback(async()=>{
    if(!isManager)return;
    try{
      const r=await fetch("/api/whatsapp-staff-auth",{headers});
      const d=await r.json();if(!r.ok||!d.success)throw Error(d.message||"Erreur");
      setTeam(d.staff||[]);
      setTeamSettings(Object.fromEntries((d.staff||[]).map(u=>[u.slot,{work_start_date:u.work_start_date||"",monthly_target:String(u.monthly_target||0)}])));
    }catch(e){setError(e.message);}
  },[isManager,headers]);
  useEffect(()=>{
    if(!logged)return;
    fetchOrders();fetchMetrics();
    const timer=setInterval(()=>{fetchOrders();fetchMetrics();},20000);
    return()=>clearInterval(timer);
  },[logged,fetchOrders,fetchMetrics]);
  useEffect(()=>{if(isManager)fetchTeam();},[isManager,fetchTeam]);
  // Rebuild suggestions from current CRM orders, including archived campaigns.
  const adNameOptions=useMemo(()=>[...new Set(orders.flatMap(q=>[
    q.crm_ad_name,q.crm_campaign_name,q.crm_campaign_utm_label
  ].filter(Boolean).map(name=>String(name).trim()).filter(Boolean)))].sort((a,b)=>
    a.localeCompare(b,"fr",{sensitivity:"base"})),[orders]);
  const filtered=useMemo(()=>orders.filter(q=>{
    return matchingOrder(q,search)&&(statusFilter==="all"||q.crm_status===statusFilter)
      &&(sourceFilter==="all"||q.crm_source===sourceFilter)
      &&(siteFilter==="all"||originSite(q)===siteFilter)
      &&(adFilter==="all"||adPlatform(q)===adFilter)
      &&(saleCategoryFilter==="all"||getSaleCategory(q)===saleCategoryFilter)
      &&(!adNameFilter.trim()||[q.crm_ad_name,q.crm_campaign_name,q.crm_campaign_utm_label]
        .filter(Boolean).some(value=>String(value).toLocaleLowerCase("fr")
          .includes(adNameFilter.trim().toLocaleLowerCase("fr"))))
      &&(ownerFilter==="all"||q.assigned_to===ownerFilter||(ownerFilter==="none"&&!q.assigned_to));
  }),[orders,search,statusFilter,sourceFilter,siteFilter,adFilter,saleCategoryFilter,adNameFilter,ownerFilter]);
  async function login(e){
    e.preventDefault();setError("");
    try{
      if(mode==="admin"){
        const response=await fetch("/api/admin-login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token:loginPassword})});
        const d=await response.json();if(!response.ok||!d.success)throw Error(d.message||"Code incorrect");
        localStorage.setItem(ADMIN_KEY,loginPassword);sessionStorage.removeItem(STAFF_KEY);setStaff(null);setAdmin(loginPassword);setDateBasis("received");window.dispatchEvent(new Event("marbre-staff-auth"));
      }else{
        const response=await fetch("/api/whatsapp-staff-auth",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"login",email,password:loginPassword})});
        const d=await response.json();if(!response.ok||!d.success)throw Error(d.message||"Identifiants incorrects");
        const session={token:d.token,expires_at:d.expires_at,staff:d.staff};sessionStorage.setItem(STAFF_KEY,JSON.stringify(session));localStorage.removeItem(ADMIN_KEY);setAdmin("");setStaff(session);setDateBasis(d.staff?.slot==="vendeuse_1"?"received":"assigned");window.dispatchEvent(new Event("marbre-staff-auth"));
      }
      setLoginPassword("");
    }catch(e){setError(e.message);}
  }
  function logout(){localStorage.removeItem(ADMIN_KEY);sessionStorage.removeItem(STAFF_KEY);setAdmin("");setStaff(null);setChosen(null);setOrders([]);window.dispatchEvent(new Event("marbre-staff-auth"));}
  async function choose(q){
    setError("");setNotice("");
    try{
      const d=await request("?id="+q.id);
      setChosen(d.quote);setForm(formFrom(d.quote));setHistory(d.history||[]);setDetailImage(d.imageUrl||null);setDetailPhotoData("");setImageBroken(false);
    }catch(e){setError(e.message);}
  }
  async function chooseProductImage(event,target="new") {
    const savePhoto=target==="detail"?setDetailPhotoData:setNewImage;
    const file=event.target.files?.[0];
    if(!file){savePhoto("");return;}
    if(!["image/jpeg","image/png","image/webp"].includes(file.type)){
      setError("Choisissez une photo JPG, PNG ou WEBP.");return;
    }
    if(file.size>15*1024*1024){setError("La photo doit faire moins de 15 Mo avant compression.");return;}
    try{
      const dataUrl=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(reader.result);
        reader.onerror=()=>reject(Error("Impossible de lire la photo"));
        reader.readAsDataURL(file);
      });
      const photo=new Image();
      await new Promise((resolve,reject)=>{
        photo.onload=resolve;photo.onerror=()=>reject(Error("Photo invalide"));
        photo.src=dataUrl;
      });
      const ratio=Math.min(1,1280/Math.max(photo.width,photo.height));
      const canvas=document.createElement("canvas");
      canvas.width=Math.max(1,Math.round(photo.width*ratio));
      canvas.height=Math.max(1,Math.round(photo.height*ratio));
      const context=canvas.getContext("2d");
      context.fillStyle="#ffffff";context.fillRect(0,0,canvas.width,canvas.height);
      context.drawImage(photo,0,0,canvas.width,canvas.height);
      const optimized=canvas.toDataURL("image/jpeg",0.76);
      if(optimized.length>2900000)throw Error("Photo trop grande après compression. Choisissez une photo plus petite.");
      savePhoto(optimized);setError("");
    }catch(error){setError(error.message);savePhoto("");}
  }
  async function uploadSelectedPhoto(){
    if(!chosen||!detailPhotoData||busy)return;
    setBusy(true);setError("");setNotice("");
    try{
      await request("",{method:"POST",body:JSON.stringify({action:"photo",id:chosen.id,image_data:detailPhotoData})});
      setNotice("Photo du produit enregistrée et visible par la vendeuse.");
      await choose({id:chosen.id});
    }catch(error){setError(error.message);}
    finally{setBusy(false);}
  }
  async function importTelegramArchive(file){
    if(!file||archiveBusy)return;
    setError("");setNotice("");setArchiveProgress(null);
    if(!/\.json$/i.test(file.name)||file.size>25*1024*1024){
      setError("Sélectionnez un export JSON Telegram de 25 Mo maximum.");return;
    }
    setArchiveBusy(true);
    try{
      const exported=JSON.parse(await file.text());
      const chat=Array.isArray(exported?.messages)?exported:
        exported?.chats?.list?.find(item=>item?.name==="marbredeclasseshop Group");
      if(!chat||String(chat.name||"").trim()!=="marbredeclasseshop Group"||!Array.isArray(chat.messages))
        throw Error("Export invalide : choisissez l'historique JSON du groupe marbredeclasseshop Group.");
      const originalCount=chat.messages.length;
      const all=chat.messages.filter(m=>Number.isSafeInteger(Number(m?.id))&&Number(m.id)>0)
        .map(m=>({id:m.id,date:m.date||null,text:m.text||"",from:m.from||""}));
      if(!all.length)throw Error("Aucun message exploitable trouvé dans le fichier.");
      const totals={examined:0,imported:0,duplicates:0,not_orders:0,invalid:0,errors:0};
      for(let offset=0;offset<all.length;offset+=35){
        const batch=all.slice(offset,offset+35);
        const response=await fetch("/api/admin-sales",{
          method:"POST",
          headers:{...headers,"Content-Type":"application/json"},
          body:JSON.stringify({action:"telegram_archive",group:chat.name,messages:batch})
        });
        const data=await response.json();
        if(!response.ok||!data.success)throw Error(data.message||"Import Telegram interrompu.");
        for(const key of Object.keys(totals))totals[key]+=Number(data.stats?.[key]||0);
        setArchiveProgress({processed:Math.min(offset+35,all.length),total:all.length,...totals});
      }
      setNotice("Archive Telegram analysée : "+originalCount+" messages, "+totals.imported+
        " commandes importées, "+totals.duplicates+" doublons ignorés, "+totals.errors+" erreurs.");
      await Promise.all([fetchOrders(),fetchMetrics()]);
    }catch(error){setError("Import Telegram : "+error.message);}
    finally{setArchiveBusy(false);}
  }
  async function createLead(e){
    e.preventDefault();if(busy)return;
    setBusy(true);setError("");setNotice("");
    try{
      const d=await request("",{method:"POST",body:JSON.stringify({action:"create",...newLead,image_data:newImage||null})});
      setNotice("Commande manuelle N°"+d.id+" créée. "+(isManager?"Elle est automatiquement attribuée à FARIDA si aucun responsable n’était désigné.":"Elle est attribuée à votre compte."));
      setNewLead(emptyLead);setNewImage("");setShowCreate(false);
      await fetchOrders();
      await choose({id:d.id});
    }catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  async function quickSaveStatus(event){
    event.preventDefault();
    if(!quickOrder||!quickStatus||quickSaving)return;
    if(quickOrder.converted_to_sale&&quickStatus!=="vendue"){
      setQuickError("Vente déjà enregistrée : correction réservée au directeur.");return;
    }
    if(quickStatus==="vendue"&&!window.confirm(
      "Confirmez-vous que le client de la commande #"+quickOrder.id+
      " a réellement acheté pour "+money(quickSaleAmount)+" ?"
    ))return;
    setQuickSaving(true);setQuickError("");setQuickDone("");
    try{
      const payload={action:"update",id:quickOrder.id,status:quickStatus,
        assigned_to:quickOrder.assigned_to,
        ...(quickStatus==="reportee"?{follow_up_date:quickDate}:{}),
        ...(["pas_interesse","annulee","commande_faute"].includes(quickStatus)?
          {rejection_reason:quickReason,rejection_other:quickReason==="autre"?quickOther:""}:{}),
        ...(quickStatus==="vendue"?{sale_amount:quickSaleAmount,confirm_sale:true}:{})
      };
      const saved=await request("",{method:"POST",body:JSON.stringify(payload)});
      setQuickDone("Commande #"+quickOrder.id+" mise à jour : "+label(STATUS,quickStatus)+".");
      setQuickMatches(list=>list.map(q=>q.id===quickOrder.id?{
        ...q,crm_status:quickStatus,converted_to_sale:quickStatus==="vendue"?true:q.converted_to_sale,
        sale_amount:quickStatus==="vendue"?Number(quickSaleAmount):q.sale_amount
      }:q));
      await Promise.all([fetchOrders(),fetchMetrics()]);
      if(chosen?.id===quickOrder.id)await choose({id:quickOrder.id});
      if(saved.googleWarning||saved.metaWarning)setQuickDone(p=>p+" "+(saved.googleWarning||saved.metaWarning));
    }catch(error){setQuickError(error.message);}
    finally{setQuickSaving(false);}
  }
  async function saveOrder(e){
    e.preventDefault();if(!chosen||busy)return;
    if(form.status==="vendue"&&!chosen.converted_to_sale&&!window.confirm("Confirmez-vous une VENTE RÉELLE pour la commande N°"+chosen.id+" au montant de "+money(form.sale_amount)+" ?"))return;
    setBusy(true);setError("");setNotice("");
    try{
      const d=await request("",{method:"POST",body:JSON.stringify({action:"update",id:chosen.id,...form,confirm_sale:form.status==="vendue"})});
      const msg={envoye:"Conversion Purchase reçue par Meta.",deja_envoye:"Conversion déjà envoyée.",sans_consentement:"Aucune conversion Meta : consentement absent.",origine_manuelle:"Commande manuelle : aucune conversion Meta envoyée.",en_cours:"Conversion Meta déjà en traitement.",erreur:"Envoi Meta non confirmé."};
      setNotice("Suivi enregistré. "+(msg[d.meta]||"")+(d.googleWarning?" "+d.googleWarning:"")+(d.metaWarning?" "+d.metaWarning:""));
      await Promise.all([fetchOrders(),fetchMetrics(),choose({id:chosen.id})]);
      if(form.status==="vendue")setSalesRevision(r=>r+1);
    }catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  async function saveTarget(slot){
    const settings=teamSettings[slot];
    setBusy(true);setError("");setNotice("");
    try{
      const response=await fetch("/api/whatsapp-staff-auth",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({action:"update_settings",slot,...settings})});
      const d=await response.json();if(!response.ok||!d.success)throw Error(d.message||"Erreur");
      setNotice("Objectif et date de début enregistrés pour "+label(OWNERS,slot)+".");
      await Promise.all([fetchTeam(),fetchMetrics()]);
    }catch(e){setError(e.message);}
    finally{setBusy(false);}
  }

  if(!logged)return <main className="sales-page sales-login">
    <form onSubmit={login} className="sales-login-card">
      <h1>MARBRE DE CLASSE · Ventes</h1>
      <p>Suivi des commandes et performance commerciale.</p>
      <div className="sales-login-types"><button type="button" className={mode==="admin"?"active":""} onClick={()=>setMode("admin")}>Directeur</button><button type="button" className={mode==="staff"?"active":""} onClick={()=>setMode("staff")}>Équipe</button></div>
      {mode==="staff"&&<input type="email" placeholder="Email professionnel" required value={email} onChange={e=>setEmail(e.target.value)}/>}
      <input type="password" placeholder={mode==="admin"?"Code administrateur":"Mot de passe"} required value={loginPassword} onChange={e=>setLoginPassword(e.target.value)}/>
      <button type="submit">Connexion</button>{error&&<p className="sales-error">{error}</p>}
    </form>
  </main>;

  // The staff sales workspace is intentionally one-screen: direct sales and pending orders only.
  // Manager and other users retain their full CRM dashboard.
  if(faridaSharedView)return <main className="sales-page sales-page-farida">
    {error&&<div role="alert" className="sales-error">{error}</div>}
    {notice&&<div role="status" className="sales-notice">{notice}</div>}
    <DirectSaleForm request={request} productSuggestions={CRM_PRODUCTS}
      onSaved={async()=>{await Promise.all([fetchOrders(),fetchMetrics()]);setSalesRevision(v=>v+1);}}/>
    <FaridaSalesProgress request={request} period={faridaPeriod}
      onPeriodChange={(start,end)=>{
        setFaridaPeriod({start,end});
        setFaridaQueueFilter({status:"all",from:start,to:end,key:Date.now()});
      }}
      onOpenSales={(start,end)=>{
        setFaridaPeriod({start,end});
        setFaridaQueueFilter({status:"sales",from:start,to:end,key:Date.now()});
      }}/>
    <SalesFollowUpQueue
      orders={orders} request={request}
      refresh={()=>Promise.all([fetchOrders(),fetchMetrics()])}
      canEdit={q=>q.assigned_to===role}
      staffName={staff?.staff?.display_name||"FARIDA"}
      externalFilter={faridaQueueFilter}
      onPeriodChange={(start,end)=>setFaridaPeriod({start,end})}
    />
    <div className="sales-farida-footer">
      <button type="button" onClick={()=>{fetchOrders();fetchMetrics();}}>Actualiser</button>
      <button type="button" onClick={logout}>Déconnexion</button>
    </div>
  </main>;

  return <main className="sales-page">
    <header className="sales-page-header">
      <div><small>MARBRE DE CLASSE · CRM</small><h1>Commandes & performance</h1><p>{isManager?"Répartition des nouveaux contacts et pilotage des vendeuses.":faridaSharedView?"Toutes vos commandes, anciennes et nouvelles. Mettez à jour leur statut après chaque contact.":"Vos commandes attribuées, rappels et chiffre d'affaires."}</p></div>
      <div className="sales-header-actions"><Link to="/admin/whatsapp">Conversations WhatsApp</Link><button type="button" onClick={()=>setShowCreate(!showCreate)}>+ Nouvelle commande</button><button type="button" onClick={()=>{fetchOrders();fetchMetrics();}}>Actualiser</button><button type="button" onClick={logout}>Déconnexion</button></div>
    </header>
    {error&&<div role="alert" className="sales-error">{error}</div>}
    {notice&&<div role="status" className="sales-notice">{notice}</div>}
    {!faridaSharedView&&<section className="sales-quick-update" aria-label="Mise à jour rapide du statut">
      <div className="sales-quick-head">
        <div><small>Suivi des commandes</small><h2>⚡ Mise à jour rapide</h2>
          <p>Numéro de téléphone → commande → statut. Sans ouvrir la fiche complète.</p>
        </div>
      </div>
      <div className="sales-quick-phone-row">
        <label htmlFor="sales-quick-phone">Téléphone du client
          <input id="sales-quick-phone" type="tel" inputMode="tel" autoComplete="tel"
            placeholder="06 12 34 56 78" value={quickPhone} onChange={e=>{
              setQuickPhone(e.target.value);setQuickSelectedId("");setQuickDone("");setQuickError("");
            }}/>
        </label>
        {quickLookupLoading&&<small role="status">Recherche du client…</small>}
      </div>
      {quickPhone.length>0&&!quickPhoneValid&&
        <p className="sales-quick-hint">Saisissez un numéro marocain complet : 06…, 07… ou +212…</p>}
      {quickPhoneValid&&!quickLookupLoading&&quickMatches.length===0&&!quickError&&
        <p className="sales-quick-hint">Aucune commande associée à ce numéro.</p>}
      {quickMatches.length>0&&<form onSubmit={quickSaveStatus} className="sales-quick-form">
        <label>Commande à mettre à jour
          {quickMatches.length>1&&<small>Ce numéro possède {quickMatches.length} commandes. Choisissez celle concernée.</small>}
          <select required value={quickSelectedId} onChange={e=>setQuickSelectedId(e.target.value)}>
            <option value="">Sélectionner la commande</option>
            {quickMatches.map(q=><option key={q.id} value={String(q.id)}>
              {"#"+q.id+" · "+(q.product_name||"Produit")+" · "+label(STATUS,q.crm_status)}
            </option>)}
          </select>
        </label>
        {quickOrder&&<>
          <div className="sales-quick-order" aria-live="polite">
            <strong>{quickOrder.name} · Commande #{quickOrder.id}</strong>
            <span>{quickOrder.product_name}</span>
            <small>{quickOrder.created_at?new Date(quickOrder.created_at).toLocaleDateString("fr-FR"):""} · {quickOrder.crm_campaign_name||quickOrder.crm_source_detail||quickOrder.crm_source}</small>
            <span>Statut actuel : <strong>{label(STATUS,quickOrder.crm_status)}</strong></span>
          </div>
          <label>Nouveau statut
            <select required value={quickStatus} onChange={e=>{setQuickStatus(e.target.value);setQuickError("");setQuickDone("");}}>
              <option value="">Choisir le statut</option>
              {STATUS.filter(([value])=>!["demande_non_verifiee","demande_contestee"].includes(value)||(isManager&&originSite(quickOrder)==="com"&&quickOrder.whatsapp_confirmation_enabled)).map(([value,name])=><option key={value} value={value}>{name}</option>)}
            </select>
          </label>
          {quickStatus==="vendue"&&<label>Montant réellement vendu (DH)
            <input type="number" min="0.01" step="0.01" required placeholder="Montant de la vente"
              value={quickSaleAmount} onChange={e=>setQuickSaleAmount(e.target.value)}/>
            <small>Vérifier le montant réel avant validation de la vente.</small>
          </label>}
          {quickStatus==="reportee"&&<label>Date du rappel
            <input type="date" required min={today()} value={quickDate} onChange={e=>setQuickDate(e.target.value)}/>
          </label>}
          {["pas_interesse","annulee","commande_faute"].includes(quickStatus)&&<>
            <label>Motif
              <select required value={quickReason} onChange={e=>setQuickReason(e.target.value)}>
                <option value="">Choisir le motif</option>
                {REASONS.map(([value,name])=><option key={value} value={value}>{name}</option>)}
              </select>
            </label>
            {quickReason==="autre"&&<label>Précision
              <input required value={quickOther} maxLength={250} onChange={e=>setQuickOther(e.target.value)}/>
            </label>}
          </>}
          <button type="submit" disabled={quickSaving||!quickStatus||
            (quickOrder.converted_to_sale&&quickStatus!=="vendue")}>
            {quickSaving?"Enregistrement…":"✓ Enregistrer le statut"}
          </button>
        </>}
      </form>}
      {quickError&&<p className="sales-error" role="alert">{quickError}</p>}
      {quickDone&&<p className="sales-notice" role="status">{quickDone}</p>}
    </section>}
    <DirectSaleForm request={request} productSuggestions={CRM_PRODUCTS}
      onSaved={async()=>{await Promise.all([fetchOrders(),fetchMetrics()]);setSalesRevision(v=>v+1);}}/>
    {faridaSharedView&&<SalesFollowUpQueue
      orders={orders} request={request}
      refresh={()=>Promise.all([fetchOrders(),fetchMetrics()])}
      canEdit={q=>isManager||q.assigned_to===role}
      staffName={staff?.staff?.display_name||"FARIDA"}
    />}
    <SalesAlerts headers={headers} role={role}/>
    <div className="sales-performance">
      {metrics.map(m=><article key={m.slot}>
        <strong>{m.name}</strong><small>{m.cycle_start?"CA du cycle 17→16":"CA du mois"}</small><b>{money(m.totals.monthly)}</b>
        <small>{m.cycle_start?"Cycle du "+m.cycle_start+" au "+m.cycle_end:"Depuis le "+(m.work_start_date||"début du mois")}: {m.cycle_start?money(m.totals.monthly):money(m.totals.since_start)}</small>
        <small>Période sélectionnée : {money(m.totals.filtered)}</small>
        <small>Commandes attribuées sur la période : <strong>{m.assignedInPeriod}</strong></small>
        <div className="sales-goal"><span>Objectif mensuel : {money(m.monthly_target)}</span>{m.progress!==null&&<span>{m.progress}%</span>}</div>
        {m.progress!==null&&<div className="sales-progress"><span style={{width:Math.min(100,m.progress)+"%"}}/></div>}
        {m.progress!==null&&m.progress>=100&&<strong className="sales-bonus-reached">🏆 Objectif atteint — prime à vérifier avec le directeur</strong>}
      </article>)}
      {!metrics.length&&<p>Aucun compte commercial actif configuré.</p>}
    </div>

    {isManager&&<SalesChannelSummary request={request} from={from} to={to} revision={salesRevision}/>}
    {isManager&&<CampaignReport orders={orders} from={from} to={to} dateBasis={dateBasis}/>}
    {isManager&&<details className="sales-targets">
      <summary>⚙️ Objectifs, primes et dates de début des vendeuses</summary>
      <p>Les montants servent de référence pour le calcul de la prime. Aucune prime n'est versée automatiquement.</p>
      {team.map(u=><div key={u.slot} className="sales-target-row">
        <strong>{label(OWNERS,u.slot)} · {u.display_name}</strong>
        <label>Date de début<input type="date" value={teamSettings[u.slot]?.work_start_date||""} onChange={e=>setTeamSettings(p=>({...p,[u.slot]:{...p[u.slot],work_start_date:e.target.value}}))}/></label>
        <label>Objectif mensuel DH<input type="number" min="0" step="1" value={teamSettings[u.slot]?.monthly_target||"0"} onChange={e=>setTeamSettings(p=>({...p,[u.slot]:{...p[u.slot],monthly_target:e.target.value}}))}/></label>
        <button type="button" disabled={busy} onClick={()=>saveTarget(u.slot)}>Enregistrer</button>
      </div>)}
      {!team.length&&<p>Créez d'abord les comptes des vendeuses dans l'onglet Équipe de WhatsApp.</p>}
    </details>}

    {isManager&&<details className="sales-targets sales-telegram-archive">
      <summary>📥 Importer les anciennes commandes de Telegram</summary>
      <p>Importez uniquement l'archive <strong>JSON</strong> du groupe <strong>marbredeclasseshop Group</strong>, exportée avec Telegram Desktop. Les commandes déjà présentes ne sont pas dupliquées. Les autres messages sont ignorés ; les nouvelles commandes sont attribuées à FARIDA.</p>
      <label className="sales-import-file">Choisir le fichier result.json
        <input type="file" accept=".json,application/json" disabled={archiveBusy}
          onChange={e=>{const file=e.target.files?.[0];if(file)importTelegramArchive(file);e.target.value="";}}/>
      </label>
      {archiveBusy&&<p role="status">Analyse et import en cours… {archiveProgress?archiveProgress.processed+" / "+archiveProgress.total:"Lecture du fichier"}</p>}
      {archiveProgress&&!archiveBusy&&<p role="status">Messages analysés : {archiveProgress.examined} · Commandes importées : {archiveProgress.imported} · Déjà présentes : {archiveProgress.duplicates} · Erreurs : {archiveProgress.errors}</p>}
    </details>}

    {showCreate&&<form className="sales-new-lead" onSubmit={createLead}>
      <h2>Nouvelle commande / nouveau contact</h2>
      <div className="sales-form-grid">
        <label>Nom du client<input required value={newLead.name} onChange={e=>setNewLead(p=>({...p,name:e.target.value}))}/></label>
        <label>Téléphone (+212...)<input required type="tel" value={newLead.phone} onChange={e=>setNewLead(p=>({...p,phone:e.target.value}))}/></label>
        <label>Ville
          <select value={newLead.city} onChange={e=>setNewLead(p=>({...p,city:e.target.value}))}>
            <option value="">Choisir une ville au Maroc</option>
            {MOROCCO_CITIES.map(c=><option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label>Produit souhaité
          <select required value={newLead.product_name} onChange={e=>setNewLead(p=>({...p,product_name:e.target.value}))}>
            <option value="">Choisir un produit</option>
            {CRM_PRODUCTS.map(p=><option key={p} value={p}>{p}</option>)}
          </select>
        </label>
        <label>Prix estimé DH (facultatif)<input type="number" min="0" value={newLead.total_price} onChange={e=>setNewLead(p=>({...p,total_price:e.target.value}))}/></label>
        <label>Source du client<select value={newLead.source} onChange={e=>setNewLead(p=>({...p,source:e.target.value}))}>{SOURCES.map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label>
        <label>Précisions sur la source<input placeholder="Ex. client qui nous a recommandé" value={newLead.source_detail} onChange={e=>setNewLead(p=>({...p,source_detail:e.target.value}))}/></label>
        <label>Note<textarea value={newLead.note} onChange={e=>setNewLead(p=>({...p,note:e.target.value}))}/></label>
        <label>Photo du produit (facultative)
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={chooseProductImage} />
          <small>JPG / PNG / WEBP. La photo est optimisée puis conservée en espace privé.</small>
          {newImage&&<img src={newImage} alt="Aperçu du produit choisi" className="sales-photo-preview"/>}
        </label>
      </div>
      <button disabled={busy} type="submit">Créer la commande</button>
      <p>{isManager?"Les nouveaux contacts non attribués seront automatiquement confiés à FARIDA.":"Cette commande sera automatiquement attribuée à votre propre compte."}</p>
    </form>}

    <section className="sales-filters">
      <label>Recherche<input type="search" placeholder="Nom, téléphone, n°..." value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <label>Statut<select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="all">Tous les statuts</option>{STATUS.filter(([v])=>isManager||!["demande_non_verifiee","demande_contestee"].includes(v)).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label>
      <label>Canal<select value={sourceFilter} onChange={e=>setSourceFilter(e.target.value)}><option value="all">Tous les canaux</option>{SOURCES.map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label>
      <label>Site de commande<select value={siteFilter} onChange={e=>setSiteFilter(e.target.value)}><option value="all">Tous les sites</option><option value="com">MARBREDECLASSE.COM</option><option value="shop">MARBREDECLASSE.SHOP</option><option value="other">Autres canaux</option></select></label>
      <label>Origine publicitaire<select value={adFilter} onChange={e=>setAdFilter(e.target.value)}><option value="all">Toutes les publicités</option><option value="meta">Meta Ads</option><option value="google">Google Ads</option><option value="unknown">Non identifiée</option></select></label>
      {isManager&&<label>Type de vente
        <select value={saleCategoryFilter} onChange={e=>setSaleCategoryFilter(e.target.value)}>
          <option value="all">Toutes les commandes / ventes</option>
          {SALE_CATEGORIES.map(([value,name])=><option key={value} value={value}>{name}</option>)}
        </select>
      </label>}
      <label>Nom de l'annonce / Campagne
        <input type="search" list="sales-known-ad-names" value={adNameFilter}
          onChange={e=>setAdNameFilter(e.target.value)} placeholder="Rechercher ou choisir une campagne..."
          aria-label="Filtrer par nom de l'annonce ou de la campagne"/>
        <datalist id="sales-known-ad-names">
          {adNameOptions.map(name=><option key={name} value={name}/>)}
        </datalist>
      </label>
      {isManager&&<label>Responsable<select value={ownerFilter} onChange={e=>setOwnerFilter(e.target.value)}><option value="all">Toute l'équipe</option><option value="none">Non attribué</option>{OWNERS.filter(([v])=>v).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label>}
      <label>Filtrer selon<select value={dateBasis} onChange={e=>setDateBasis(e.target.value)}><option value="assigned">Date d'attribution</option><option value="received">Date de réception</option></select></label>
      <label>Du<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label>
      <label>Au<input type="date" min={from||undefined} value={to} onChange={e=>setTo(e.target.value)}/></label>
      <button type="button" onClick={()=>{setFrom("");setTo("");setSearch("");setStatusFilter("all");setSourceFilter("all");setSiteFilter("all");setAdFilter("all");setSaleCategoryFilter("all");setAdNameFilter("");setOwnerFilter("all");}}>Effacer les filtres</button>
    </section>
    <div className="sales-grid">
      <aside className="sales-order-list">
        <h2>Commandes ({filtered.length})</h2>
        {filtered.map(q=><button key={q.id} type="button" className={"sales-order "+(chosen?.id===q.id?"selected":"")} onClick={()=>choose(q)}>
          <div><strong>#{q.id} · {q.name}</strong><span>{label(STATUS,q.crm_status)}</span></div>
          <small>{q.phone} · {q.product_name||"Produit non précisé"}</small>
          {q.crm_status==="demande_non_verifiee"&&<small>⏳ En attente de confirmation WhatsApp</small>}
          {q.whatsapp_confirmed_at&&<small>✓ Confirmée sur WhatsApp</small>}
          {q.crm_do_not_contact&&<small role="alert">⛔ NE PAS CONTACTER</small>}
          {q.total_price!=null&&<small>Produit : {money(q.total_price)}{q.crm_shipping_fee!=null?" · Livraison : "+money(q.crm_shipping_fee):""}</small>}
          {q.total_price!=null&&q.crm_shipping_fee!=null&&<strong className="sales-order-total">Total : {money(Number(q.total_price)+Number(q.crm_shipping_fee))}</strong>}
          <SourceBadges order={q}/>
          {getSaleCategory(q)&&<span className={"sales-sale-category sales-sale-category-"+getSaleCategory(q)}>
            {label(SALE_CATEGORIES,getSaleCategory(q))}
          </span>}
          <small>{q.assigned_to?label(OWNERS,q.assigned_to):"🔒 Non attribué"}</small>
          <small>Reçue : {q.created_at?new Date(q.created_at).toLocaleString("fr-FR"):"—"}</small>
          {q.crm_assigned_at&&<small>Attribuée : {new Date(q.crm_assigned_at).toLocaleString("fr-FR")}</small>}
          {q.crm_status==="reportee"&&q.crm_follow_up_date&&<small>📅 Rappel : {q.crm_follow_up_date}</small>}
        </button>)}
        {!filtered.length&&<p className="sales-empty-search">Aucune commande correspondante dans le CRM. Vérifiez le numéro (06... ou +212...), les filtres, ou créez un contact manuel si cette commande provient d’un ancien système non importé.</p>}
      </aside>
      <section className="sales-order-detail">
        {!chosen?<div className="sales-empty">Sélectionnez une commande pour la traiter et l'attribuer.</div>:<form onSubmit={saveOrder}>
          <div className="sales-detail-heading">
            <h2>Commande #{chosen.id}</h2>
            <strong>{chosen.name}</strong>
            <p>{chosen.crm_do_not_contact?<span>{chosen.phone}</span>:<a href={"tel:+"+String(chosen.phone||"").replace(/\D/g,"")}>{chosen.phone}</a>} · {chosen.city||"Ville à confirmer"}</p>
            <p>{chosen.product_name}</p>
            {chosen.crm_status==="demande_non_verifiee"&&<p className="sales-info">⏳ Demande non vérifiée : attendre la confirmation du client sur WhatsApp avant tout appel commercial.</p>}
            {chosen.crm_status==="demande_non_verifiee"&&chosen.contact_consent!==true&&<p className="sales-info" role="alert">⚠️ Le formulaire source n’a pas transmis de consentement WhatsApp. Ne pas appeler. Le formulaire doit être mis à jour avant de contacter ce client.</p>}
            {chosen.whatsapp_confirmed_at&&<p className="sales-info">✓ Le client a confirmé sa demande sur WhatsApp le {new Date(chosen.whatsapp_confirmed_at).toLocaleString("fr-FR")}.</p>}
            {chosen.whatsapp_confirmation_error&&<p className="sales-info" role="alert">⚠️ Envoi WhatsApp non confirmé : {chosen.whatsapp_confirmation_error}</p>}
            {chosen.crm_do_not_contact&&<p className="sales-info" role="alert">⛔ NE PAS CONTACTER : le destinataire a contesté cette demande ou demandé à ne plus être contacté.</p>}
            <div className="sales-order-summary">
              <div><span>Prix du produit</span><strong>{chosen.total_price!=null?money(chosen.total_price):"À confirmer"}</strong></div>
              <div><span>Frais de livraison</span><strong>{chosen.crm_shipping_fee!=null?money(chosen.crm_shipping_fee):"À confirmer"}</strong></div>
              <div className="sales-order-grand-total"><span>Total estimé avec livraison</span><strong>{chosen.total_price!=null&&chosen.crm_shipping_fee!=null?money(Number(chosen.total_price)+Number(chosen.crm_shipping_fee)):"À confirmer"}</strong></div>
            </div>
            <div className="sales-order-metadata">
              {chosen.crm_offer_number&&<p><b>Offre :</b> {chosen.crm_offer_number}</p>}
              {chosen.crm_offer_reference&&<p><b>Référence :</b> {chosen.crm_offer_reference}</p>}
              {chosen.crm_language&&<p><b>Langue :</b> {chosen.crm_language}</p>}
              <p><b>Canal :</b> {label(SOURCES,chosen.crm_source)}</p>
              <SourceBadges order={chosen}/>
              {chosen.crm_ad_source&&<p><b>Source publicitaire :</b> {chosen.crm_ad_source}</p>}
              {chosen.crm_ad_support&&<p><b>Support :</b> {chosen.crm_ad_support}</p>}
              {chosen.crm_ad_campaign&&<p><b>Campagne :</b> {chosen.crm_ad_campaign}</p>}
              {chosen.crm_campaign_name&&<p><b>Nom de la campagne :</b> {chosen.crm_campaign_name}</p>}
              {!chosen.crm_campaign_name&&chosen.crm_campaign_utm_label&&<p><b>Campagne (UTM) :</b> {chosen.crm_campaign_utm_label}</p>}
              {chosen.crm_ad_name&&<p><b>Nom de l'annonce :</b> {chosen.crm_ad_name}</p>}
              {chosen.crm_ad_campaign&&<p><b>Identifiant campagne :</b> {chosen.crm_ad_campaign}</p>}
              {chosen.crm_ad_id&&<p><b>Identifiant annonce :</b> {chosen.crm_ad_id}</p>}
              {chosen.crm_product_page_url&&/^https:\/\/(?:marbredeclasse\.shop|www\.marbredeclasse\.com)\/offers\/\d+\/$/.test(chosen.crm_product_page_url)&&
                <p><a href={chosen.crm_product_page_url} target="_blank" rel="noopener noreferrer">Voir la fiche produit originale</a></p>}
            </div>
            {(detailImage||chosen.crm_product_image_url)&&!imageBroken?
              <img src={detailImage||chosen.crm_product_image_url} alt={"Photo réelle : "+chosen.product_name} className="sales-photo-preview sales-order-product-photo" referrerPolicy="no-referrer" onError={()=>setImageBroken(true)}/>:
              <p className="sales-photo-missing">Photo non disponible automatiquement. Vous pouvez ajouter la photo exacte du produit ci-dessous.</p>}
            <div className="sales-photo-upload" hidden={!canEditChosen}>
              <label>Ajouter ou remplacer la photo du produit
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={event=>chooseProductImage(event,"detail")}/>
              </label>
              {detailPhotoData&&<><img src={detailPhotoData} alt="Aperçu de la photo à enregistrer" className="sales-photo-preview"/>
                <button type="button" disabled={busy} onClick={uploadSelectedPhoto}>Enregistrer la photo</button></>}
            </div>
          </div>
          {!canEditChosen&&<p className="sales-info">Commande non attribuée à votre compte ou numéro en liste de non-contact : aucun appel ne doit être effectué.</p>}
          <fieldset className="sales-edit-fieldset" disabled={!canEditChosen}>
          <div className="sales-form-grid">
            <label>Statut<select value={form.status} onChange={e=>setForm(p=>({...p,status:e.target.value}))}>{STATUS.filter(([v])=>isManager||!["demande_non_verifiee","demande_contestee"].includes(v)).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label>
            <label>Responsable<select value={isManager?form.assigned_to:role} disabled={!isManager} onChange={e=>setForm(p=>({...p,assigned_to:e.target.value}))}>
              {OWNERS.filter(([v])=>isManager||v===role).map(([v,n])=><option key={v} value={v}>{n}</option>)}
            </select></label>
            {form.status==="reportee"&&<label>Date du report (jour/mois/année)<input type="date" required min={today()} value={form.follow_up_date} onChange={e=>setForm(p=>({...p,follow_up_date:e.target.value}))}/></label>}
            {["pas_interesse","annulee","commande_faute"].includes(form.status)&&<>
              <label>Motif de refus<select required value={form.rejection_reason} onChange={e=>setForm(p=>({...p,rejection_reason:e.target.value}))}><option value="">Sélectionnez un motif</option>{REASONS.map(([v,n])=><option key={v} value={v}>{n}</option>)}</select></label>
              {form.rejection_reason==="autre"&&<label>Autre motif<input required value={form.rejection_other} onChange={e=>setForm(p=>({...p,rejection_other:e.target.value}))}/></label>}
            </>}
            {form.status==="vendue"&&<label>Montant final de la vente (DH)<input type="number" min="0.01" step="0.01" required value={form.sale_amount} onChange={e=>setForm(p=>({...p,sale_amount:e.target.value}))}/></label>}
          </div>
          {form.status==="vendue"&&<p className="sales-info">Un événement Purchase n'est envoyé à Meta que pour une vente vérifiée provenant du site, avec consentement marketing, et s'il n'a pas déjà été envoyé.</p>}
          <label className="sales-full-note">Notes internes<textarea rows={3} value={form.note} onChange={e=>setForm(p=>({...p,note:e.target.value}))}/></label>
          <button type="submit" disabled={busy||!canEditChosen}>{busy?"Enregistrement...":"Enregistrer la commande"}</button>
          </fieldset>
          <details className="sales-history"><summary>Historique ({history.length})</summary>{history.map(h=><p key={h.id}><strong>{label(STATUS,h.new_status)}</strong> · {h.changed_by} · {new Date(h.created_at).toLocaleString("fr-FR")}</p>)}</details>
        </form>}
      </section>
    </div>
  </main>;
}

