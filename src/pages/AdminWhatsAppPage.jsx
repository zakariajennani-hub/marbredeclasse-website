import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import "./AdminWhatsAppPage.css";
import SalesAlerts from "./SalesAlerts";

const ADMIN_KEY = "marbre_admin_token";
const STAFF_KEY = "marbre_staff_access";
const STATUS = [
  ["nouveau","Nouveau"],["interesse","Intéressé"],["pas_interesse","Pas intéressé"],
  ["a_rappeler","À rappeler"],["pas_reponse","Pas de réponse"],["reportee","Reportée"],
  ["confirmee","Confirmée"],["vendue","Vendue"],["annulee","Annulée"],
  ["commande_faute","Commande erronée"],["doublon","Doublon"],["en_attente","En attente"],
  ["en_production","En production"],["livree","Livrée"]
];
const OWNERS = [
  ["","Non attribué"],["manager","Directeur"],["vendeuse_1","Vendeuse 1"],
  ["vendeuse_2","Vendeuse 2"],["vendeuse_3","Vendeuse 3"],["vendeuse_4","Vendeuse 4"]
];
const statusLabel = (v) => STATUS.find(([value]) => value === v)?.[1] || v || "Nouveau";
const ownerLabel = (v) => OWNERS.find(([value]) => value === v)?.[1] || "Non attribué";
const dateTime = (v) => v ? new Date(v).toLocaleString("fr-FR") : "—";
const money = (v) => `${Number(v || 0).toLocaleString("fr-FR").replace(/[\u202f\u00a0]/g, " ")} DH`;
const initialForm = (c) => ({
  status: c?.crm_status || "nouveau",
  assigned_to: c?.assigned_to || "",
  follow_up_date: c?.follow_up_date || "",
  crm_note: c?.crm_note || "",
  rejection_reason: c?.crm_rejection_reason || "",
  rejection_other: c?.crm_rejection_other || "",
  related_quote_id: c?.related_quote_id ? String(c.related_quote_id) : "",
  sale_amount: c?.sale_amount == null ? "" : String(c.sale_amount)
});

