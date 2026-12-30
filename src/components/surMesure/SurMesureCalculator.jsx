import { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { trackAddToCart, trackCustomEvent, trackInitiateCheckout } from "../../utils/analytics";
import { MATERIAL_PRICE, INSTALLATION_PRICE, FINISHES, EDGES, CUTOUTS, MAX_PIECES, newPiece, calculateQuote, buildSurMesureOrder, fitCutout, rulerTicks, centimeterTicks, money } from "../../../lib/surMesure.js";

const cutName = type => CUTOUTS.find(c => c.id === type)?.name || type;
const format = n => Number(n || 0).toLocaleString("fr-FR", { maximumFractionDigits: 3 });
const bound = (value) => Math.max(0, Math.min(100, Number(value) || 0));

const cutoutPhotoPositions = { sink: "0%", hob: "50%", faucet: "100%" };
const finishPhotoPositions = { "45": "0%", rounded: "50%", normal: "100%" };
function FinishProfile({ type }) {
  return <span className="sm-profile-photo" role="img" aria-label={FINISHES.find(f=>f.id===type)?.name} style={{backgroundPosition:finishPhotoPositions[type]+" center"}} />;
}

function FinishDiagram({ piece, update }) {
  const l = Number(String(piece.length).replace(",", "."));
  const w = Number(String(piece.width).replace(",", "."));
  const ready = l > 0 && w > 0 && l <= 10000 && w <= 10000;
  const ratio = ready ? Math.min(3.5, Math.max(.5, l / w)) : 2;
  const toggle = id => update({edges:piece.edges.includes(id) ? piece.edges.filter(e=>e!==id) : [...piece.edges,id]});
  return <div className="sm-diagram sm-finish-diagram" role="group" aria-label="Choisir les chants à finir">
    <div className="sm-diagram-heading"><strong>Chants à finir</strong><small>Vue de dessus</small></div>
    <div className="sm-finish-plan">
      <div className="sm-finish-plate" style={{aspectRatio:ratio}}>
        <div className="sm-finish-plate-fill" aria-hidden="true"/>
        <span className="sm-finish-dimensions">{ready ? format(l)+" × "+format(w)+" cm" : "Votre pièce"}</span>
        {EDGES.map(e=><button type="button" key={e.id} className={"sm-finish-side "+e.id} aria-pressed={piece.edges.includes(e.id)} onClick={()=>toggle(e.id)}>
          <span>{piece.edges.includes(e.id) ? "✓ " : ""}{e.name}</span>
        </button>)}
      </div>
    </div>
    <small className="sm-note">Cliquez sur les côtés de la pièce pour sélectionner ou retirer un chant.</small>
  </div>;
}

function PieceDiagram({ piece, update, pending, setPending, selected, setSelected }) {
  const l = Number(String(piece.length).replace(",", ".")), w = Number(String(piece.width).replace(",", "."));
  const ready = l > 0 && w > 0 && l <= 10000 && w <= 10000;
  const [detailed, setDetailed] = useState(false);
  const gesture = useRef(null);
  const slab = useRef(null);
  const viewport = useRef(null);
  const ratio = ready ? Math.min(4, Math.max(0.4, l / w)) : 2;
  const xs = useMemo(()=>ready ? (detailed ? centimeterTicks(l) : rulerTicks(l,10)) : [],[ready,detailed,l]);
  const ys = useMemo(()=>ready ? (detailed ? centimeterTicks(w) : rulerTicks(w,8)) : [],[ready,detailed,w]);
  const precision = 28;
  const exactLeft = c => c.x*l/100-c.lengthCm/2;
  const exactTop = c => c.y*w/100-c.widthCm/2;
  const edit = (i, patch) => update({cutouts:piece.cutouts.map((c,j)=>j===i?fitCutout({...c,...patch},l,w):c)});
  const add = (x,y) => {
    if (!ready || !pending || piece.cutouts.length >= 12) return;
    update({cutouts:[...piece.cutouts,fitCutout({type:pending,x,y},l,w)]});
    setSelected(piece.cutouts.length);
    setPending(null);
    if (detailed && viewport.current) {
      const v=viewport.current;
      v.scrollTo({left:Math.max(0,x*l*precision/100-v.clientWidth/2+38),top:Math.max(0,y*w*precision/100-v.clientHeight/2+36)});
    }
  };
  const place = e => {
    if (!pending) { setSelected(null); return; }
    const rect = e.currentTarget.getBoundingClientRect();
    add(bound((e.clientX - rect.left) / rect.width * 100), bound((e.clientY - rect.top) / rect.height * 100));
  };
  const start = (e,i,mode) => {
    if (!ready || e.button !== 0) return;
    e.stopPropagation();
    setSelected(i);
    const c=fitCutout(piece.cutouts[i],l,w), r=slab.current.getBoundingClientRect();
    gesture.current={i,mode,clientX:e.clientX,clientY:e.clientY,c,r};
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e,i) => {
    const g=gesture.current;
    if (!g || g.i!==i) return;
    const dx=(e.clientX-g.clientX)/g.r.width, dy=(e.clientY-g.clientY)/g.r.height;
    if(g.mode==="move") edit(i,{x:g.c.x+dx*100,y:g.c.y+dy*100});
    else {
      const lengthCm=Math.max(0.1,g.c.lengthCm+dx*l*2);
      const widthCm=Math.max(0.1,g.c.widthCm+dy*w*2);
      edit(i,g.c.type==="faucet"?{lengthCm:Math.max(lengthCm,widthCm),widthCm:Math.max(lengthCm,widthCm)}:{lengthCm,widthCm});
    }
  };
  const finish=()=>{gesture.current=null;};
  const active = Number.isInteger(selected) && piece.cutouts[selected] ? fitCutout(piece.cutouts[selected],l,w) : null;
  const scale = factor => { if(active) edit(selected,{lengthCm:Math.max(.1,Math.round(active.lengthCm*factor*10)/10),widthCm:Math.max(.1,Math.round(active.widthCm*factor*10)/10)}); };
  return <div className="sm-diagram">
    <div className="sm-diagram-heading"><strong>Vue de dessus</strong><small>Schéma indicatif · cm</small></div>
    {!ready && <p className="sm-note">Indiquez les dimensions de la pièce pour placer les ouvertures.</p>}
    {ready && <><div className="sm-view-modes"><button type="button" aria-pressed={detailed} onClick={()=>setDetailed(true)}>Détail · 1 cm</button><button type="button" aria-pressed={!detailed} onClick={()=>setDetailed(false)}>Vue entière</button></div>
      <p className="sm-note sm-ruler-note">{detailed ? "Chaque nombre = 1 cm · demi-centimètres entre les traits. Faites défiler le plan en horizontal et en vertical." : "Vue globale · sélectionnez Détail pour lire chaque centimètre."}</p></>}
    <div ref={viewport} className={"sm-plan-layout sm-ruled-layout"+(ready&&detailed?" sm-plan-scroll":"")}>
      {ready&&detailed&&<><div className="sm-ruler-corner">cm</div><div className="sm-ruler-x sm-ruler-sticky-x" style={{width:l*precision}} aria-hidden="true">{xs.map(v=><span key={v} style={{left:(v/l*100)+"%"}}>{format(v)}</span>)}</div><div className="sm-ruler-y sm-ruler-sticky-y" style={{height:w*precision}} aria-hidden="true">{ys.map(v=><span key={v} style={{top:(v/w*100)+"%"}}>{format(v)}</span>)}</div></>}
      <div className={"sm-plan sm-ruled-plan"+(ready&&detailed?" sm-plan-detailed":"")} style={ready&&detailed?{width:l*precision,height:w*precision,maxWidth:"none",maxHeight:"none",minHeight:0,flex:"none"}:{ aspectRatio: ratio, width: "100%", maxWidth: (340*ratio)+"px", maxHeight:"none", minHeight:0 }}>
        {(!ready||!detailed)&&<><div className="sm-ruler-x" aria-hidden="true">{xs.map(v=><span key={v} style={{left:(v/l*100)+"%"}}>{format(v)}</span>)}</div>
        <div className="sm-ruler-y" aria-hidden="true">{ys.map(v=><span key={v} style={{top:(v/w*100)+"%"}}>{format(v)}</span>)}</div></>}
        <div className={"sm-slab" + (pending&&ready ? " placing" : "")} ref={slab} onClick={place} aria-label="Zone de placement des découpes">
          {ready && detailed && <div className="sm-ruler-grid sm-centimeter-grid" aria-hidden="true" />}
          {ready && !detailed && <div className="sm-ruler-grid" aria-hidden="true">{xs.slice(1,-1).map(v=><i key={"x"+v} className="vertical" style={{left:(v/l*100)+"%"}}/>)}{ys.slice(1,-1).map(v=><i key={"y"+v} className="horizontal" style={{top:(v/w*100)+"%"}}/>)}</div>}
          {ready && piece.cutouts.map((raw,i) => {
            const c=fitCutout(raw,l,w), isSelected=selected===i;
            return <div key={i} className={"sm-cut-shape "+c.type+(isSelected?" selected":"")} style={{left:c.x+"%",top:c.y+"%",width:c.lengthCm/l*100+"%",height:c.widthCm/w*100+"%"}} onClick={e=>e.stopPropagation()}>
              <button type="button" className="sm-cut-body" aria-label={cutName(c.type)+" "+(i+1)} aria-pressed={isSelected} onClick={()=>setSelected(i)} onPointerDown={e=>start(e,i,"move")} onPointerMove={e=>move(e,i)} onPointerUp={finish} onPointerCancel={finish}><span>{i+1}</span></button>
              {isSelected && <><button type="button" className="sm-cut-resize" aria-label={"Redimensionner "+cutName(c.type)} title="Glissez pour redimensionner" onPointerDown={e=>start(e,i,"resize")} onPointerMove={e=>move(e,i)} onPointerUp={finish} onPointerCancel={finish}>↘</button><small className="sm-cut-size-label">{format(c.lengthCm)} × {format(c.widthCm)} cm</small></>}
            </div>;
          })}
        </div>
      </div>
    </div>
    {active && ready && <p className="sm-note sm-cut-offset">Bord de l’ouverture : {format(exactLeft(active))} cm depuis la gauche · {format(exactTop(active))} cm depuis l’arrière.</p>}
    {active && ready && <div className="sm-size-controls"><strong>{cutName(active.type)} {selected+1} · {format(active.lengthCm)} × {format(active.widthCm)} cm</strong><div><button type="button" aria-label="Réduire la découpe" onClick={()=>scale(0.9)}>−</button><button type="button" aria-label="Agrandir la découpe" onClick={()=>scale(1.1)}>+</button></div></div>}
    {pending && piece.cutoutsEnabled && <p className="sm-placement">Cliquez sur la pièce pour placer : <strong>{cutName(pending)}</strong>. <button type="button" disabled={!ready} onClick={()=>add(50,50)}>Placer au centre</button><button type="button" onClick={() => setPending(null)}>Annuler</button></p>}
  </div>;
}

function PieceCard({ piece, index, update, remove }) {
  const [pending, setPending] = useState(null);
  const [selected, setSelected] = useState(null);
  const l=Number(String(piece.length).replace(",", ".")), w=Number(String(piece.width).replace(",", "."));
  const changeCutout = (i, patch) => update({cutouts:piece.cutouts.map((c,j) => j === i ? fitCutout({ ...c, ...patch },l,w) : c)});
  return <article className="sm-piece">
    <div className="sm-piece-header"><h3>Pièce {index+1}</h3>{remove && <button type="button" className="sm-remove" onClick={remove}>Supprimer</button>}</div>
    <div className="sm-fields">
      <label>Longueur (cm)<input type="number" min="0.01" max="10000" step="any" inputMode="decimal" placeholder="220" value={piece.length} onChange={e => update({length:e.target.value,cutouts:piece.cutouts.map(c=>fitCutout(c,e.target.value,piece.width))})} /></label>
      <label>Largeur (cm)<input type="number" min="0.01" max="10000" step="any" inputMode="decimal" placeholder="65" value={piece.width} onChange={e => update({width:e.target.value,cutouts:piece.cutouts.map(c=>fitCutout(c,piece.length,e.target.value))})} /></label>
      <label>Quantité<input type="number" min="1" max="1000" step="1" inputMode="numeric" value={piece.quantity} onChange={e => update({quantity:e.target.value})} /></label>
    </div>
    <div className="sm-options">
      <label className="sm-switch"><input type="checkbox" checked={piece.finishEnabled} onChange={e => update({finishEnabled:e.target.checked})} /><span>Finition des chants</span><small>Facultatif</small></label>
      {piece.finishEnabled && <div className="sm-option-body">
        <FinishDiagram piece={piece} update={update}/>
        <p className="sm-finish-profile-title">Choisissez le type de finition.</p>
        <div className="sm-finishes">{FINISHES.map(f => <button type="button" key={f.id} aria-pressed={piece.finishType === f.id} onClick={() => update({finishType:f.id})}>
          <FinishProfile type={f.id}/><strong>{f.name}</strong>{f.id==="normal" && <small>Épaisseur 2 cm</small>}
        </button>)}</div>
        <small className="sm-note">Photos illustratives des finitions, à confirmer avec l'atelier.</small>
      </div>}
      <label className="sm-switch"><input type="checkbox" checked={piece.cutoutsEnabled} onChange={e => { update({cutoutsEnabled:e.target.checked}); setPending(null); }} /><span>Découpes techniques</span><small>Facultatif</small></label>
      {piece.cutoutsEnabled && <div className="sm-option-body">
        <p>Choisissez une découpe et placez-la. Cliquez sur l’ouverture pour la déplacer ou modifier ses dimensions avec la poignée ↘ ou les boutons − / +.</p>
        <div className="sm-cut-types">{CUTOUTS.map(c => <button type="button" key={c.id} onClick={() => {setPending(c.id);setSelected(null)}} aria-pressed={pending === c.id} disabled={piece.cutouts.length >= 12}>
          <span className="sm-cut-photo" aria-hidden="true" style={{backgroundPosition:cutoutPhotoPositions[c.id]+" center"}} />
          <strong>+ {c.name}</strong>
        </button>)}</div>
        <small className="sm-note">Visuels illustratifs des découpes ; appareils non inclus.</small>
      </div>}
      {piece.cutoutsEnabled && <PieceDiagram piece={piece} update={update} pending={pending} setPending={setPending} selected={selected} setSelected={setSelected} />}
      {piece.cutoutsEnabled && piece.cutouts.map((c,i) => <div key={i} className={"sm-cut-row"+(selected===i?" active":"")}>
        <div><button type="button" className="sm-cut-select" onClick={()=>setSelected(i)} aria-pressed={selected===i}>{i+1}. {cutName(c.type)}</button><button type="button" className="sm-remove" onClick={() => {update({cutouts:piece.cutouts.filter((_,j) => j !== i)});setSelected(null)}}>Retirer</button></div>
        <div className="sm-cut-position">
          {c.type==="faucet" ? <label>Diamètre (cm)<input type="number" min="0.1" step="0.1" max={Math.min(l,w)||0} value={Number((c.lengthCm||0).toFixed(2))} onFocus={()=>setSelected(i)} onChange={e=>changeCutout(i,{lengthCm:Number(e.target.value),widthCm:Number(e.target.value)})}/></label> : <>
          <label>Longueur découpe (cm)<input type="number" min="0.1" step="0.1" max={l||0} value={Number((c.lengthCm||0).toFixed(2))} onFocus={()=>setSelected(i)} onChange={e=>changeCutout(i,{lengthCm:Number(e.target.value)})}/></label>
          <label>Largeur découpe (cm)<input type="number" min="0.1" step="0.1" max={w||0} value={Number((c.widthCm||0).toFixed(2))} onFocus={()=>setSelected(i)} onChange={e=>changeCutout(i,{widthCm:Number(e.target.value)})}/></label></>}
          <label>Bord gauche de l’ouverture (cm)<input type="number" min="0" step="0.5" max={Math.max(0,l-c.lengthCm)} value={Number(Math.max(0,c.x*l/100-c.lengthCm/2).toFixed(2))} onFocus={()=>setSelected(i)} onChange={e=>changeCutout(i,{x:bound((Number(e.target.value)+c.lengthCm/2)*100/(l||1))})}/></label>
          <label>Bord arrière de l’ouverture (cm)<input type="number" min="0" step="0.5" max={Math.max(0,w-c.widthCm)} value={Number(Math.max(0,c.y*w/100-c.widthCm/2).toFixed(2))} onFocus={()=>setSelected(i)} onChange={e=>changeCutout(i,{y:bound((Number(e.target.value)+c.widthCm/2)*100/(w||1))})}/></label>
          <label>Centre depuis la gauche (cm)<input type="number" min="0" step="any" max={l||0} value={Number((c.x*(l||0)/100).toFixed(2))} onFocus={()=>setSelected(i)} onChange={e => changeCutout(i,{x:bound(Number(e.target.value)*100/(l||1))})} /></label>
          <label>Centre depuis l’arrière (cm)<input type="number" min="0" step="any" max={w||0} value={Number((c.y*(w||0)/100).toFixed(2))} onFocus={()=>setSelected(i)} onChange={e => changeCutout(i,{y:bound(Number(e.target.value)*100/(w||1))})} /></label>
        </div>
      </div>)}
      {piece.cutoutsEnabled && piece.cutouts.length > 0 && <small className="sm-note">Dimensions et positions indicatives (centre de la découpe), à valider avec les gabarits des appareils et l’atelier. Identiques pour chaque exemplaire de cette pièce.</small>}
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
    {pieces.map((p,i) => <PieceCard key={p.id} piece={p} index={i} update={patch => updatePiece(p.id,patch)} remove={pieces.length > 1 ? () => setPieces(prev => prev.filter(x => x.id !== p.id)) : null}/>)}
    <button className="sm-add" type="button" disabled={pieces.length >= MAX_PIECES} onClick={() => setPieces(prev => prev.length < MAX_PIECES ? [...prev,newPiece(nextId.current++)] : prev)}>+ Ajouter une autre pièce</button>
    <label className="sm-install"><input type="checkbox" checked={installation} onChange={e => setInstallation(e.target.checked)} /><div><strong>Installation / pose</strong><small>Facultatif</small>{installation && <small>Clé en main : transport, fournitures de pose et main-d’œuvre. Le total comprend également la matière.</small>}</div></label>
    <div className="sm-summary" aria-live="polite">
      <h2>Récapitulatif</h2>
      <div><span>Matière</span><strong>{marble.name}</strong></div>
      <div><span>Surface totale</span><strong>{format(c.totalSurface)} m²</strong></div>
      <div><span>Pièces</span><strong>{c.totalQuantity}</strong></div>
      <div><span>Matière · {MATERIAL_PRICE} DH/m²</span><strong>{money(c.materialTotal)}</strong></div>
      {FINISHES.map(f => {
        const matching=c.detailedPieces.filter(p=>p.finishEnabled&&p.finishType===f.id);
        if (!matching.length) return null;
        const length=matching.reduce((n,p)=>n+p.finishingLength,0);
        const total=matching.reduce((n,p)=>n+p.finishingTotal,0);
        return <div key={f.id}><span>{f.name} · {format(length)} ml × {f.price} DH/ml</span><strong>{money(total)}</strong></div>;
      })}
      {installation && <div><span>Pose · {format(c.totalSurface)} m² × {INSTALLATION_PRICE} DH/m²</span><strong>{money(c.installationTotal)}</strong></div>}
      {CUTOUTS.map(type => {
        const count=c.detailedPieces.reduce((n,p)=>n+p.quantity*p.cutouts.filter(cut=>cut.type===type.id).length,0);
        return count>0 ? <div key={type.id}><span>{type.name} · {count} × {type.price} DH</span><strong>{money(count*type.price)}</strong></div> : null;
      })}
      <div className="sm-total"><span>Total estimatif</span><strong>{money(c.totalPrice)}</strong></div>
      <small className="sm-note">{installation ? "Transport inclus avec la pose clé en main." : "Hors livraison."}</small>
    </div>
    {!c.valid && <p className="sm-note">Renseignez toutes les mesures et les options activées pour confirmer.</p>}
    {error && <p className="sm-error" role="alert">{error}</p>}
    <button className="sm-confirm" type="button" disabled={!c.valid} onClick={confirm}>Confirmer le devis →</button>
  </section>;
}
