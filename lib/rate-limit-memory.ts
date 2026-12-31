// In-memory sliding-window rate limiter. Single-instance Dokploy only; if
// Convex Dokploy ever scales to >1 replica, swap for a Convex-backed bucket
// (frontend/slices/rate-limit/ has the schema + table).
//
// Keyed by IP. Lockout fires when N attempts land in `windowMs`. Lockout
// duration equals the remaining window. Manual unlock = process restart.

type Bucket = { attempts: number[]; lockedUntil: number; lastSeen: number };

const STORE = new Map<string, Bucket>();
const MAX_STORE_KEYS = 10_000;
const IP_TOKEN_RE = /^[A-Za-z0-9.:_-]{1,64}$/;

export type RateLimitResult =
  | { ok: true; remaining: number }
  | { ok: false; retryAfterSec: number };

function pruneStore(now: number, windowMs: number): void {
  for (const [k, b] of STORE) {
    const active = b.lockedUntil > now || b.attempts.some((t) => now - t < windowMs);
    if (!active) STORE.delete(k);
  }
  if (STORE.size >= MAX_STORE_KEYS) {
    const oldest = [...STORE.entries()].sort((a, b) => a[1].lastSeen - b[1].lastSeen);
    const dropCount = Math.max(1, Math.floor(MAX_STORE_KEYS / 10));
    for (let i = 0; i < dropCount && i < oldest.length; i++) {
      STORE.delete(oldest[i][0]);
    }
  }
}

export function rateLimit(
  key: string,
  opts: { limit: number; windowMs: number },
): RateLimitResult {
  const now = Date.now();
  if (!STORE.has(key) && STORE.size >= MAX_STORE_KEYS) {
    pruneStore(now, opts.windowMs);
  }
  const bucket = STORE.get(key) ?? { attempts: [], lockedUntil: 0, lastSeen: now };
  bucket.lastSeen = now;

  if (bucket.lockedUntil > now) {
    return { ok: false, retryAfterSec: Math.ceil((bucket.lockedUntil - now) / 1000) };
  }

  bucket.attempts = bucket.attempts.filter((t) => now - t < opts.windowMs);

  if (bucket.attempts.length >= opts.limit) {
    bucket.lockedUntil = now + opts.windowMs;
    STORE.set(key, bucket);
    return { ok: false, retryAfterSec: Math.ceil(opts.windowMs / 1000) };
  }

  bucket.attempts.push(now);
  STORE.set(key, bucket);
  return { ok: true, remaining: opts.limit - bucket.attempts.length };
}

export function resetRateLimit(key: string): void {
  STORE.delete(key);
}

function sanitizeIpToken(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || !IP_TOKEN_RE.test(trimmed)) return null;
  return trimmed;
}

export function extractIp(req: Request): string {
  // Traefik overwrites X-Real-IP and appends the connecting peer to the
  // rightmost X-Forwarded-For hop. Prefer that sanitized hop so a client
  // cannot rotate the limiter key with a forged CF-Connecting-IP on the
  // current Dokploy path. Use CF-Connecting-IP only when X-Real-IP is
  // absent. Reject malformed, multi-value, whitespace, or control tokens.
  const realIp = sanitizeIpToken(req.headers.get("x-real-ip"));
  if (realIp) return realIp;

  const cfIp = sanitizeIpToken(req.headers.get("cf-connecting-ip"));
  if (cfIp) return cfIp;

  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff.split(",");
    const rightmost = sanitizeIpToken(parts[parts.length - 1]);
    if (rightmost) return rightmost;
  }
  return "unknown";
}
