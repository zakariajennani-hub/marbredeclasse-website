import { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { trackAddToCart, trackCustomEvent, trackInitiateCheckout } from "../../utils/analytics";
import { MATERIAL_PRICE, INSTALLATION_PRICE, FINISHES, EDGES, CUTOUTS, MAX_PIECES, newPiece, calculateQuote, buildSurMesureOrder, money } from "../../../lib/surMesure.js";

const cutName = type => CUTOUTS.find(c => c.id === type)?.name || type;
const format = n => Number(n || 0).toLocaleString("fr-FR", { maximumFractionDigits: 3 });
const bound = (value) => Math.max(0, Math.min(100, Number(value) || 0));

function FinishProfile({ type }) {
  const profiles = {
    "45": "M10 16H75L105 46V72H10Z",
    rounded: "M10 16H77Q105 16 105 44Q105 72 77 72H10Z",
    recessed: "M10 16H105V33H88V51H105V72H10Z",
    normal: "M10 16H102V72H10Z",
  };
  return <svg className="sm-profile" viewBox="0 0 116 88" aria-hidden="true">
    <path d={profiles[type]} fill="#d5d5c9" stroke="#6b7262" strokeWidth="2" strokeLinejoin="round" />
    <path d="M16 23H70" stroke="white" strokeWidth="3" strokeLinecap="round" />
    <path d={type === "45" ? "M75 16L105 46" : type === "rounded" ? "M77 16Q105 16 105 44Q105 72 77 72" : type === "recessed" ? "M105 16V33H88V51H105V72" : "M102 16V72"} stroke="#404c33" strokeWidth="4" strokeLinecap="round" fill="none" />
  </svg>;
}

function PieceDiagram({ piece, update, pending, setPending }) {
  const l = Number(String(piece.length).replace(",", ".")), w = Number(String(piece.width).replace(",", "."));
  const drag = useRef(null);
  const slab = useRef(null);
  const move = (e,i) => { const r=slab.current.getBoundingClientRect(); update({cutouts:piece.cutouts.map((c,j)=>j===i?{...c,x:Math.round(bound((e.clientX-r.left)/r.width*100)*100)/100,y:Math.round(bound((e.clientY-r.top)/r.height*100)*100)/100}:c)}); };
  const ratio = l > 0 && w > 0 ? Math.min(4, Math.max(0.4, l / w)) : 2;
  const toggleEdge = id => update({ edges: piece.edges.includes(id) ? piece.edges.filter(e => e !== id) : [...piece.edges, id] });
  const place = e => {
    if (!pending || !piece.cutoutsEnabled || piece.cutouts.length >= 12) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.round(bound((e.clientX - rect.left) / rect.width * 100));
    const y = Math.round(bound((e.clientY - rect.top) / rect.height * 100));
    update({ cutouts: [...piece.cutouts, { type: pending, x, y }] });
    setPending(null);
  };
  const addCenter = () => {
    if (!pending || piece.cutouts.length >= 12) return;
    update({ cutouts: [...piece.cutouts, { type: pending, x: 50, y: 50 }] });
    setPending(null);
  };
  return <div className="sm-diagram">
    <div className="sm-diagram-heading"><strong>Vue de dessus</strong><small>Schéma indicatif</small></div>
    <div className="sm-plan-layout">
      <div className="sm-length">{l > 0 ? format(l) + " cm" : "Longueur"}</div>
      <div className="sm-width">{w > 0 ? format(w) + " cm" : "Largeur"}</div>
      <div className="sm-plan" style={{ aspectRatio: ratio, maxWidth: ratio < 1 ? "190px" : "100%" }}>
        <div className={"sm-slab" + (pending ? " placing" : "")} ref={slab} onClick={place} aria-label="Zone de placement des découpes">
          {piece.cutoutsEnabled && piece.cutouts.map((c,i) => <button type="button" key={i} onClick={e=>e.stopPropagation()} onPointerDown={e=>{e.stopPropagation();drag.current=i;e.currentTarget.setPointerCapture(e.pointerId)}} onPointerMove={e=>{if(drag.current===i)move(e,i)}} onPointerUp={()=>{drag.current=null}} onPointerCancel={()=>{drag.current=null}} className={"sm-cut-marker " + c.type} style={{ left: c.x + "%", top: c.y + "%" }} title={cutName(c.type) + " " + (i+1)} aria-label={cutName(c.type)+" "+(i+1)}>{i+1}<small>{format(c.x*l/100)} × {format(c.y*w/100)} cm</small></button>)}
          {!piece.cutoutsEnabled && <span className="sm-plan-label">PIÈCE</span>}
        </div>
        {piece.finishEnabled && EDGES.map(e => <button type="button" key={e.id} className={"sm-edge " + e.id + (piece.edges.includes(e.id) ? " selected" : "")} onClick={() => toggleEdge(e.id)} aria-label={"Finition – " + e.name} aria-pressed={piece.edges.includes(e.id)}><span>{piece.edges.includes(e.id) ? "✓" : "+"}</span></button>)}
      </div>
    </div>
    {piece.finishEnabled && <div className="sm-edge-buttons">{EDGES.map(e => <button key={e.id} type="button" onClick={() => toggleEdge(e.id)} aria-pressed={piece.edges.includes(e.id)}>{piece.edges.includes(e.id) ? "✓ " : ""}{e.name}</button>)}</div>}
    {pending && piece.cutoutsEnabled && <p className="sm-placement">Cliquez sur la pièce pour placer : <strong>{cutName(pending)}</strong>. <button type="button" onClick={addCenter}>Placer au centre</button><button type="button" onClick={() => setPending(null)}>Annuler</button></p>}
  </div>;
}

function PieceCard({ piece, result, index, update, remove }) {
  const [pending, setPending] = useState(null);
  const changeCutout = (i, patch) => update({cutouts:piece.cutouts.map((c,j) => j === i ? { ...c, ...patch } : c)});
  return <article className="sm-piece">
    <div className="sm-piece-header"><h3>Pièce {index+1}</h3>{remove && <button type="button" className="sm-remove" onClick={remove}>Supprimer</button>}</div>
    <div className="sm-fields">
      <label>Longueur (cm)<input type="number" min="0.01" max="10000" step="any" inputMode="decimal" placeholder="220" value={piece.length} onChange={e => update({length:e.target.value})} /></label>
      <label>Largeur (cm)<input type="number" min="0.01" max="10000" step="any" inputMode="decimal" placeholder="65" value={piece.width} onChange={e => update({width:e.target.value})} /></label>
      <label>Quantité<input type="number" min="1" max="1000" step="1" inputMode="numeric" value={piece.quantity} onChange={e => update({quantity:e.target.value})} /></label>
    </div>
    <div className="sm-options">
      <label className="sm-switch"><input type="checkbox" checked={piece.finishEnabled} onChange={e => update({finishEnabled:e.target.checked})} /><span>Finition des chants</span><small>Facultatif</small></label>
      {piece.finishEnabled && <div className="sm-option-body">
        <p>Sélectionnez les chants et choisissez leur profil.</p>
        <div className="sm-finishes">{FINISHES.map(f => <button type="button" key={f.id} aria-pressed={piece.finishType === f.id} onClick={() => update({finishType:f.id})}>
          <FinishProfile type={f.id}/><strong>{f.name}</strong><small>{f.price} DH/ml</small>
        </button>)}</div>
        <small className="sm-note">Profils illustratifs, à confirmer avec l'atelier.</small>
        {result.finishingLength > 0 && <p className="sm-inline-price">{format(result.finishingLength)} ml · {money(result.finishingTotal)}</p>}
      </div>}
      <label className="sm-switch"><input type="checkbox" checked={piece.cutoutsEnabled} onChange={e => { update({cutoutsEnabled:e.target.checked}); setPending(null); }} /><span>Découpes techniques</span><small>Facultatif</small></label>
      {piece.cutoutsEnabled && <div className="sm-option-body">
        <p>Choisissez une découpe, puis indiquez sa position sur la pièce.</p>
        <div className="sm-cut-types">{CUTOUTS.map(c => <button type="button" key={c.id} onClick={() => setPending(c.id)} aria-pressed={pending === c.id} disabled={piece.cutouts.length >= 12}>+ {c.name} · {money(c.price)}</button>)}</div>
        <small className="sm-note">Prix par ouverture, multiplié par la quantité de pièces.</small>
      </div>}
      {piece.cutoutsEnabled && <PieceDiagram piece={piece} update={update} pending={pending} setPending={setPending} />}
      {piece.finishEnabled && !piece.cutoutsEnabled && <div className="sm-edge-buttons">{EDGES.map(e=><button type="button" key={e.id} aria-pressed={piece.edges.includes(e.id)} onClick={()=>update({edges:piece.edges.includes(e.id)?piece.edges.filter(x=>x!==e.id):[...piece.edges,e.id]})}>{e.name}</button>)}</div>}
      {piece.cutoutsEnabled && piece.cutouts.map((c,i) => <div key={i} className="sm-cut-row">
        <div><strong>{i+1}. {cutName(c.type)}</strong><button type="button" className="sm-remove" onClick={() => update({cutouts:piece.cutouts.filter((_,j) => j !== i)})}>Retirer</button></div>
        <div className="sm-cut-position">
          <label>Depuis la gauche (cm)<input type="number" min="0" step="0.1" max={Number(piece.length)||0} value={Number((c.x*(Number(piece.length)||0)/100).toFixed(2))} onChange={e => changeCutout(i,{x:bound(Number(e.target.value)*100/(Number(piece.length)||1))})} /></label>
          <label>Depuis le haut (cm)<input type="number" min="0" step="0.1" max={Number(piece.width)||0} value={Number((c.y*(Number(piece.width)||0)/100).toFixed(2))} onChange={e => changeCutout(i,{y:bound(Number(e.target.value)*100/(Number(piece.width)||1))})} /></label>
        </div>
      </div>)}
      {piece.cutoutsEnabled && piece.cutouts.length > 0 && <small className="sm-note">Positions indicatives ; dimensions et faisabilité des ouvertures à valider. Identiques pour chaque exemplaire de cette pièce.</small>}
    </div>
  </article>;
}

export default function SurMesureCalculator({ marble }) {
  const navigate = useNavigate();
  const nextId = useRef(2);
  const began = useRef(false);
  const [pieces, setPieces] = useState([newPiece(1)]);
  const [installation, setInstallation] = useState(false);
  const [error, setError] = useState("");
  const c = useMemo(() => calculateQuote(pieces, installation), [pieces, installation]);
  function updatePiece(id, patch) {
    setError("");
    if (!began.current && (patch.length || patch.width)) {
      began.current = true;
      trackCustomEvent("begin_sur_mesure_quote", { marble_name:marble.name, product_id:marble.id, source:"sur_mesure", currency:"MAD", value:MATERIAL_PRICE });
    }
    setPieces(prev => prev.map(p => p.id === id ? {...p,...patch} : p));
  }
  function confirm() {
    const order = buildSurMesureOrder(marble.id, pieces, installation);
    if (!order) { setError("Vérifiez les dimensions, quantités, chants et positions de chaque pièce."); return; }
    try {
      localStorage.setItem("marbre_devis_order", JSON.stringify(order));
      localStorage.removeItem("vasqueOrder");
    } catch {
      setError("Impossible de préparer le devis. Vérifiez les paramètres de stockage de votre navigateur.");
      return;
    }
    trackAddToCart({value:order.totalPrice,productName:marble.name,productId:marble.id,quantity:order.totalQuantity,category:"sur_mesure"});
    trackInitiateCheckout({value:order.totalPrice,itemsCount:order.totalQuantity,source:"sur_mesure"});
    navigate("/devis");
  }
  return <section className="sm-card sm-calculator">
    <h2>Configurez vos mesures</h2>
    {pieces.map((p,i) => <PieceCard key={p.id} piece={p} result={c.detailedPieces[i]} index={i} update={patch => updatePiece(p.id,patch)} remove={pieces.length > 1 ? () => setPieces(prev => prev.filter(x => x.id !== p.id)) : null}/>)}
    <button className="sm-add" type="button" disabled={pieces.length >= MAX_PIECES} onClick={() => setPieces(prev => prev.length < MAX_PIECES ? [...prev,newPiece(nextId.current++)] : prev)}>+ Ajouter une autre pièce</button>
    <label className="sm-install"><input type="checkbox" checked={installation} onChange={e => setInstallation(e.target.checked)} /><div><strong>Installation / pose</strong><small>Facultatif</small>{installation && <small>{INSTALLATION_PRICE} DH / m² · Clé en main : transport, fournitures de pose et main-d’œuvre. Le total comprend également la matière.</small>}</div></label>
    <div className="sm-summary" aria-live="polite">
      <h2>Récapitulatif</h2>
      <div><span>Matière</span><strong>{marble.name}</strong></div>
      <div><span>Surface totale</span><strong>{format(c.totalSurface)} m²</strong></div>
      <div><span>Pièces</span><strong>{c.totalQuantity}</strong></div>
      <div><span>Matière · 989 DH/m²</span><strong>{money(c.materialTotal)}</strong></div>
      {pieces.some(p => p.finishEnabled) && <div><span>Finition · {format(c.finishingLength)} ml</span><strong>{money(c.finishingTotal)}</strong></div>}
      {installation && <div><span>Pose · {format(c.totalSurface)} m²</span><strong>{money(c.installationTotal)}</strong></div>}
      {pieces.some(p => p.cutoutsEnabled) && <div><span>Découpes ({c.cutoutCount})</span><strong>{money(c.cutoutTotal)}</strong></div>}
      <div className="sm-total"><span>Total estimatif</span><strong>{money(c.totalPrice)}</strong></div>
      <small className="sm-note">{installation ? "Transport inclus avec la pose clé en main." : "Hors livraison."}</small>
    </div>
    {!c.valid && <p className="sm-note">Renseignez toutes les mesures et les options activées pour confirmer.</p>}
    {error && <p className="sm-error" role="alert">{error}</p>}
    <button className="sm-confirm" type="button" disabled={!c.valid} onClick={confirm}>Confirmer le devis →</button>
  </section>;
}
