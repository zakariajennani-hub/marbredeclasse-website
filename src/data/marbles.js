import { MATERIALS, MATERIAL_PRICE } from "../../lib/surMesure.js";

const descriptions = {
  "galaxy-granite": "Granit noir ponctué de reflets cuivrés et dorés, pour vos plans de travail et projets sur mesure.",
  "zimbabwe-granite": "Granit noir Zimbabwe, à grain fin et aspect sobre, pour vos surfaces sur mesure.",
  white: "Quartz blanc uni, sans veinage, pour un rendu épuré et lumineux.",
};
export default MATERIALS.map(m => {
  const key = m.id === "white" ? "white" : m.id.replace("-granite", "");
  const cover_image = "/images/marbles/sur-mesure/" + key + ".webp";
  const original = m.id === "galaxy-granite" ? "/images/marbles/galaxy/marble.webp" : m.id === "white" ? "/images/marbles/quartz-white/marble.webp" : null;
  return {
    ...m, price_per_m2: MATERIAL_PRICE, is_active: true, cover_image,
    description: descriptions[m.id],
    gallery: original ? [{ type: "material", label: "Matière", image: original }] : [],
  };
});
