import { useState } from "react";
import { setMeasurementPreference, getMarketingConsentDecision } from "../utils/analytics";
import { setClarityConsent, isClarityLoaded } from "../utils/clarity";
import { openMeasurementPreferences } from "../components/MeasurementPreferences";
import "./LegalPage.css";

export default function PrivacyPolicyPage() {
  const [withdrawn,setWithdrawn] = useState(false);
  return (
    <main className="legal-page">
      <section className="legal-container">
        <span className="legal-kicker">MARBRE DE CLASSE</span>

        <h1>Politique de confidentialité</h1>

        <p>
          La présente politique de confidentialité explique comment MARBRE DE
          CLASSE collecte, utilise et protège les informations personnelles des
          utilisateurs de son site web.
        </p>

        <h2>1. Données collectées</h2>
        <ul>
          <li>Nom et prénom</li>
          <li>Numéro de téléphone</li>
          <li>Adresse e-mail</li>
          <li>Ville ou adresse de livraison</li>
          <li>Informations liées à votre demande de devis</li>
          <li>Dimensions, choix de matériaux, finitions et services demandés</li>
          <li>Messages envoyés via le formulaire de contact ou WhatsApp</li>
        </ul>

        <h2>2. Utilisation des données</h2>
        <p>
          Les données collectées sont utilisées pour répondre à vos demandes,
          préparer un devis personnalisé, vous contacter concernant votre
          projet, organiser la livraison ou l’accompagnement et améliorer nos
          services.
        </p>

        <h2>3. Partage des données</h2>
        <p>
          MARBRE DE CLASSE ne vend pas vos données personnelles. Vos
          informations peuvent être partagées avec les prestataires nécessaires à
          l’exécution du service. Avec votre accord publicitaire distinct et facultatif,
          certaines données (événements de conversion, valeur du devis, identifiants
          publicitaires, données de contact destinées au rapprochement) peuvent être
          transmises à Meta et Google afin de mesurer les campagnes. La mesure Google limitée, autorisée séparément, utilise des signaux techniques sans cookies publicitaires ni données de contact. Ces signaux peuvent inclure des informations techniques sur la visite. Le refus total ne lance aucun outil publicitaire. Pour nos statistiques internes, les libellés généraux de campagne (source, support, nom de campagne) peuvent être associés à la demande ; ils ne sont pas des identifiants individuels de clic et ne sont pas transmis aux plateformes sans accord.
        </p>

        <h2>4. Conservation des données</h2>
        <p>
          Vos données sont conservées pendant la durée nécessaire au traitement
          de votre demande, au suivi commercial et au respect des obligations
          légales éventuelles.
        </p>

        <h2>5. Sécurité</h2>
        <p>
          Nous mettons en place des mesures raisonnables pour protéger vos
          informations contre l’accès non autorisé, la perte ou l’utilisation
          abusive.
        </p>

        <h2>6. Cookies</h2>
        <p>
          Le site peut utiliser des cookies afin d’améliorer l’expérience
          utilisateur, analyser la navigation et optimiser les performances du
          site.
        </p>

        <p>Microsoft Clarity est facultatif et activé uniquement avec votre accord distinct pour les analyses de navigation (clics, défilement et enregistrements de sessions). Les champs de saisie sont masqués, et les pages d’administration, de demande de devis séparée et de confirmation sont exclues. Les cookies publicitaires de Clarity restent désactivés. Vous pouvez modifier votre choix ci-dessous.</p>
        <p>Votre accord pour être contacté au sujet du devis ne vaut pas accord
          publicitaire. Vous pouvez refuser la mesure publicitaire et envoyer
          votre demande. Vous pouvez retirer votre accord pour ce navigateur à
          tout moment ; pour une demande déjà enregistrée, contactez-nous.</p>
        <button type="button" onClick={()=>{const before=getMarketingConsentDecision();setMeasurementPreference("declined");setWithdrawn(true);if(before==="accepted"||before==="limited")window.location.reload();}}>Refuser ou retirer la mesure publicitaire</button>
        <button type="button" onClick={()=>{const loaded=isClarityLoaded();setClarityConsent(false);if(loaded)window.location.reload();}}>Refuser ou retirer Microsoft Clarity</button>
        <button type="button" onClick={openMeasurementPreferences}>Modifier mes préférences</button>
        {withdrawn && <p role="status">Préférence publicitaire désactivée pour ce navigateur.</p>}
        <h2>7. Vos droits</h2>
        <p>
          Vous pouvez demander l’accès, la modification ou la suppression de vos
          données personnelles en nous contactant.
        </p>

        <h2>8. Contact</h2>
        <p className="legal-signature">
          MARBRE DE CLASSE
          <br />
          Rabat, Maroc
          <br />
          WhatsApp : +212 604 982 455
        </p>
      </section>
    </main>
  );
}
