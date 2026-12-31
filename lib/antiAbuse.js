import crypto from "node:crypto";

export function normalizeWhatsAppPhone(value) {
  let digits = String(value || "").replace(/\\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("0")) digits = "212" + digits.slice(1);
  if (!digits.startsWith("212") && digits.length === 9) digits = "212" + digits;
  return /^212[567]\\d{8}$/.test(digits) ? digits : "";
}

export function getClientIp(req) {
  const headers = req?.headers || {};
  const raw = headers["x-real-ip"] || headers["cf-connecting-ip"] || headers["x-forwarded-for"] || "";
  const ip = (Array.isArray(raw) ? raw[0] : String(raw)).split(",")[0].trim();
  return ip.slice(0, 80) || null;
}

export function hashIdentifier(value, scope = "value") {
  const secret = process.env.ANTI_ABUSE_HASH_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("ANTI_ABUSE_HASH_SECRET or SUPABASE_SERVICE_ROLE_KEY is required");
  return crypto.createHmac("sha256", secret)
    .update(scope + ":" + String(value || "").trim().toLowerCase())
    .digest("hex");
}

export async function verifyTurnstile(token, ip = null) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  const required = process.env.TURNSTILE_REQUIRED === "true";
  if (!secret) return { enabled: false, verified: false, required, reason: "not_configured" };
  if (!token || typeof token !== "string" || token.length > 2048) {
    return { enabled: true, verified: false, required: true, reason: "missing_token" };
  }

  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret,
        response: token,
        ...(ip ? { remoteip: ip } : {}),
        idempotency_key: crypto.randomUUID(),
      }),
      signal: AbortSignal.timeout(6000),
    });
    const result = await response.json().catch(() => ({}));
    return {
      enabled: true,
      verified: response.ok && result.success === true,
      required: true,
      reason: response.ok && result.success === true ? null : "invalid_token",
      hostname: result.hostname || null,
      action: result.action || null,
    };
  } catch {
    return { enabled: true, verified: false, required: true, reason: "verification_unavailable" };
  }
}

export function submissionIsTooFast(startedAt, minimumMs = 1200) {
  if (startedAt === undefined || startedAt === null || startedAt === "") return false;
  const start = Number(startedAt);
  return Number.isFinite(start) && Date.now() - start < minimumMs;
}
