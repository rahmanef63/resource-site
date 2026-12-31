import { createHmac, scryptSync, timingSafeEqual } from "crypto";
import { resolveDemoSlug } from "@/lib/content/template-subdomains";

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

export const SESSION_COOKIE = "rr_admin";
export const MAX_ADMIN_EMAIL_LENGTH = 320;
export const MAX_ADMIN_PASSWORD_BYTES = 1024;
export const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  Pragma: "no-cache",
} as const;

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}

export function verifyPassword(plain: string, stored: string): boolean {
  if (Buffer.byteLength(plain, "utf8") > MAX_ADMIN_PASSWORD_BYTES) return false;
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const test = scryptSync(plain, salt, 64).toString("hex");
  const a = Buffer.from(hash, "hex");
  const b = Buffer.from(test, "hex");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function checkLogin(email: string, password: string): boolean {
  if (email.length > MAX_ADMIN_EMAIL_LENGTH) return false;
  if (Buffer.byteLength(password, "utf8") > MAX_ADMIN_PASSWORD_BYTES) return false;
  if (email.trim().toLowerCase() !== env("ADMIN_EMAIL").trim().toLowerCase()) return false;
  return verifyPassword(password, env("ADMIN_PASSWORD_HASH"));
}

/** Reject cross-site state-changing requests to admin endpoints.
 *  Allows requests with no `Origin` header (server/API clients) unless
 *  `Sec-Fetch-Site: cross-site` is declared; when `Origin` is present, it must
 *  be a valid non-demo origin matching the request host and protocol. */
export function isSameOriginRequest(req: Request): boolean {
  const fetchSite = req.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (fetchSite === "cross-site") return false;

  const originHeader = req.headers.get("origin");
  if (originHeader === null) return true;
  if (!originHeader || originHeader.trim().toLowerCase() === "null") return false;

  let originUrl: URL;
  try {
    originUrl = new URL(originHeader);
  } catch {
    return false;
  }
  if (originUrl.protocol !== "http:" && originUrl.protocol !== "https:") return false;
  if (resolveDemoSlug(originUrl.host)) return false;

  let reqUrl: URL;
  try {
    reqUrl = new URL(req.url);
  } catch {
    return false;
  }

  const forwardedHost = req.headers.get("host")?.trim().toLowerCase();
  const forwardedProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  const expectedProto =
    forwardedProto === "http" || forwardedProto === "https"
      ? `${forwardedProto}:`
      : reqUrl.protocol;

  if (originUrl.origin === reqUrl.origin) return true;
  if (forwardedHost && originUrl.host.toLowerCase() === forwardedHost && originUrl.protocol === expectedProto) {
    return true;
  }
  return false;
}

/** Session token = base64url(payload).hmacSha256(payload). The payload
 *  (email + expiry) is SIGNED, not encrypted — anyone holding the token
 *  can read it. Accepted trade-off: the payload carries nothing beyond
 *  what the holder already knows, and forgery still requires
 *  ADMIN_SESSION_SECRET. Switch to an opaque server-side session id if
 *  the payload ever grows beyond {email, exp}. */
export function makeSession(email: string): string {
  const payload = JSON.stringify({ e: email, exp: Date.now() + SESSION_TTL_MS });
  const b64 = Buffer.from(payload).toString("base64url");
  const sig = createHmac("sha256", env("ADMIN_SESSION_SECRET")).update(b64).digest("hex");
  return `${b64}.${sig}`;
}

export function readSession(token: string | undefined): string | null {
  if (!token) return null;
  const [b64, sig] = token.split(".");
  if (!b64 || !sig) return null;
  let secret: string;
  let configuredEmail: string;
  try {
    secret = env("ADMIN_SESSION_SECRET");
    configuredEmail = env("ADMIN_EMAIL").trim().toLowerCase();
  } catch {
    return null;
  }
  const expected = createHmac("sha256", secret).update(b64).digest("hex");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(b64, "base64url").toString());
    if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp) || payload.exp < Date.now()) {
      return null;
    }
    if (typeof payload.e !== "string") return null;
    if (payload.e.trim().toLowerCase() !== configuredEmail) return null;
    return payload.e;
  } catch {
    return null;
  }
}
