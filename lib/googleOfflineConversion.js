// One eligibility and receipt policy for every CRM product and both sale APIs.
export function googleOfflineSaleEligibility(quote, saleAmount) {
  if (quote?.marketing_consent !== true) return "sans_consentement";
  if (quote.crm_source !== "site" || quote.crm_created_by) return "origine_manuelle";
  if (quote.google_offline_conversion_sent_at) return "deja_envoye";
  if (quote.status !== "sold" || quote.converted_to_sale !== true ||
      !Number.isFinite(Number(saleAmount)) || Number(saleAmount) <= 0 ||
      !quote.id || !quote.sale_date || !Number.isFinite(Date.parse(quote.sale_date))) return "vente_non_valide";
  if (!googleClickIdentifier(quote)) return "sans_clic_google";
  return "eligible";
}

export function googleClickIdentifier(quote) {
  for (const key of ["gclid","gbraid","wbraid"]) {
    const value = typeof quote?.[key] === "string" ? quote[key].trim() : "";
    if (value) return {[key]:value};
  }
  return null;
}

export function buildGoogleOfflineConversion(quote, saleAmount, conversionAction) {
  if (googleOfflineSaleEligibility(quote, saleAmount) !== "eligible") return null;
  const dateTime = new Date(quote.sale_date).toISOString().slice(0,19).replace("T"," ")+"+00:00";
  return {
    conversionAction,
    conversionDateTime:dateTime,
    conversionValue:Number(saleAmount),
    currencyCode:"MAD",
    // Stable across the two CRM interfaces and retries, including uncertain network responses.
    orderId:`quote-${quote.id}`,
    consent:{adUserData:"GRANTED"},
    ...googleClickIdentifier(quote),
  };
}

export async function syncGoogleOfflineSale({db,quote,saleAmount,upload}) {
  const eligibility = googleOfflineSaleEligibility(quote,saleAmount);
  if (eligibility !== "eligible") return {status:eligibility,result:null};
  let accepted = false;
  try {
    const result = await upload({quote,saleAmount});
    if (result?.partialFailureError || !Array.isArray(result?.results) || result.results.length !== 1) {
      throw new Error("Google n'a confirmé aucune conversion");
    }
    accepted = true;
    // Never mark a failed submission as delivered; preserve the first acknowledgement.
    const {error} = await db.from("quote_requests").update({
      google_offline_conversion_sent_at:new Date().toISOString()
    }).eq("id",quote.id).is("google_offline_conversion_sent_at",null);
    if (error) throw error;
    return {status:"envoye",result};
  } catch (error) {
    console.error("GOOGLE OFFLINE SALE SYNC", error?.message || "Erreur");
    return {status:"erreur",result:null,warning:accepted
      ? "Google a accepté la conversion, mais son archivage a échoué. Vérification manuelle nécessaire."
      : "Vente enregistrée. Vérifier la synchronisation Google Ads."};
  }
}
