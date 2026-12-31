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
            <h1>✅ Votre demande a été enregistrée</h1>
            <p>Référence de votre demande : <strong>#{saved.quoteId}</strong></p>
            <p>
              {saved.order?.productName || "Votre produit"} — {Math.round(Number(saved.totalPrice || 0)).toLocaleString("fr-FR")} DH
            </p>
            {saved.whatsappSent ? (
              <>
                <h2>Confirmez votre demande sur WhatsApp</h2>
                <p>
                  Nous venons d'envoyer un récapitulatif au numéro WhatsApp indiqué.
                  Ouvrez le message reçu et appuyez sur <strong>« Je confirme ma demande »</strong>.
                </p>
                <p>Notre équipe vous contactera ensuite pour vous donner les informations complémentaires.</p>
              </>
            ) : (
              <>
                <h2>Confirmation WhatsApp en attente</h2>
                <p>
                  Votre demande est enregistrée, mais le message de confirmation WhatsApp n'a pas pu être envoyé.
                  Votre demande reste non vérifiée et ne sera pas transmise à une vendeuse pour un appel.
                </p>
                <p>Vérifiez le numéro saisi ou contactez notre équipe depuis la page Contact.</p>
              </>
            )}
          </>
        ) : (
          <>
            <h1>Demande non confirmée</h1>
            <p>Nous ne retrouvons aucune demande enregistrée sur cet appareil.</p>
            <Link to="/devis">Retour au devis</Link>
          </>
        )}
        <p><Link to="/">Retour à l'accueil</Link></p>
      </div>
    </div>
  );
}
