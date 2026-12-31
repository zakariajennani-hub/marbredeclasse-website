import {useEffect,useMemo,useState} from "react";
import "./DirectSaleForm.css";

const SOURCES=[
  ["showroom","🏬 Visite au showroom"],
  ["recommandation","🤝 Recommandation d’un client"],
  ["telephone","📞 Appel téléphonique"],
  ["autre","Autre vente directe"]
];
const initial=()=>({name:"",phone:"",city:"",product_name:"",amount:"",source:"showroom",source_detail:"",note:""});
const normalize=value=>{
  let digits=String(value||"").replace(/\D/g,"");
  if(digits.startsWith("00"))digits=digits.slice(2);
  if(digits.startsWith("0")&&digits.length===10)digits="212"+digits.slice(1);
  if(/^[67]\d{8}$/.test(digits))digits="212"+digits;
  return /^212[67]\d{8}$/.test(digits)?digits:"";
};
const currency=v=>Number(v||0).toLocaleString("fr-FR")+" DH";
export default function DirectSaleForm({request,onSaved,productSuggestions=[]}){
  const [open,setOpen]=useState(false);
  const [form,setForm]=useState(initial);
  const [lookup,setLookup]=useState({phone:"",orders:[],loading:false,checked:false});
  const [existingChoice,setExistingChoice]=useState("");
  const [separate,setSeparate]=useState(false);
  const [confirmed,setConfirmed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [key,setKey]=useState(()=>crypto.randomUUID());
  const phone=normalize(form.phone);
  const validAmount=Number.isFinite(Number(form.amount))&&Number(form.amount)>0;
  const available=lookup.phone===phone&&lookup.checked&&!lookup.loading;
  const matches=available?lookup.orders:[];
  const previous=useMemo(()=>matches.find(q=>String(q.id)===existingChoice)||null,[matches,existingChoice]);
  useEffect(()=>{
    setExistingChoice("");setSeparate(false);setError("");setConfirmed(false);
    if(!phone){setLookup({phone:"",orders:[],loading:false,checked:false});return;}
    let cancelled=false;
    setLookup({phone,orders:[],loading:true,checked:false});
    const task=setTimeout(async()=>{
      try{
        const result=await request("?"+new URLSearchParams({action:"quick_find",phone}));
        if(!cancelled)setLookup({phone,orders:result.orders||[],loading:false,checked:true});
      }catch(e){
        if(!cancelled){
          setLookup({phone,orders:[],loading:false,checked:false});
          setError("Vérification du numéro impossible : "+e.message);
        }
      }
    },450);
    return()=>{cancelled=true;clearTimeout(task);};
  },[phone,request]);

  const set=(name,value)=>{
    setForm(prev=>({...prev,[name]:value}));
    setNotice("");setConfirmed(false);
  };
  const save=async event=>{
    event.preventDefault();
    if(busy||!phone||!available||!validAmount||!confirmed)return;
    if(matches.length&&!existingChoice&&!separate){
      setError("Ce client existe déjà. Sélectionnez sa commande ou confirmez une nouvelle vente distincte.");
      return;
    }
    setBusy(true);setError("");setNotice("");
    try{
      const response=previous?await request("",{method:"POST",body:JSON.stringify({
        action:"update",id:previous.id,status:"vendue",assigned_to:previous.assigned_to,
        sale_amount:Number(form.amount),confirm_sale:true
      })}):await request("",{method:"POST",body:JSON.stringify({
        action:"direct_sale",request_key:key,name:form.name,phone:form.phone,city:form.city,
        product_name:form.product_name,source:form.source,source_detail:form.source_detail,
        note:form.note,amount:Number(form.amount),
        confirm_separate_sale:matches.length>0&&separate
      })});
      const id=previous?previous.id:response.id;
      setNotice("✓ Vente #"+id+" enregistrée : "+currency(form.amount)+
        (response.alreadyRecorded?" (déjà enregistrée).":""));
      await onSaved?.();
      setForm(initial());setLookup({phone:"",orders:[],loading:false,checked:false});
      setExistingChoice("");setSeparate(false);setConfirmed(false);
      setKey(crypto.randomUUID());
    }catch(e){
      setError(e.message);
    }finally{setBusy(false);}
  };
  return <section className="ds-form-wrap" aria-label="Enregistrer une vente directe">
    <button type="button" className="ds-open" onClick={()=>{setOpen(v=>!v);setError("");}}>
      <span>💰 Enregistrer une vente directe</span>
      <span aria-hidden="true">{open?"−":"+"}</span>
    </button>
    {!open?<p className="ds-intro">Client du magasin, recommandation ou appel : enregistrez une vente sans passer par le site.</p>:<form onSubmit={save} className="ds-form">
      <p className="ds-intro">Renseignez le client et le montant réellement vendu. Le système vérifie si le numéro a déjà une commande.</p>
      <div className="ds-fields">
        <label>Nom du client *
          <input required maxLength={150} value={form.name} onChange={e=>set("name",e.target.value)} placeholder="Nom et prénom"/>
        </label>
        <label>Téléphone *
          <input required type="tel" inputMode="tel" value={form.phone} onChange={e=>set("phone",e.target.value)} placeholder="06... / 07... / +212..."/>
        </label>
        <label>Produit vendu *
          <input required list="ds-products" maxLength={200} value={form.product_name}
            onChange={e=>set("product_name",e.target.value)} placeholder="Table, chaises, vasque..."/>
          <datalist id="ds-products">{productSuggestions.map(p=><option key={p} value={p}/>)}</datalist>
        </label>
        <label>Montant réel payé / vendu (DH) *
          <input required type="number" min="0.01" max="100000000" step="0.01" value={form.amount}
            onChange={e=>set("amount",e.target.value)} placeholder="Montant réel"/>
        </label>
        <label>Origine du client *
          <select value={form.source} onChange={e=>set("source",e.target.value)}>
            {SOURCES.map(([value,name])=><option key={value} value={value}>{name}</option>)}
          </select>
        </label>
        <label>Ville (facultatif)
          <input maxLength={100} value={form.city} onChange={e=>set("city",e.target.value)}/>
        </label>
        {form.source==="recommandation"&&<label>Recommandé par (facultatif)
          <input maxLength={200} value={form.source_detail} onChange={e=>set("source_detail",e.target.value)} placeholder="Nom du client qui a recommandé"/>
        </label>}
        {form.source==="autre"&&<label>Précision sur la source
          <input maxLength={200} value={form.source_detail} onChange={e=>set("source_detail",e.target.value)}/>
        </label>}
        <label className="ds-full">Note (facultative)
          <textarea rows={2} maxLength={1000} value={form.note} onChange={e=>set("note",e.target.value)} placeholder="Précisions utiles"/>
        </label>
      </div>
      {form.phone.trim()&&!phone&&<p className="ds-hint">Saisissez un numéro marocain complet : 06…, 07… ou +212….</p>}
      {lookup.loading&&<p className="ds-hint" role="status">Recherche des commandes existantes…</p>}
      {available&&matches.length===0&&<p className="ds-match-ok">✓ Aucun autre dossier trouvé pour ce numéro.</p>}
      {available&&matches.length>0&&<div className="ds-matches">
        <strong>⚠️ Ce numéro possède déjà {matches.length} commande(s)</strong>
        <p>Pour éviter une double vente, sélectionnez une commande existante si c’est le même achat. Sinon, confirmez qu’il s’agit d’une vente distincte.</p>
        <label>Rattacher cette vente à une commande existante
          <select value={existingChoice} onChange={e=>{setExistingChoice(e.target.value);setSeparate(false);setConfirmed(false);}}>
            <option value="">— Sélectionner une commande —</option>
            {matches.map(q=><option key={q.id} value={String(q.id)} disabled={q.converted_to_sale}>
              #{q.id} · {q.product_name||"Produit"} · {q.crm_status}{q.converted_to_sale?" (déjà vendue)":""}
            </option>)}
          </select>
        </label>
        {!existingChoice&&<label className="ds-confirm-line">
          <input type="checkbox" checked={separate} onChange={e=>{setSeparate(e.target.checked);setConfirmed(false);}}/>
          Il s’agit d’une nouvelle vente distincte, pas d’un doublon.
        </label>}
        {previous&&<p className="ds-hint">La vente sera ajoutée à la commande #{previous.id}, sans créer de nouvelle commande. Son origine publicitaire existante sera conservée.</p>}
      </div>}
      <label className="ds-confirm-line">
        <input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>
        Je confirme que cette vente est réelle et que le montant est exact.
      </label>
      <button className="ds-save" type="submit" disabled={
        busy||!phone||!available||!validAmount||!confirmed||(matches.length>0&&!existingChoice&&!separate)
      }>{busy?"Enregistrement…":"✓ Enregistrer la vente"}</button>
      {error&&<p className="ds-error" role="alert">{error}</p>}
    </form>}
    {notice&&<p className="ds-notice" role="status">{notice}</p>}
  </section>;
}
