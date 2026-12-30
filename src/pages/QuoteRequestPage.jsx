import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { hasMarketingConsent, setMarketingTrackingConsent, trackLead, trackWhatsAppClick } from "../utils/analytics";
import { readQuoteOrder } from "../utils/normalizeQuoteOrder";
import buildWhatsAppMessage from "../utils/buildWhatsAppMessage";
import "./QuoteRequestPage.css";

const WA_NUMBER = "212715703927";
const KEY = "marbre_last_quote_request";

const createEventId = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `lead-${Date.now()}-${Math.random().toString(36).slice(2)}`;

const getTracking = (allowed) => {
  if (!allowed) return { landing_page: window.location.origin + window.location.pathname };
  const params = new URLSearchParams(window.location.search);
  const read = (key) => params.get(key) || localStorage.getItem(key) || "";
  const cookie = (key) =>
    document.cookie.split("; ").find((s) => s.startsWith(key + "="))?.slice(key.length + 1) || "";

  return {
    gclid: read("gclid"),
    gbraid: read("gbraid"),
    wbraid: read("wbraid"),
    fbclid: read("fbclid"),
    fbp: cookie("_fbp"),
    fbc: cookie("_fbc"),
    utm_source: read("utm_source"),
    utm_medium: read("utm_medium"),
    utm_campaign: read("utm_campaign"),
    utm_term: read("utm_term"),
    utm_content: read("utm_content"),
    landing_page: localStorage.getItem("landing_page") || window.location.href,
    referrer: localStorage.getItem("referrer") || document.referrer || "",
    device_type: window.innerWidth < 768 ? "mobile" : window.innerWidth < 1024 ? "tablet" : "desktop",
    browser: navigator.userAgent,
  };
};

