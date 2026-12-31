import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { hasMarketingConsent } from "../utils/analytics";
import { MeasurementStatus } from "../components/MeasurementPreferences";
import { createEventId, getTracking } from "../utils/quoteTracking";
import { readQuoteOrder } from "../utils/normalizeQuoteOrder";
import TurnstileWidget from "../components/TurnstileWidget";
import "./QuoteRequestPage.css";

const KEY = "marbre_last_quote_request";
const DEVICE_KEY = "mdc_quote_device_id";
const TURNSTILE_SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY || "";

function getDeviceId() {
  try {
    let value = localStorage.getItem(DEVICE_KEY);
    if (!value) {
      value = crypto.randomUUID();
      localStorage.setItem(DEVICE_KEY, value);
    }
    return value;
  } catch {
    return crypto.randomUUID();
  }
}

export default function QuoteRequestPage() {
  const navigate = useNavigate();
  const [client, setClient] = useState({
    fullName: "", phone: "", city: "", address: "", note: "",
  });
  const [order, setOrder] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [contactConsent, setContactConsent] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [formStartedAt] = useState(() => Date.now());
  const [submissionDeviceId] = useState(() => getDeviceId());

  useEffect(() => {
    const saved = readQuoteOrder();
    if (saved?.orderType === "sur_mesure" && saved.pricingVersion !== 3 && !(saved.pricingVersion === 2 && !saved.cutoutCount)) {
      setFormError("Le tarif sur mesure a changé. Veuillez recommencer votre configuration.");
      setOrder(null);
    } else setOrder(saved);
  }, []);

  const updateClient = (field, value) =>
    setClient((prev) => ({ ...prev, [field]: value }));

  const handleTurnstileToken = useCallback((token) => {
    setTurnstileToken(token || "");
  }, []);

  const handleSubmitQuote = async () => {
    if (isSubmitting) return;

    if (!order) {
      setFormError("Aucune configuration trouvée.");
      return;
    }

    const fullName = client.fullName.trim();
    const phone = client.phone.trim();
    const city = client.city.trim();
    if (!fullName || !city || !/^\\+?[0-9\\s().-]{9,20}$/.test(phone)) {
      setFormError("Veuillez indiquer votre nom, un numéro WhatsApp marocain valide et votre ville.");
      return;
    }

    if (!contactConsent) {
      setFormError("Veuillez accepter de recevoir le message de confirmation sur WhatsApp.");
      return;
    }

    if (TURNSTILE_SITE_KEY && !turnstileToken) {
      setFormError("Veuillez terminer la vérification de sécurité avant d'envoyer votre demande.");
      return;
    }

    const total = Number(order.total);
    if (!Number.isFinite(total) || total < 0 || !order.productName) {
      setFormError("Le devis contient des informations invalides. Veuillez recommencer.");
      return;
    }

    setFormError("");
    setIsSubmitting(true);

    const advertisingAllowed = hasMarketingConsent();
    const tracking = getTracking(advertisingAllowed);
    const eventId = advertisingAllowed ? createEventId() : "";
    const submissionRequestId = crypto.randomUUID();

    try {
      const response = await fetch("/api/save-quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_name: fullName,
          phone,
          city,
          address: client.address.trim(),
          note: client.note.trim(),
          product_id: order.productId,
          product_name: order.productName,
          product_category: order.category,
          order_data: order,
          total_price: total,
          ...tracking,
          meta_lead_event_id: eventId,
          contact_consent: true,
          marketing_consent: advertisingAllowed,
          submission_request_id: submissionRequestId,
          submission_device_id: submissionDeviceId,
          form_started_at: formStartedAt,
          turnstile_token: turnstileToken,
          website: honeypot,
        }),
      });

      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success || !result.quote?.id) {
        throw new Error(result.error || "La demande n'a pas pu être enregistrée.");
      }

      localStorage.setItem(KEY, JSON.stringify({
        quoteId: result.quote.id,
        client: { ...client, fullName, phone, city },
        order,
        totalPrice: total,
        whatsappSent: result.whatsapp_sent === true,
        savedAt: new Date().toISOString(),
      }));
      localStorage.removeItem("vasqueOrder");
      navigate("/devis-success");
    } catch (error) {
      setFormError(error.message || "Impossible d'enregistrer votre demande pour le moment.");
      console.error("QUOTE SUBMIT ERROR:", error);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="quote-request-page">
      <section className="quote-request-card">
        <div className="quote-request-header">
          <span>DEMANDE DE DEVIS</span>
          <h1>Finaliser votre demande</h1>
          <p>Vérifiez vos informations. Nous vous enverrons un récapitulatif sur WhatsApp pour confirmer que cette demande vient bien de vous.</p>
        </div>

        {!order ? (
          <div className="quote-empty">
            <h3>Aucune configuration trouvée</h3>
            <p>Retournez vers un produit pour préparer une demande de devis.</p>
            <Link to="/products">Voir les produits</Link> · <Link to="/sur-mesure">Configurer une pièce sur mesure</Link>
            {formError && <p className="quote-form-error" role="alert">{formError}</p>}
          </div>
        ) : (
          <>
            {order.orderType !== "sur_mesure" && <section className="quote-order-summary" aria-label="Résumé du devis">
              <span>VOTRE CONFIGURATION</span>
              <h3>{order.productName}</h3>
              <div className="quote-summary-grid">
                <div><small>Catégorie</small><strong>{order.category || "-"}</strong></div>
                <div><small>Type</small><strong>{order.mode || order.orderType}</strong></div>
                <div className="quote-summary-total"><small>Prix estimatif</small><strong>{Math.round(Number(order.total || 0)).toLocaleString("fr-FR")} DH</strong></div>
              </div>
            </section>}
            {order.orderType === "sur_mesure" && order.cutoutCount > 0 && <p>Les découpes techniques sont incluses dans le prix estimatif.</p>}

            <div className="quote-form-grid">
              <label>Nom complet
                <input type="text" value={client.fullName} onChange={(e) => updateClient("fullName", e.target.value)} placeholder="Nom et prénom" autoComplete="name" required />
              </label>
              <label>Téléphone WhatsApp
                <input type="tel" value={client.phone} onChange={(e) => updateClient("phone", e.target.value)} placeholder="06 00 00 00 00" autoComplete="tel" required />
              </label>
              <label>Ville
                <input type="text" value={client.city} onChange={(e) => updateClient("city", e.target.value)} placeholder="Rabat, Casablanca..." autoComplete="address-level2" required />
              </label>
              <label>Adresse
                <input type="text" value={client.address} onChange={(e) => updateClient("address", e.target.value)} placeholder="Adresse de livraison" />
              </label>
              <label className="quote-note">Note
                <textarea value={client.note} onChange={(e) => updateClient("note", e.target.value)} placeholder="Ajoutez une remarque sur votre projet..." />
              </label>
            </div>

            <div aria-hidden="true" style={{ position: "absolute", left: "-10000px", top: "auto", width: 1, height: 1, overflow: "hidden" }}>
              <label>Ne pas remplir ce champ
                <input type="text" name="website" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} tabIndex={-1} autoComplete="off" />
              </label>
            </div>

            {TURNSTILE_SITE_KEY && (
              <div className="quote-turnstile">
                <TurnstileWidget siteKey={TURNSTILE_SITE_KEY} onToken={handleTurnstileToken} />
              </div>
            )}

            <label style={{ display: "flex", gap: 10, alignItems: "flex-start", marginTop: 20 }}>
              <input
                type="checkbox"
                checked={contactConsent}
                onChange={(e) => setContactConsent(e.target.checked)}
                required
                style={{ marginTop: 5 }}
              />
              <span>J’accepte de recevoir sur WhatsApp un message récapitulatif et d’être contacté par MARBRE DE CLASSE au sujet de cette demande. Cette autorisation ne vaut pas inscription aux messages publicitaires.</span>
            </label>
            <MeasurementStatus />

            {formError && <p className="quote-form-error" role="alert">{formError}</p>}

            <button type="button" className="quote-whatsapp-btn" onClick={handleSubmitQuote} disabled={isSubmitting || !contactConsent}>
              {isSubmitting ? "Enregistrement en cours..." : "Envoyer ma demande et la confirmer sur WhatsApp"}
            </button>
          </>
        )}
      </section>
    </main>
  );
}
