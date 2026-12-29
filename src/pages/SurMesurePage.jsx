import { useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import marbles from "../data/marbles";
import MarbleHero from "../components/surMesure/MarbleHero";
import SurMesureCalculator from "../components/surMesure/SurMesureCalculator";
import { trackViewContent } from "../utils/analytics";
import "../components/surMesure/surMesure.css";

export default function SurMesurePage() {
  const { slug } = useParams();
  const marble = slug ? marbles.find(m => m.slug === slug) : marbles[0];
  useEffect(() => {
    if (marble) trackViewContent({ productName: marble.name, productId: marble.id, category: "sur_mesure", value: marble.price_per_m2 });
  }, [marble]);
  return (
    <main className="sm-page">
      <div className="sm-wrap">
        <Link className="sm-back" to="/">← Retour à l'accueil</Link>
        <div className="sm-grid">
          <div className="sm-title">
            <p className="sm-kicker">MARBRE DE CLASSE · SUR MESURE</p>
            <h1>Granit &amp; quartz<br />sur mesure</h1>
            <div className="sm-price"><strong>989 DH</strong><span> / m²</span></div>
            <div className="sm-spec"><span>Découpe sur mesure</span><span>Livraison partout au Maroc</span></div>
          </div>
          {marble && <MarbleHero key={marble.id} marble={marble} />}
          <div className="sm-config">
            <section className="sm-card">
              <h2>Choisissez votre matière</h2>
              <div className="sm-materials">
                {marbles.map(m => <Link key={m.id} to={"/sur-mesure/" + m.slug} className={"sm-material" + (m.id === marble?.id ? " active" : "")} aria-current={m.id === marble?.id ? "true" : undefined}>
                  <img src={m.cover_image} alt="" width="120" height="92" />
                  <div><strong>{m.name}</strong><small>{m.category === "GRANITE" ? "Granit" : "Quartz blanc uni"}</small></div>
                  {m.id === marble?.id && <span className="sm-tick" aria-hidden="true">✓</span>}
                </Link>)}
              </div>
              {marble && <p className="sm-description">{marble.description}</p>}
              {!marble && <p role="status">Cette matière n'est plus proposée. Choisissez l'une des matières disponibles.</p>}
            </section>
            {marble && <SurMesureCalculator key={marble.id} marble={marble} />}
          </div>
        </div>
      </div>
    </main>
  );
}
