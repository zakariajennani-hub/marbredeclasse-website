import { Link } from "react-router-dom";
import marbles from "../data/marbles";
import "../components/surMesure/surMesure.css";
export default function SurMesureListPage(){
 return <main className="sm-page"><div className="sm-wrap"><Link className="sm-back" to="/">← Accueil</Link><h1>Choisissez votre matière</h1><div className="sm-catalog">{marbles.map(m=><Link className="sm-catalog-item" key={m.id} to={"/sur-mesure/"+m.slug}><img src={m.cover_image} alt={m.name}/><h2>{m.name}</h2><p>{m.category} · {m.price_per_m2} DH/m²</p><strong>Configurer mes mesures →</strong></Link>)}</div></div></main>;
}
