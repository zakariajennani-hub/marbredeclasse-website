import { useState } from "react";
import { trackMarbleApplicationClick } from "../../utils/analytics";

export default function MarbleHero({ marble }) {
  const images = [{ type: "kitchen", label: "En situation", image: marble.cover_image }, ...marble.gallery];
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(false);
  const image = images[index];
  function select(i) {
    setIndex(i);
    trackMarbleApplicationClick({ marbleName: marble.name, application: images[i].type });
  }
  return <section className="sm-gallery" aria-label={"Photos de " + marble.name}>
    <button type="button" className="sm-hero-image" onClick={() => setZoom(true)} aria-label="Agrandir la photo">
      <img src={image.image} alt={marble.name + " – " + image.label} width="1254" height="1254" fetchPriority="high" />
      <span className="sm-img-label">{marble.name}</span><span className="sm-zoom">⤢</span>
    </button>
    {images.length > 1 && <div className="sm-thumbs">
      {images.map((item,i) => <button type="button" key={item.type} onClick={() => select(i)} aria-pressed={index === i}>
        <img src={item.image} alt="" width="90" height="70" /><span>{item.label}</span>
      </button>)}
    </div>}
    <p className="sm-photo-note">Visuel d'ambiance illustratif. La teinte et l'aspect réels peuvent varier.</p>
    <div className="sm-gallery-info"><strong>Votre projet, à vos dimensions</strong><p>Choisissez vos mesures, ajoutez les finitions, les découpes et la pose selon vos besoins.</p></div>
    {zoom && <div className="sm-lightbox" role="dialog" aria-modal="true" aria-label="Aperçu photo" onClick={() => setZoom(false)} onKeyDown={e => { if (e.key === "Escape") setZoom(false); }}>
      <button type="button" autoFocus onClick={() => setZoom(false)} aria-label="Fermer">×</button><img src={image.image} alt={marble.name + " – " + image.label} />
    </div>}
  </section>;
}