export default function AdminWhatsAppPage() {
  const [adminToken,setAdminToken] = useState(() => localStorage.getItem(ADMIN_KEY) || "");
  const [staffSession,setStaffSession] = useState(() => {
    try {const s=JSON.parse(sessionStorage.getItem(STAFF_KEY)||"null");return s?.expires_at*1000>Date.now()?s:null;}catch{return null;}
  });
  const [loginMode,setLoginMode] = useState("admin");
  const [password,setPassword] = useState("");
  const [email,setEmail] = useState("");
  const [conversations,setConversations] = useState([]);
  const [selected,setSelected] = useState("");
  const [thread,setThread] = useState([]);
  const [detail,setDetail] = useState(null);
  const [history,setHistory] = useState([]);
  const [quotes,setQuotes] = useState([]);
  const [form,setForm] = useState(initialForm(null));
  const [search,setSearch] = useState("");
  const [filter,setFilter] = useState("all");
  const [ownerFilter,setOwnerFilter] = useState("all");
  const [dueOnly,setDueOnly] = useState(false);
  const [receivedFrom,setReceivedFrom] = useState("");
  const [receivedTo,setReceivedTo] = useState("");
  const [dateBasis,setDateBasis] = useState("created_at");
  const [draft,setDraft] = useState("");
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [teamOpen,setTeamOpen] = useState(false);
  const [team,setTeam] = useState([]);
  const [newStaff,setNewStaff] = useState({email:"",password:"",slot:"vendeuse_1",display_name:""});
  const [changePassword,setChangePassword] = useState("");
  const isLoggedIn = Boolean(adminToken || staffSession?.token);
  const isManager = Boolean(adminToken);
  const currentRole = adminToken ? "manager" : staffSession?.staff?.slot || "";
  const headers = useMemo(() => adminToken
    ? {"x-admin-token":adminToken}
    : staffSession?.token ? {Authorization:"Bearer "+staffSession.token} : {},[adminToken,staffSession]);

  const request = useCallback(async (query="",options={}) => {
    const response=await fetch("/api/admin-whatsapp"+query,{
      ...options,
      headers:{...headers,...(options.body?{"Content-Type":"application/json"}:{})}
    });
    let data;
    try{data=await response.json();}catch{throw new Error("Réponse serveur invalide");}
    if(response.status===401){
      localStorage.removeItem(ADMIN_KEY);
      sessionStorage.removeItem(STAFF_KEY);
      setAdminToken("");setStaffSession(null);setSelected("");
      throw new Error("Session expirée : reconnectez-vous avec vos identifiants.");
    }
    if(!response.ok || !data.success)throw new Error(data.message||"Erreur serveur");
    return data;
  },[headers]);

  const loadList = useCallback(async () => {
    if(!isLoggedIn)return;
    try{
      const data=await request();
      setConversations(data.conversations||[]);
      setError("");
    }catch(e){setError(e.message);}
  },[isLoggedIn,request]);

  const loadThread = useCallback(async (waId,refreshForm=false) => {
    if(!waId || !isLoggedIn)return;
    try{
      const data=await request("?wa_id="+encodeURIComponent(waId));
      setDetail(data.conversation);
      setThread(data.messages||[]);
      setHistory(data.history||[]);
      setQuotes(data.quotes||[]);
      if(refreshForm)setForm(initialForm(data.conversation));
    }catch(e){setError(e.message);}
  },[isLoggedIn,request]);

  useEffect(() => {
    if(!isLoggedIn)return;
    loadList();
    const timer=setInterval(loadList,12000);
    return()=>clearInterval(timer);
  },[isLoggedIn,loadList]);

  useEffect(()=>{
    if(!selected || !isLoggedIn)return;
    loadThread(selected,true);
    const timer=setInterval(()=>loadThread(selected,false),9000);
    return()=>clearInterval(timer);
  },[selected,isLoggedIn,loadThread]);

  const today=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
  const filtered=useMemo(()=>conversations.filter(c=>{
    const term=search.trim().toLowerCase();
    const matchesText=[c.wa_id,c.client_name,c.city].some(v=>String(v||"").toLowerCase().includes(term));
    const matchesStatus=filter==="all"||c.crm_status===filter;
    const matchesOwner=ownerFilter==="all"|| (ownerFilter==="none"?!c.assigned_to:c.assigned_to===ownerFilter);
    const matchesDue=!dueOnly||(c.crm_status==="reportee"&&c.follow_up_date&&c.follow_up_date<=today);
    const date=String(c[dateBasis]||"").slice(0,10);
    const matchesDates=(!receivedFrom||date>=receivedFrom)&&(!receivedTo||date<=receivedTo);
    return matchesText&&matchesStatus&&matchesOwner&&matchesDue&&matchesDates;
  }),[conversations,search,filter,ownerFilter,dueOnly,today,receivedFrom,receivedTo,dateBasis]);

  const count=(status)=>conversations.filter(c=>c.crm_status===status).length;
  async function login(e) {
    e.preventDefault();setError("");
    try{
      if(loginMode==="admin") {
        const response=await fetch("/api/admin-login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token:password})});
        const data=await response.json();
        if(!response.ok||!data.success)throw new Error(data.message||"Code incorrect");
        localStorage.setItem(ADMIN_KEY,password);setAdminToken(password);
      }else {
        const response=await fetch("/api/whatsapp-staff-auth",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"login",email,password})});
        const data=await response.json();
        if(!response.ok||!data.success)throw new Error(data.message||"Identifiants incorrects");
        const session={token:data.token,expires_at:data.expires_at,staff:data.staff};
        sessionStorage.setItem(STAFF_KEY,JSON.stringify(session));setStaffSession(session);
      }
      setPassword("");
    }catch(e){setError(e.message);}
  }
  function logout(){
    localStorage.removeItem(ADMIN_KEY);sessionStorage.removeItem(STAFF_KEY);
    setAdminToken("");setStaffSession(null);setSelected("");setConversations([]);
  }
  async function perform(action,message) {
    if(!selected||busy)return;
    setBusy(true);setError("");setNotice("");
    try{
      const data=await request("",{method:"POST",body:JSON.stringify({action,wa_id:selected,...(message?{message}:{})})});
      if(action==="send")setDraft("");
      setNotice(data.warning||(action==="send"?"Message envoyé sur WhatsApp.":action==="takeover"?"Mode manuel activé.":"Assistant IA réactivé."));
      await Promise.all([loadThread(selected),loadList()]);
    }catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  async function saveCrm(e){
    e.preventDefault();if(!selected||busy)return;
    if(form.status==="vendue" && (detail?.crm_status!=="vendue" || String(detail?.related_quote_id||"")!==String(form.related_quote_id))){
      const quote=quotes.find(q=>String(q.id)===String(form.related_quote_id));
      if(!window.confirm(`Confirmer la vente réelle pour la commande N°${quote?.id||"?"} — ${money(form.sale_amount)} ?\nCette action peut envoyer un événement Purchase à Meta si le consentement est valide.`))return;
    }
    setBusy(true);setError("");setNotice("");
    try{
      const data=await request("",{method:"POST",body:JSON.stringify({
        action:"update_crm",wa_id:selected,...form
      })});
      const metaMessages={
        envoye:"Conversion Purchase reçue par Meta.",
        deja_envoye:"Conversion déjà envoyée à Meta : aucun doublon.",
        sans_consentement:"Aucune conversion envoyée : consentement marketing absent.",
        deja_en_cours:"Conversion Meta déjà en cours de traitement.",
        erreur:"La vente est enregistrée, mais l'envoi à Meta doit être vérifié.",
        sans_devis:"Vente enregistrée dans le CRM uniquement : aucun devis vérifié lié, aucune conversion envoyée à Meta."
      };
      setNotice("Suivi enregistré. "+(metaMessages[data.meta]||"")+(data.metaWarning?" "+data.metaWarning:""));
      await Promise.all([loadThread(selected,true),loadList()]);
    }catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  async function staffRequest(action,payload={}){
    setBusy(true);setError("");setNotice("");
    try{
      const response=await fetch("/api/whatsapp-staff-auth",{method:"POST",headers:{"Content-Type":"application/json",...headers},body:JSON.stringify({action,...payload})});
      const data=await response.json();
      if(!response.ok||!data.success)throw new Error(data.message||"Erreur");
      setNotice(action==="create"?"Compte créé. Communiquez les identifiants en privé.":action==="change_password"?"Mot de passe modifié.":"Compte mis à jour.");
      if(action==="create")setNewStaff({email:"",password:"",slot:"vendeuse_1",display_name:""});
      if(action==="change_password")setChangePassword("");
      if(isManager)await loadTeam();
    }catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  async function loadTeam(){
    if(!isManager)return;
    try{
      const response=await fetch("/api/whatsapp-staff-auth",{headers});
      const data=await response.json();
      if(!response.ok||!data.success)throw new Error(data.message||"Erreur");
      setTeam(data.staff||[]);
    }catch(e){setError(e.message);}
  }
  useEffect(()=>{if(teamOpen&&isManager)loadTeam();},[teamOpen,isManager]); // Manager-only action

  if(!isLoggedIn)return(
    <main className="wa-admin wa-login">
      <form className="wa-login-card" onSubmit={login}>
        <h1>MARBRE DE CLASSE</h1>
        <p>Conversations WhatsApp — accès réservé à l'équipe autorisée.</p>
        <div className="wa-login-tabs">
          <button type="button" className={loginMode==="admin"?"active":""} onClick={()=>setLoginMode("admin")}>Directeur</button>
          <button type="button" className={loginMode==="staff"?"active":""} onClick={()=>setLoginMode("staff")}>Équipe commerciale</button>
        </div>
        {loginMode==="staff"&&<input type="email" placeholder="Email professionnel" value={email} onChange={e=>setEmail(e.target.value)} required />}
        <input type="password" placeholder={loginMode==="staff"?"Mot de passe personnel":"Code administrateur"} value={password} onChange={e=>setPassword(e.target.value)} required />
        <button type="submit">Connexion</button>
        {error&&<p className="wa-error">{error}</p>}
      </form>
    </main>
  );

  return (
    <main className="wa-admin">
      <header className="wa-header">
        <div><small>MARBRE DE CLASSE · CRM</small><h1>Conversations WhatsApp AI</h1><p>Qualification des prospects, ventes, rappels et prises en charge.</p></div>
        <div className="wa-header-actions">
          <span className="wa-current-user">{ownerLabel(currentRole)}</span>
          <Link to="/admin/sales">Commandes & CA</Link>
          {isManager&&<><Link to="/admin/quotes">Demandes de devis</Link><button type="button" onClick={()=>setTeamOpen(!teamOpen)}>Équipe</button></>}
          <button type="button" onClick={loadList}>Actualiser</button>
          <button type="button" onClick={logout}>Déconnexion</button>
        </div>
      </header>
      {error&&<p role="alert" className="wa-error">{error}</p>}
      {notice&&<p role="status" className="wa-notice">{notice}</p>}
      {teamOpen&&isManager&&<section className="wa-team-panel">
        <h2>Comptes des commerciales</h2>
        <p>Créez un accès distinct pour chaque vendeuse. Ne communiquez jamais le code administrateur.</p>
        <form className="wa-team-form" onSubmit={e=>{e.preventDefault();staffRequest("create",newStaff);}}>
          <select value={newStaff.slot} onChange={e=>setNewStaff(p=>({...p,slot:e.target.value}))}>
            {OWNERS.filter(([v])=>v.startsWith("vendeuse_")).map(([v,n])=><option key={v} value={v}>{n}</option>)}
          </select>
          <input required placeholder="Nom" value={newStaff.display_name} onChange={e=>setNewStaff(p=>({...p,display_name:e.target.value}))}/>
          <input required type="email" placeholder="Email professionnel" value={newStaff.email} onChange={e=>setNewStaff(p=>({...p,email:e.target.value}))}/>
          <input required minLength={12} type="password" autoComplete="new-password" placeholder="Mot de passe provisoire (12 caractères min.)" value={newStaff.password} onChange={e=>setNewStaff(p=>({...p,password:e.target.value}))}/>
          <button disabled={busy} type="submit">Créer le compte</button>
        </form>
        <div className="wa-team-list">{team.map(s=><div key={s.slot}><strong>{ownerLabel(s.slot)}</strong><span>{s.display_name} · {s.email}</span><button type="button" disabled={busy} onClick={()=>staffRequest(s.active?"disable":"enable",{slot:s.slot})}>{s.active?"Désactiver":"Réactiver"}</button></div>)}</div>
      </section>}
      {!isManager&&<section className="wa-staff-password">
        <details><summary>Changer mon mot de passe</summary>
          <form onSubmit={e=>{e.preventDefault();staffRequest("change_password",{password:changePassword});}}>
            <input type="password" minLength={12} required placeholder="Nouveau mot de passe (12 caractères minimum)" value={changePassword} onChange={e=>setChangePassword(e.target.value)}/>
            <button type="submit" disabled={busy}>Modifier</button>
          </form>
        </details>
      </section>}

      <SalesAlerts headers={headers} role={currentRole} />
      <div className="wa-kpis">
        <div><small>Conversations visibles</small><strong>{conversations.length}</strong></div>
        <div><small>Intéressés</small><strong>{count("interesse")}</strong></div>
        <div><small>Confirmées</small><strong>{count("confirmee")}</strong></div>
        <div><small>Vendues</small><strong>{count("vendue")}</strong></div>
        <div><small>Rappels à traiter</small><strong>{conversations.filter(c=>c.crm_status==="reportee"&&c.follow_up_date&&c.follow_up_date<=today).length}</strong></div>
      </div>

      <div className="wa-layout">
        <aside className="wa-sidebar">
          <div className="wa-sidebar-top">
            <h2>Clients <span>{filtered.length}</span></h2>
            <input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Nom, téléphone, ville..." aria-label="Rechercher une conversation"/>
            <div className="wa-filters">
              <select aria-label="Filtrer par statut" value={filter} onChange={e=>setFilter(e.target.value)}>
                <option value="all">Tous les statuts</option>{STATUS.map(([v,n])=><option key={v} value={v}>{n}</option>)}
              </select>
              {isManager&&<select aria-label="Filtrer par responsable" value={ownerFilter} onChange={e=>setOwnerFilter(e.target.value)}>
                <option value="all">Toute l'équipe</option><option value="none">Non attribué</option>
                {OWNERS.filter(([v])=>v).map(([v,n])=><option key={v} value={v}>{n}</option>)}
              </select>}
            </div>
            <div className="wa-filters wa-filter-dates">
              <select aria-label="Type de date" value={dateBasis} onChange={e=>setDateBasis(e.target.value)}><option value="created_at">Date de réception</option><option value="crm_assigned_at">Date d’attribution</option></select>
              <input aria-label="Date du" type="date" value={receivedFrom} onChange={e=>setReceivedFrom(e.target.value)}/>
              <input aria-label="Date au" type="date" min={receivedFrom||undefined} value={receivedTo} onChange={e=>setReceivedTo(e.target.value)}/>
            </div>
            <label className="wa-due-filter"><input type="checkbox" checked={dueOnly} onChange={e=>setDueOnly(e.target.checked)}/> Rappels en retard / aujourd'hui</label>
          </div>
          <div className="wa-clients">
            {filtered.map(c=><button type="button" key={c.wa_id} onClick={()=>{setSelected(c.wa_id);setError("");setNotice("");}} className={"wa-client "+(selected===c.wa_id?"active":"")}>
              <span className="wa-avatar">{(c.client_name||"C")[0].toUpperCase()}</span>
              <span className="wa-client-info">
                <strong>{c.client_name||c.wa_id}</strong>
                <small>{c.wa_id} · {c.city||"Ville inconnue"}</small>
                <small>{ownerLabel(c.assigned_to)} · {dateTime(c.updated_at)}</small>
                {c.crm_status==="reportee"&&c.follow_up_date&&<small>📅 {c.follow_up_date}</small>}
              </span>
              <span className="wa-client-badges"><span className="wa-crm-pill">{statusLabel(c.crm_status)}</span><span className={"wa-status "+(c.handling_mode==="human"?"human":"")}>{c.handling_mode==="human"?"Humain":"IA"}</span></span>
            </button>)}
            {!filtered.length&&<p className="wa-muted">Aucune conversation.</p>}
          </div>
        </aside>
        <section className="wa-thread">
          {!selected?<div className="wa-placeholder">Sélectionnez un client pour lire sa conversation et gérer son suivi.</div>:<>
            <div className="wa-thread-head">
              <div><strong>{detail?.client_name||selected}</strong><small>{selected} · {detail?.preferred_language==="ar"?"العربية":"Français"}</small></div>
              <div className="wa-mode-actions">
                <span className={"wa-status "+(detail?.handling_mode==="human"?"human":"")}>{detail?.handling_mode==="human"?"Réponse humaine":"Assistant IA actif"}</span>
                {detail?.handling_mode==="human"
                ?<button type="button" disabled={busy} onClick={()=>perform("resume")}>Rendre à l'IA</button>
                :<button type="button" disabled={busy||!detail} onClick={()=>perform("takeover")}>Prendre la main</button>}
              </div>
            </div>

            <form className="wa-crm-panel" onSubmit={saveCrm}>
              <div className="wa-crm-title"><h2>Suivi commercial</h2><span>Statut : {statusLabel(detail?.crm_status)}</span></div>
              <div className="wa-crm-fields">
                <label>Statut
                  <select value={form.status} onChange={e=>setForm(p=>({...p,status:e.target.value,follow_up_date:e.target.value==="reportee"?p.follow_up_date:""}))}>
                    {STATUS.map(([v,n])=><option key={v} value={v}>{n}</option>)}
                  </select>
                </label>
                <label>Responsable
                  <select value={isManager?form.assigned_to:(form.assigned_to||currentRole)} disabled={!isManager && !!detail?.assigned_to} onChange={e=>setForm(p=>({...p,assigned_to:e.target.value}))}>
                    {OWNERS.filter(([v])=>isManager||v===currentRole).map(([v,n])=><option key={v} value={v}>{n}</option>)}
                  </select>
                </label>
                {form.status==="reportee"&&<label>Date du rappel — jour, mois, année
                  <input type="date" min={today} required value={form.follow_up_date} onChange={e=>setForm(p=>({...p,follow_up_date:e.target.value}))}/>
                </label>}
                {["pas_interesse","annulee","commande_faute"].includes(form.status)&&<>
                  <label>Motif de refus
                    <select required value={form.rejection_reason} onChange={e=>setForm(p=>({...p,rejection_reason:e.target.value}))}>
                      <option value="">Choisir un motif</option>
                      <option value="prix">Prix</option>
                      <option value="livraison">Délai de livraison</option>
                      <option value="couleur">Couleur indisponible</option>
                      <option value="personnalisation">Personnalisation</option>
                      <option value="autre">Autre</option>
                    </select>
                  </label>
                  {form.rejection_reason==="autre"&&<label>Précisez la raison<input required value={form.rejection_other} onChange={e=>setForm(p=>({...p,rejection_other:e.target.value}))}/></label>}
                </>}
                {form.status==="vendue"&&<>
                  <label>Commande du site (facultative, nécessaire pour Meta)
                    <select value={form.related_quote_id} onChange={e=>{
                      const q=quotes.find(q=>String(q.id)===e.target.value);
                      setForm(p=>({...p,related_quote_id:e.target.value,sale_amount:q?.total_price!=null?String(q.total_price):p.sale_amount}));
                    }}>
                      <option value="">Vente WhatsApp sans commande du site</option>
                      {quotes.map(q=><option value={q.id} key={q.id}>N°{q.id} · {q.product_name||"Produit"} · {money(q.total_price)}</option>)}
                    </select>
                  </label>
                  <label>Montant réel de la vente (DH)
                    <input type="number" step="0.01" min="0.01" required value={form.sale_amount} onChange={e=>setForm(p=>({...p,sale_amount:e.target.value}))}/>
                  </label>
                </>}
              </div>
              {form.status==="vendue"&&<p className="wa-meta-hint">Meta : une vente ne déclenche Purchase que si elle est associée à une commande du site vérifiée et avec consentement marketing. Sans commande liée, Vendue reste une qualification interne sans envoi à Meta.</p>}
              <label className="wa-note">Notes internes
                <textarea rows={2} placeholder="Détails du client, prochaine action..." value={form.crm_note} onChange={e=>setForm(p=>({...p,crm_note:e.target.value}))}/>
              </label>
              <div className="wa-crm-footer">
                <button type="submit" disabled={busy||!detail}>{busy?"Enregistrement...":"Enregistrer le suivi"}</button>
                {detail?.crm_status_updated_at&&<small>Dernière modification : {dateTime(detail.crm_status_updated_at)}</small>}
              </div>
            </form>

            <div className="wa-messages" aria-live="polite">
              {thread.map(m=><div key={m.id} className={"wa-message "+(m.role==="user"?"incoming":"outgoing")}>
                <span className="wa-sender">{m.role==="user"?"Client":m.role==="human"?"Équipe · Manuel":"Assistant IA"}</span>
                <div dir="auto">{m.message}</div><time>{dateTime(m.created_at)}</time>
              </div>)}
              {!thread.length&&<p className="wa-muted">Pas encore de messages enregistrés.</p>}
            </div>
            <form className="wa-composer" onSubmit={e=>{e.preventDefault();if(draft.trim()&&detail?.handling_mode==="human")perform("send",draft.trim());}}>
              {detail?.handling_mode==="human"?<>
                <textarea value={draft} onChange={e=>setDraft(e.target.value)} placeholder="Votre réponse au client..." maxLength={3000} rows={3} aria-label="Réponse WhatsApp"/>
                <button type="submit" disabled={busy||!draft.trim()}>{busy?"Envoi...":"Envoyer sur WhatsApp"}</button>
              </>:<p>Pour répondre vous-même, cliquez sur « Prendre la main ». L'IA sera mise en pause pour ce client.</p>}
            </form>
            <p className="wa-hint">Les messages libres sont autorisés pendant les 24 heures suivant le dernier message du client. Au-delà, WhatsApp exige un modèle approuvé.</p>
            <details className="wa-history"><summary>Historique des modifications ({history.length})</summary>
              {history.length===0?<p>Aucun changement enregistré.</p>:history.map(h=><div key={h.id}>
                <strong>{statusLabel(h.old_status)} → {statusLabel(h.new_status)}</strong>
                <span>{ownerLabel(h.new_assigned_to)} · {h.changed_by} · {dateTime(h.created_at)}</span>
                {h.follow_up_date&&<small>Rappel : {h.follow_up_date}</small>}{h.note&&<p>{h.note}</p>}
              </div>)}
            </details>
          </>}
        </section>
      </div>
    </main>
  );
}
