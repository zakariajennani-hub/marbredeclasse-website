export const MATERIAL_PRICE = 989;
export const INSTALLATION_PRICE = 800;
export const MATERIALS = [
  { id: "galaxy-granite", slug: "galaxy-granite", name: "Galaxy", category: "GRANITE" },
  { id: "zimbabwe-granite", slug: "zimbabwe-granite", name: "Zimbabwe", category: "GRANITE" },
  { id: "white", slug: "white", name: "White", category: "QUARTZ" },
];
export const FINISHES = [
  { id: "45", name: "Finition 45°", price: 50 },
  { id: "rounded", name: "Bombée", price: 40 },
  { id: "recessed", name: "Joint creux", price: 50 },
  { id: "normal", name: "Normale", price: 30 },
];
export const EDGES = [
  { id: "top", name: "Haut", dimension: "length" },
  { id: "right", name: "Droite", dimension: "width" },
  { id: "bottom", name: "Bas", dimension: "length" },
  { id: "left", name: "Gauche", dimension: "width" },
];
export const CUTOUTS = [
  { id: "sink", name: "Évier", price: 200 },
  { id: "hob", name: "Plaque de cuisson", price: 200 },
  { id: "faucet", name: "Robinet", price: 80 },
];
export const MAX_PIECES = 30;
export const roundMoney = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
export const money = (n) => Number(n || 0).toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + " DH";
const num = (v) => (typeof v === "number" || typeof v === "string" && v.trim() !== "") ? Number(String(v).replace(",", ".")) : NaN;
const positive = (v, max) => Number.isFinite(v) && v > 0 && v <= max;
export const newPiece = (id) => ({ id, length: "", width: "", quantity: "1", finishEnabled: false, finishType: "normal", edges: [], cutoutsEnabled: false, cutouts: [] });
export function calculatePiece(piece, index = 0) {
  const length = num(piece.length), width = num(piece.width), quantity = num(piece.quantity);
  const dimensionsValid = positive(length, 10000) && positive(width, 10000) && Number.isInteger(quantity) && positive(quantity, 1000);
  const finishEnabled = piece.finishEnabled === true;
  const finish = FINISHES.find(f => f.id === piece.finishType);
  const suppliedEdges = Array.isArray(piece.edges) ? piece.edges : [];
  const edges = [...new Set(suppliedEdges)].filter(e => EDGES.some(x => x.id === e));
  const finishValid = !finishEnabled || (!!finish && edges.length > 0 && suppliedEdges.length === edges.length);
  const cutoutsEnabled = piece.cutoutsEnabled === true;
  const suppliedCutouts = Array.isArray(piece.cutouts) ? piece.cutouts : [];
  const cutouts = suppliedCutouts.filter(c => c && CUTOUTS.some(t => t.id === c.type) && Number.isFinite(c.x) && c.x >= 0 && c.x <= 100 && Number.isFinite(c.y) && c.y >= 0 && c.y <= 100).map(({ type, x, y }) => ({ type, x, y, xCm: Math.round(x*length)/100, yCm: Math.round(y*width)/100, price: CUTOUTS.find(t => t.id === type).price }));
  const cutoutsValid = !cutoutsEnabled || (cutouts.length > 0 && cutouts.length === suppliedCutouts.length && cutouts.length <= 12);
  const valid = dimensionsValid && finishValid && cutoutsValid;
  const unitSurface = dimensionsValid ? length * width / 10000 : 0;
  const totalSurface = dimensionsValid ? unitSurface * quantity : 0;
  const materialTotal = roundMoney(totalSurface * MATERIAL_PRICE);
  const finishingLength = dimensionsValid && finishEnabled && finish ? EDGES.filter(e => edges.includes(e.id)).reduce((n, e) => n + (e.dimension === "length" ? length : width) / 100, 0) * quantity : 0;
  const finishingTotal = roundMoney(finishingLength * (finishEnabled && finish ? finish.price : 0));
  const cutoutTotal = dimensionsValid && cutoutsEnabled
    ? quantity * cutouts.reduce((sum, cut) => sum + cut.price, 0)
    : 0;
  return { cutoutTotal, index: index + 1, length: dimensionsValid ? length : 0, width: dimensionsValid ? width : 0, quantity: dimensionsValid ? quantity : 0, unitSurface, totalSurface, materialTotal, finishEnabled, finishType: finishEnabled && finish ? finish.id : null, edges: finishEnabled ? edges : [], finishingLength, finishingTotal, cutoutsEnabled, cutouts: cutoutsEnabled ? cutouts : [], totalPrice: roundMoney(materialTotal + finishingTotal + cutoutTotal), valid, dimensionsValid, finishValid, cutoutsValid };
}
export function calculateQuote(pieces, installation = false) {
  const detailedPieces = (Array.isArray(pieces) ? pieces : []).map((p, i) => calculatePiece(p || {}, i));
  const sum = k => detailedPieces.reduce((n,p) => n + p[k], 0);
  const totalSurface = sum("totalSurface");
  const materialTotal = roundMoney(sum("materialTotal"));
  const finishingTotal = roundMoney(sum("finishingTotal"));
  const installationTotal = installation === true ? roundMoney(totalSurface * INSTALLATION_PRICE) : 0;
  const cutoutTotal = sum("cutoutTotal");
  const totalPrice = roundMoney(materialTotal + finishingTotal + installationTotal + cutoutTotal);
  const cutoutCount = detailedPieces.reduce((n,p) => n + p.cutouts.length * p.quantity, 0);
  return { detailedPieces, totalSurface, totalQuantity: sum("quantity"), materialTotal, finishingLength: sum("finishingLength"), finishingTotal, installation: installation === true, installationTotal, cutoutTotal, cutoutCount, totalPrice, valid: detailedPieces.length > 0 && detailedPieces.length <= MAX_PIECES && detailedPieces.every(p => p.valid) && Number.isFinite(totalPrice) && totalPrice > 0 && totalPrice <= 100000000 };
}
export function buildSurMesureOrder(materialId, pieces, installation) {
  const marble = MATERIALS.find(m => m.id === materialId);
  if (!marble) return null;
  const c = calculateQuote(pieces, installation);
  if (!c.valid) return null;
  const { detailedPieces, valid, ...totals } = c;
  return { pricingVersion: 3, mode: "sur_mesure", orderType: "sur_mesure", productType: "Marbre sur mesure", productId: marble.id, productSlug: marble.slug, productName: marble.name, category: marble.category, pricePerM2: MATERIAL_PRICE, installationPricePerM2: INSTALLATION_PRICE, pieces: detailedPieces.map(({ valid, dimensionsValid, finishValid, cutoutsValid, ...p }) => p), ...totals, total: c.totalPrice, totals: { finalTotal: c.totalPrice }, cutoutPricing: c.cutoutCount ? "per_opening" : null, sourcePage: "/sur-mesure/" + marble.slug };
}
