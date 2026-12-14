import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import "./AdminWhatsAppPage.css";

const KEY = "marbre_admin_token";
const time = (value) => value ? new Date(value).toLocaleString("fr-FR") : "—";

export default function AdminWhatsAppPage() {
  const [token, setToken] = useState(() => localStorage.getItem(KEY) || "");
  const [password, setPassword] = useState("");
  const [conversations, setConversations] = useState([]);
  const [selected, setSelected] = useState("");
  const [thread, setThread] = useState([]);
  const [detail, setDetail] = useState(null);
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const request = useCallback(async (query = "", options = {}, credential = token) => {
    const response = await fetch("/api/admin-whatsapp" + query, {
      ...options,
      headers: { "x-admin-token": credential, ...(options.body ? { "Content-Type": "application/json" } : {}) }
    });
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.message || "Erreur de connexion");
    return data;
  }, [token]);

  const loadList = useCallback(async () => {
    if (!token) return;
    try {
      const data = await request();
      setConversations(data.conversations);
      setError("");
    } catch (e) { setError(e.message); }
  }, [request, token]);

  const loadThread = useCallback(async (waId) => {
    if (!token || !waId) return;
    try {
      const data = await request("?wa_id=" + encodeURIComponent(waId));
      setDetail(data.conversation);
      setThread(data.messages);
    } catch (e) { setError(e.message); }
  }, [request, token]);

  useEffect(() => {
    if (!token) return;
    loadList();
    const timer = setInterval(loadList, 12000);
    return () => clearInterval(timer);
  }, [token, loadList]);

  useEffect(() => {
    if (!selected || !token) return;
    loadThread(selected);
    const timer = setInterval(() => loadThread(selected), 8000);
    return () => clearInterval(timer);
  }, [selected, token, loadThread]);

  const filtered = useMemo(() => conversations.filter((c) =>
    [c.wa_id, c.client_name, c.city].some((value) => String(value || "").toLowerCase().includes(search.toLowerCase()))
  ), [conversations, search]);

  async function login(e) {
    e.preventDefault();
    setError("");
    try {
      const response = await fetch("/api/admin-login", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: password })
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Accès refusé");
      localStorage.setItem(KEY, password);
      setToken(password);
      setPassword("");
    } catch (e) { setError(e.message); }
  }
  async function perform(action, message) {
    if (!selected || busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const data = await request("", {
        method: "POST", body: JSON.stringify({ action, wa_id: selected, ...(message ? { message } : {}) })
      });
      if (action === "send") setDraft("");
      setNotice(data.warning || (action === "send" ? "Message envoyé via WhatsApp." : action === "takeover" ? "Contrôle manuel activé. L'IA est en pause." : "Assistant IA réactivé."));
      await Promise.all([loadThread(selected), loadList()]);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  if (!token) return (
    <main className="wa-admin wa-login">
      <form className="wa-login-card" onSubmit={login}>
        <h1>MARBRE DE CLASSE</h1>
        <p>Conversations WhatsApp — accès réservé à l'administration.</p>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Code administrateur" required />
        <button type="submit">Connexion</button>
        {error && <p className="wa-error">{error}</p>}
      </form>
    </main>
  );

  return (
    <main className="wa-admin">
      <header className="wa-header">
        <div><small>MARBRE DE CLASSE · CRM</small><h1>Conversations WhatsApp AI</h1><p>Suivi des clients et intervention en direct depuis le numéro professionnel.</p></div>
        <div className="wa-header-actions">
          <Link to="/admin/quotes">Demandes de devis</Link>
          <button type="button" onClick={loadList}>Actualiser</button>
          <button type="button" onClick={() => { localStorage.removeItem(KEY); setToken(""); setSelected(""); }}>Déconnexion</button>
        </div>
      </header>
      {error && <p role="alert" className="wa-error">{error}</p>}
      {notice && <p role="status" className="wa-notice">{notice}</p>}
      <div className="wa-layout">
        <aside className="wa-sidebar">
          <div className="wa-sidebar-top"><h2>Clients <span>{conversations.length}</span></h2>
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nom, téléphone, ville..." aria-label="Rechercher une conversation" />
          </div>
          <div className="wa-clients">
            {filtered.map((c) => <button type="button" key={c.wa_id} onClick={() => {setSelected(c.wa_id);setNotice("");setError("");}} className={"wa-client " + (selected === c.wa_id ? "active" : "")}>
              <span className="wa-avatar">{(c.client_name || "C")[0].toUpperCase()}</span>
              <span className="wa-client-info"><strong>{c.client_name || c.wa_id}</strong><small>{c.wa_id} · {c.city || "Ville inconnue"}</small><small>{time(c.updated_at)}</small></span>
              <span className={"wa-status " + (c.handling_mode === "human" ? "human" : "")}>{c.handling_mode === "human" ? "Humain" : "IA"}</span>
            </button>)}
            {!filtered.length && <p className="wa-muted">Aucune conversation trouvée.</p>}
          </div>
        </aside>
        <section className="wa-thread">
          {!selected ? <div className="wa-placeholder">Sélectionnez un client pour lire sa conversation.</div> : <>
            <div className="wa-thread-head">
              <div><strong>{detail?.client_name || selected}</strong><small>{selected} · {detail?.preferred_language === "ar" ? "العربية" : "Français"}</small></div>
              <div className="wa-mode-actions">
                <span className={"wa-status " + (detail?.handling_mode === "human" ? "human" : "")}>{detail?.handling_mode === "human" ? "Réponse humaine" : "Assistant IA actif"}</span>
                {detail?.handling_mode === "human"
                  ? <button type="button" disabled={busy} onClick={() => perform("resume")}>Rendre à l'IA</button>
                  : <button type="button" disabled={busy || !detail} onClick={() => perform("takeover")}>Prendre la main</button>}
              </div>
            </div>
            <div className="wa-messages" aria-live="polite">
              {thread.map((m) => <div key={m.id} className={"wa-message " + (m.role === "user" ? "incoming" : "outgoing")}>
                <span className="wa-sender">{m.role === "user" ? "Client" : m.role === "human" ? "Vous · Manuel" : "Assistant IA"}</span>
                <div dir="auto">{m.message}</div><time>{time(m.created_at)}</time>
              </div>)}
              {!thread.length && <p className="wa-muted">Pas encore de messages enregistrés.</p>}
            </div>
            <form className="wa-composer" onSubmit={(e) => {e.preventDefault(); if(draft.trim() && detail?.handling_mode === "human") perform("send", draft.trim());}}>
              {detail?.handling_mode === "human" ? <>
                <textarea value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Votre réponse au client..." maxLength={3000} rows={3} aria-label="Réponse WhatsApp" />
                <button type="submit" disabled={busy || !draft.trim()}>{busy ? "Envoi..." : "Envoyer sur WhatsApp"}</button>
              </> : <p>Pour répondre vous-même, cliquez sur « Prendre la main ». L'IA sera mise en pause pour ce client.</p>}
            </form>
            <p className="wa-hint">Les messages libres sont autorisés pendant les 24 heures suivant le dernier message du client. Au-delà, WhatsApp exige un modèle approuvé.</p>
          </>}
        </section>
      </div>
    </main>
  );
}
