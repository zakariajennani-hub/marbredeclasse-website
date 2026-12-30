export const MATERIAL_PRICE = 989;
export const INSTALLATION_PRICE = 800;
export const MATERIALS = [
  { id: "galaxy-granite", slug: "galaxy-granite", name: "Galaxy", category: "GRANITE" },
  { id: "zimbabwe-granite", slug: "zimbabwe-granite", name: "Zimbabwe", category: "GRANITE" },
  { id: "white", slug: "white", name: "White", category: "QUARTZ" },
];
export const FINISHES = [
  { id: "normal", name: "Normale", price: 30 },
  { id: "rounded", name: "Bombée", price: 40 },
  { id: "45", name: "Finition 45°", price: 50 },
];
// Preserve old quotes already configured before this option was withdrawn.
export const getFinish = id => FINISHES.find(f => f.id === id) || (id === "recessed" ? { id, name: "Joint creux", price: 50 } : undefined);
export const EDGES = [
  { id: "top", name: "Derrière", dimension: "length" },
  { id: "right", name: "Droite", dimension: "width" },
  { id: "bottom", name: "En face", dimension: "length" },
  { id: "left", name: "Gauche", dimension: "width" },
];
export const CUTOUTS = [
  { id: "sink", name: "Évier", price: 200, defaultLength: 50, defaultWidth: 40 },
  { id: "hob", name: "Plaque de cuisson", price: 200, defaultLength: 56, defaultWidth: 49 },
  { id: "faucet", name: "Robinet", price: 80, defaultLength: 3.5, defaultWidth: 3.5 },
];
export const MAX_PIECES = 30;
export const roundMoney = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
export const money = (n) => Number(n || 0).toLocaleString("fr-FR", { maximumFractionDigits: 2 }) + " DH";
const num = (v) => (typeof v === "number" || typeof v === "string" && v.trim() !== "") ? Number(String(v).replace(",", ".")) : NaN;
const positive = (v, max) => Number.isFinite(v) && v > 0 && v <= max;
// Geometry uses the centre of the cutout, expressed in percentages for backward compatibility.
const roundGeometry = v => Math.round(v * 10000) / 10000;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
export function fitCutout(cut, slabLength, slabWidth) {
  const L = num(slabLength), W = num(slabWidth);
  const type = CUTOUTS.find(c => c.id === cut.type);
  if (!positive(L, 10000) || !positive(W, 10000) || !type) return cut;
  const size = (value, fallback, limit) => Math.min(limit, Math.max(Math.min(0.1, limit), Number.isFinite(num(value)) ? num(value) : fallback));
  let lengthCm = size(cut.lengthCm, type.defaultLength, L);
  let widthCm = size(cut.widthCm, type.defaultWidth, W);
  if (cut.type === "faucet") lengthCm = widthCm = Math.min(lengthCm, widthCm);
  const halfX = lengthCm / L * 50, halfY = widthCm / W * 50;
  return { ...cut, lengthCm, widthCm,
    x: clamp(Number.isFinite(cut.x) ? cut.x : 50, halfX, 100-halfX),
    y: clamp(Number.isFinite(cut.y) ? cut.y : 50, halfY, 100-halfY) };
}
export function rulerTicks(dimension, target = 10) {
  const end = num(dimension);
  if (!positive(end, 10000)) return [];
  const rough = end / target, magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = ([1,2,2.5,5,10].find(n => n * magnitude >= rough - 1e-9) || 10) * magnitude;
  const ticks = [0];
  for (let n = 1; n * step < end - step * 0.25; n++) ticks.push(roundGeometry(n * step));
  ticks.push(end);
  return ticks;
}
// Detailed ruler: every whole centimeter and the exact fractional endpoint.
export function centimeterTicks(dimension) {
  const end = num(dimension);
  if (!positive(end, 10000)) return [];
  const ticks = Array.from({length: Math.floor(end)+1}, (_, i) => i);
  if (end !== ticks.at(-1)) ticks.push(end);
  return ticks;
}
export const newPiece = (id) => ({ id, length: "", width: "", quantity: "1", finishEnabled: false, finishType: "normal", edges: [], cutoutsEnabled: false, cutouts: [] });
export function calculatePiece(piece, index = 0) {
  const length = num(piece.length), width = num(piece.width), quantity = num(piece.quantity);
  const dimensionsValid = positive(length, 10000) && positive(width, 10000) && Number.isInteger(quantity) && positive(quantity, 1000);
  const finishEnabled = piece.finishEnabled === true;
  const finish = getFinish(piece.finishType);
  const suppliedEdges = Array.isArray(piece.edges) ? piece.edges : [];
  const edges = [...new Set(suppliedEdges)].filter(e => EDGES.some(x => x.id === e));
  const finishValid = !finishEnabled || (!!finish && edges.length > 0 && suppliedEdges.length === edges.length);
  const cutoutsEnabled = piece.cutoutsEnabled === true;
  const suppliedCutouts = Array.isArray(piece.cutouts) ? piece.cutouts : [];
  const cutouts = suppliedCutouts.filter(c => {
    if (!c || !CUTOUTS.some(t => t.id === c.type) || !Number.isFinite(c.x) || c.x < 0 || c.x > 100 || !Number.isFinite(c.y) || c.y < 0 || c.y > 100) return false;
    // Legacy quotes did not specify dimensions; preserve them without inventing sizes.
    if (c.lengthCm === undefined && c.widthCm === undefined) return true;
    const a = c.lengthCm, b = c.widthCm, epsilon = 0.0001;
    if (!Number.isFinite(a) || !Number.isFinite(b) || !positive(a, length) || !positive(b, width)) return false;
    if (c.type === "faucet" && Math.abs(a-b) > epsilon) return false;
    const xc = c.x * length / 100, yc = c.y * width / 100;
    return xc >= a/2-epsilon && xc <= length-a/2+epsilon && yc >= b/2-epsilon && yc <= width-b/2+epsilon;
  }).map(({ type, x, y, lengthCm, widthCm }) => ({ type, x, y,
    xCm: Math.round(x*length)/100, yCm: Math.round(y*width)/100,
    ...(lengthCm !== undefined ? { lengthCm, widthCm } : {}),
    price: CUTOUTS.find(t => t.id === type).price }));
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
