import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  hasMarketingConsent, setMarketingTrackingConsent, trackAddToCart,
  trackInitiateCheckout, trackLead, trackWhatsAppClick,
} from "../../utils/analytics";
import { createEventId, getTracking } from "../../utils/quoteTracking";
import buildWhatsAppMessage from "../../utils/buildWhatsAppMessage";

const emptyClient = { fullName: "", phone: "", city: "", address: "", note: "" };
const WA_NUMBER = "212715703927";

export default function SurMesureOrderForm({ getOrder }) {
  const [client, setClient] = useState(emptyClient);
  const [contactConsent, setContactConsent] = useState(false);
  const [marketingConsent, setMarketingConsent] = useState(() => hasMarketingConsent());
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const submitting = useRef(false);
  const formRef = useRef(null);
  const update = (key, value) => {
    setClient(prev => ({ ...prev, [key]: value }));
    setErrors(prev => ({ ...prev, [key]: "" }));
  };

  async function submit(event) {
    event.preventDefault();
    if (submitting.current || receipt) return;
    const order = getOrder();
    const normalized = Object.fromEntries(Object.entries(client).map(([key, value]) => [key, value.trim()]));
    const issues = {};
    if (!order) issues.order = "Vérifiez les dimensions, quantités et options de chaque pièce.";
    if (normalized.fullName.length < 2 || normalized.fullName.length > 80) issues.fullName = "Saisissez votre nom (2 à 80 caractères).";
    const digits = normalized.phone.replace(/[\s().-]/g, "");
    if (!/^(?:0[567]\d{8}|(?:\+?212)[567]\d{8})$/.test(digits)) issues.phone = "Saisissez un numéro marocain valide, par exemple 0612345678.";
    if (!normalized.city) issues.city = "Indiquez votre ville de livraison.";
    if (!contactConsent) issues.contact = "Votre accord pour être contacté est requis.";
    setErrors(issues);
    if (Object.keys(issues).length) {
      const first = Object.keys(issues).find(key => key !== "order");
      if (first) formRef.current?.elements.namedItem(first)?.focus();
      return;
    }
    submitting.current = true;
    setSending(true);
    try {
      let advertisingAllowed = false;
      try { advertisingAllowed = setMarketingTrackingConsent(marketingConsent); }
      catch (error) { console.error("SUR MESURE CONSENT:", error); }
      const eventId = advertisingAllowed ? createEventId() : "";
      const total = order.total;
      try {
        if (advertisingAllowed) {
          trackAddToCart({ value:total, productName:order.productName, productId:order.productId, quantity:order.totalQuantity, category:"sur_mesure" });
          trackInitiateCheckout({ value:total, itemsCount:order.totalQuantity, source:"sur_mesure" });
        }
      } catch (error) { console.error("SUR MESURE CHECKOUT TRACKING:", error); }
      let tracking = {};
      try { tracking = getTracking(advertisingAllowed); } catch { /* Attribution cannot block a quote. */ }
      const response = await fetch("/api/save-quote", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body:JSON.stringify({
          client_name:normalized.fullName, phone:normalized.phone, city:normalized.city,
          address:normalized.address, note:normalized.note,
          product_id:order.productId, product_name:order.productName, product_category:order.category,
          order_data:order, total_price:total,
          ...tracking,
          meta_lead_event_id:eventId,
          contact_consent:contactConsent, marketing_consent:advertisingAllowed,
        }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success || !result.quote?.id) {
        throw new Error(result.error || "Impossible d’enregistrer votre demande. Veuillez réessayer.");
      }
      const quoteId = result.quote.id;
      // The server has accepted the quote. A tracking or storage error must not prompt another order.
      const saved = { quoteId, order, client:normalized, totalPrice:total, savedAt:new Date().toISOString() };
      setReceipt(saved);
      try {
        localStorage.setItem("marbre_last_quote_request", JSON.stringify(saved));
        localStorage.removeItem("marbre_devis_order");
        localStorage.removeItem("vasqueOrder");
      } catch { /* The CRM is already saved. */ }
      try {
        if (advertisingAllowed) trackLead({ source:"sur_mesure", value:total, city:normalized.city, productName:order.productName, fullName:normalized.fullName, phone:normalized.phone, eventId });
      } catch (error) { console.error("SUR MESURE TRACKING:", error); }
    } catch (error) {
      setErrors({ submit:error.message || "Impossible d’enregistrer votre demande. Veuillez réessayer." });
    } finally {
      submitting.current = false;
      setSending(false);
    }
  }

  if (receipt) {
    const whatsappLink = `https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(buildWhatsAppMessage(receipt))}`;
    return <section className="sm-order-form sm-order-success" role="status">
      <h2>Votre demande a bien été enregistrée.</h2>
      <p>Référence : <strong>{receipt.quoteId}</strong>. Notre équipe vous contactera pour confirmer votre devis.</p>
      <a className="sm-contact-wa" href={whatsappLink} target="_blank" rel="noopener noreferrer" onClick={() => trackWhatsAppClick({ source:"sur_mesure", value:receipt.totalPrice, productName:receipt.order.productName, city:receipt.client.city })}>Nous contacter sur WhatsApp</a>
      <button type="button" className="sm-add" onClick={() => {setReceipt(null);setContactConsent(false);setErrors({});}}>Préparer un nouveau devis</button>
    </section>;
  }
  const field = (name, label, placeholder, extra = {}) => <label className="sm-order-field">
    {label}
    <input name={name} value={client[name]} onChange={e => update(name,e.target.value)} placeholder={placeholder} aria-invalid={Boolean(errors[name])} aria-describedby={errors[name] ? "sm-error-"+name : undefined} {...extra}/>
    {errors[name] && <span className="sm-error" id={"sm-error-"+name}>{errors[name]}</span>}
  </label>;

  return <form className="sm-order-form" ref={formRef} onSubmit={submit} noValidate>
    <h2>Ajouter vos informations</h2>
    {field("fullName","Nom complet","Votre nom et prénom",{autoComplete:"name",maxLength:80,required:true})}
    {field("phone","Téléphone","Votre numéro de téléphone",{type:"tel",autoComplete:"tel",maxLength:24,required:true})}
    {field("city","Ville de livraison","Rabat, Casablanca…",{autoComplete:"address-level2",maxLength:160,required:true})}
    <details className="sm-order-optional"><summary>Adresse et remarques (facultatif)</summary>
      {field("address","Adresse","Adresse de livraison",{autoComplete:"street-address",maxLength:500})}
      <label className="sm-order-field">Remarques<textarea name="note" rows={3} maxLength={2000} value={client.note} onChange={e=>update("note",e.target.value)} placeholder="Une précision sur votre projet…"/></label>
    </details>
    <label className="sm-order-consent">
      <input type="checkbox" name="contact" required checked={contactConsent} aria-invalid={Boolean(errors.contact)} onChange={e=>{setContactConsent(e.target.checked);setErrors(prev=>({...prev,contact:""}));}}/>
      <span>J’accepte que mes données soient utilisées pour vous contacter.</span>
    </label>
    {errors.contact && <p className="sm-error" role="alert">{errors.contact}</p>}
    <label className="sm-order-consent">
      <input type="checkbox" checked={marketingConsent} onChange={e=>{setMarketingConsent(e.target.checked);if(!e.target.checked)setMarketingTrackingConsent(false);}}/>
      <span>J’autorise la mesure publicitaire de ma demande via Meta et Google (facultatif). <Link to="/politique-confidentialite" target="_blank" rel="noopener noreferrer">Confidentialité</Link>.</span>
    </label>
    {(errors.order || errors.submit) && <p className="sm-error" role="alert">{errors.order || errors.submit}</p>}
    <button type="submit" className="sm-confirm sm-order-submit" disabled={sending}><span>{sending ? "Enregistrement en cours…" : "Confirmer le devis"}</span><span aria-hidden="true">→</span></button>
  </form>;
}