export default function QuoteRequestPage() {
  const navigate = useNavigate();
  const [client, setClient] = useState({
    fullName: "", phone: "", city: "", address: "", note: "",
  });
  const [order, setOrder] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [waFallback, setWaFallback] = useState("");
  const [contactConsent, setContactConsent] = useState(false);
  const [marketingConsent, setMarketingConsent] = useState(() => hasMarketingConsent());

  useEffect(() => {
    const saved = readQuoteOrder();
    if (saved?.orderType === "sur_mesure" && saved.pricingVersion !== 3 && !(saved.pricingVersion === 2 && !saved.cutoutCount)) {
      setFormError("Le tarif sur mesure a changé. Veuillez recommencer votre configuration.");
      setOrder(null);
    } else setOrder(saved);
  }, []);

  const updateClient = (field, value) =>
    setClient((prev) => ({ ...prev, [field]: value }));

  const handleWhatsAppQuoteClick = async () => {
    if (isSubmitting) return;

    if (!order) {
      setFormError("Aucune configuration trouvée.");
      return;
    }

    const fullName = client.fullName.trim();
    const phone = client.phone.trim();
    const city = client.city.trim();
    if (!fullName || !city || !/^\+?[0-9\s().-]{9,20}$/.test(phone)) {
      setFormError("Veuillez indiquer votre nom, un numéro de téléphone valide et votre ville.");
      return;
    }

    if (!contactConsent) {
      setFormError("Veuillez accepter que nous vous contactions au sujet de votre demande.");
      return;
    }

    const total = Number(order.total);
    if (!Number.isFinite(total) || total < 0 || !order.productName) {
      setFormError("Le devis contient des informations invalides. Veuillez recommencer.");
      return;
    }

    setFormError("");
    setWaFallback("");
    setIsSubmitting(true);

    const normalizedClient = { ...client, fullName, phone, city };
    const advertisingAllowed = setMarketingTrackingConsent(marketingConsent);
    const tracking = getTracking(advertisingAllowed);
    const eventId = advertisingAllowed ? createEventId() : "";

    // Open a blank tab during the user gesture, before awaiting the API.
    // This avoids mobile popup blockers when the save operation is slow.
    const whatsappWindow = window.open("", "_blank");
    if (whatsappWindow) {
      whatsappWindow.opener = null;
      whatsappWindow.document.title = "MARBRE DE CLASSE - WhatsApp";
      whatsappWindow.document.body.textContent = "Préparation de votre demande WhatsApp...";
    }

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
          contact_consent: contactConsent,
          marketing_consent: advertisingAllowed,
        }),
      });

      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success || !result.quote?.id) {
        throw new Error(result.error || "La demande n'a pas pu être enregistrée.");
      }

      const quoteId = result.quote.id;
      const message = buildWhatsAppMessage({
        order,
        client: normalizedClient,
        quoteId,
      });
      const whatsappLink = `https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(message)}`;

      localStorage.setItem(KEY, JSON.stringify({
        quoteId,
        client: normalizedClient,
        order,
        totalPrice: total,
        whatsappLink,
        savedAt: new Date().toISOString(),
      }));
      localStorage.removeItem("vasqueOrder");

      if (advertisingAllowed) {
        trackLead({
          source: order.orderType || "devis",
          value: total,
          city,
          productName: order.productName,
          fullName,
          phone,
          eventId,
        });
      }

      if (advertisingAllowed) trackWhatsAppClick({
        source: order.orderType || "devis",
        productName: order.productName,
        value: total,
        city,
      });

      if (whatsappWindow && !whatsappWindow.closed) {
        whatsappWindow.location.replace(whatsappLink);
      } else {
        setWaFallback(whatsappLink);
      }
      navigate("/devis-success");
    } catch (error) {
      if (whatsappWindow && !whatsappWindow.closed) whatsappWindow.close();

      const fallbackMessage = buildWhatsAppMessage({
        order, client: normalizedClient, quoteId: "NON ENREGISTRÉ",
      });
      const fallbackLink = `https://wa.me/${WA_NUMBER}?text=${encodeURIComponent(fallbackMessage)}`;
      setWaFallback(fallbackLink);
      setFormError("Impossible d'enregistrer la demande pour le moment. Vous pouvez nous contacter via WhatsApp, mais votre devis n'est PAS enregistré dans notre système.");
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
          <p>Ajoutez vos informations pour enregistrer votre demande et nous contacter sur WhatsApp.</p>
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
                <input type="text" value={client.fullName} onChange={(e) => updateClient("fullName", e.target.value)} placeholder="Nom et prénom" autoComplete="name" />
              </label>
              <label>Téléphone
                <input type="tel" value={client.phone} onChange={(e) => updateClient("phone", e.target.value)} placeholder="06 00 00 00 00" autoComplete="tel" />
              </label>
              <label>Ville
                <input type="text" value={client.city} onChange={(e) => updateClient("city", e.target.value)} placeholder="Rabat, Casablanca..." autoComplete="address-level2" />
              </label>
              <label>Adresse
                <input type="text" value={client.address} onChange={(e) => updateClient("address", e.target.value)} placeholder="Adresse de livraison" />
              </label>
              <label className="quote-note">Note
                <textarea value={client.note} onChange={(e) => updateClient("note", e.target.value)} placeholder="Ajoutez une remarque sur votre projet..." />
              </label>
            </div>

            <label style={{ display: "flex", gap: 10, alignItems: "flex-start", marginTop: 20 }}>
              <input
                type="checkbox"
                checked={contactConsent}
                onChange={(e) => setContactConsent(e.target.checked)}
                required
                style={{ marginTop: 5 }}
              />
              <span>J’accepte que mes données soient utilisées pour vous contacter.</span>
            </label>
            <label style={{ display: "flex", gap: 10, alignItems: "flex-start", marginTop: 12 }}>
              <input
                type="checkbox"
                checked={marketingConsent}
                onChange={(e) => { setMarketingConsent(e.target.checked); if (!e.target.checked) setMarketingTrackingConsent(false); }}
                style={{ marginTop: 5 }}
              />
              <span>J’autorise aussi la mesure publicitaire de ma demande via Meta et Google (facultatif). <Link to="/politique-confidentialite">Confidentialité</Link>.</span>
            </label>

            {formError && <p className="quote-form-error" role="alert">{formError}</p>}
            {waFallback && (
              <p><a href={waFallback} target="_blank" rel="noopener noreferrer">Ouvrir WhatsApp pour contacter MARBRE DE CLASSE</a></p>
            )}

            <button type="button" className="quote-whatsapp-btn" onClick={handleWhatsAppQuoteClick} disabled={isSubmitting}>
              {isSubmitting ? "Enregistrement en cours..." : "Enregistrer et ouvrir WhatsApp"}
            </button>
          </>
        )}
      </section>
    </main>
  );
}

