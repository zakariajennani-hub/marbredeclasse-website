import { Link } from "react-router-dom";

export default function DevisSuccessPage() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem("marbre_last_quote_request") || "null");
  } catch {
    saved = null;
  }

  return (
    <div style={{
      minHeight: "70vh", display: "flex", alignItems: "center",
      justifyContent: "center", padding: "40px",
    }}>
      <div style={{
        maxWidth: "700px", width: "100%", textAlign: "center",
        background: "#fff", padding: "40px", borderRadius: "20px",
        boxShadow: "0 10px 30px rgba(0,0,0,0.08)",
      }}>
        {saved?.quoteId ? (
          <>
            <h1>✅ Demande enregistrée avec succès</h1>
            <p>Référence de votre devis : <strong>#{saved.quoteId}</strong></p>
            <p>
              {saved.order?.productName || "Votre demande"} — {Math.round(Number(saved.totalPrice || 0)).toLocaleString("fr-FR")} DH
            </p>
            <p>Merci pour votre demande. Notre équipe MARBRE DE CLASSE vous contactera prochainement.</p>
            {saved.whatsappLink && (
              <p><a href={saved.whatsappLink} target="_blank" rel="noopener noreferrer">
                Ouvrir la demande sur WhatsApp
              </a></p>
            )}
          </>
        ) : (
          <>
            <h1>Demande non confirmée</h1>
            <p>Nous ne retrouvons aucune confirmation enregistrée sur cet appareil.</p>
            <Link to="/devis">Retour au devis</Link>
          </>
        )}
        <p><Link to="/">Retour à l'accueil</Link></p>
      </div>
    </div>
  );
}
