import { NextRequest, NextResponse } from "next/server";
import { ConvexHttpClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";
import {
  checkLogin,
  isSameOriginRequest,
  makeSession,
  MAX_ADMIN_EMAIL_LENGTH,
  MAX_ADMIN_PASSWORD_BYTES,
  NO_STORE_HEADERS,
  SESSION_COOKIE,
} from "@/lib/admin-auth";
import { readAiJson } from "@/lib/ai-request";
import { extractIp, rateLimit } from "@/lib/rate-limit-memory";

const RL = { limit: 5, windowMs: 15 * 60 * 1000 }; // 5 attempts per 15 minutes
const MAX_LOGIN_BODY_BYTES = 4_096;

const consumeRef = makeFunctionReference<"mutation">(
  "features/rate_limit/mutation:consume",
);

/** Convex-backed limiter when a deployment is configured (replica-safe),
 *  else the in-memory bucket (single-instance dev/preview). Convex failures
 *  fall back to the per-instance memory limiter — never unlimited login; note
 *  there is deliberately no reset-on-success: a correct guess shouldn't refund
 *  an attacker's budget, the row just expires at `resetAt`. */
async function gateLogin(ip: string): Promise<{ ok: boolean; retryAfterSec: number }> {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  if (!url) {
    const g = rateLimit(`admin-login:${ip}`, RL);
    return g.ok
      ? { ok: true, retryAfterSec: 0 }
      : { ok: false, retryAfterSec: g.retryAfterSec };
  }
  try {
    const client = new ConvexHttpClient(url);
    const res = await client.mutation(consumeRef, {
      key: `admin-login:${ip}`,
      serverKey: process.env.RATE_LIMIT_SERVER_KEY,
    });
    return {
      ok: res.ok,
      retryAfterSec: Math.max(1, Math.ceil((res.resetAt - Date.now()) / 1000)),
    };
  } catch (e) {
    // Fall back to the per-instance memory bucket on Convex flap — but log
    // it: a permanently broken deployment would otherwise silently degrade
    // to per-replica limits forever.
    console.error("admin-login rate-limit: Convex consume failed, using memory fallback:", e);
    const g = rateLimit(`admin-login:${ip}`, RL);
    return g.ok
      ? { ok: true, retryAfterSec: 0 }
      : { ok: false, retryAfterSec: g.retryAfterSec };
  }
}

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json(
      { error: "Cross-origin request forbidden" },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  const ip = extractIp(req);
  const gate = await gateLogin(ip);
  if (!gate.ok) {
    return NextResponse.json(
      { error: "Too many attempts. Try again later." },
      {
        status: 429,
        headers: { "Retry-After": String(gate.retryAfterSec), ...NO_STORE_HEADERS },
      },
    );
  }

  const parsed = await readAiJson(req, MAX_LOGIN_BODY_BYTES);
  if (!parsed.ok) {
    const payload = await parsed.response.json().catch(() => ({ error: "Invalid body" }));
    return NextResponse.json(payload, {
      status: parsed.response.status,
      headers: NO_STORE_HEADERS,
    });
  }

  const body = parsed.value;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json(
      { error: "Invalid body" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const rawEmail = (body as Record<string, unknown>).email;
  const rawPassword = (body as Record<string, unknown>).password;
  if (typeof rawEmail !== "string" || typeof rawPassword !== "string") {
    return NextResponse.json(
      { error: "Invalid credentials format" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const email = rawEmail.trim();
  const password = rawPassword;
  if (!email || !password) {
    return NextResponse.json(
      { error: "Missing credentials" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }
  if (
    email.length > MAX_ADMIN_EMAIL_LENGTH ||
    Buffer.byteLength(password, "utf8") > MAX_ADMIN_PASSWORD_BYTES
  ) {
    return NextResponse.json(
      { error: "Credentials exceed allowed bounds" },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  let ok = false;
  try {
    ok = checkLogin(email, password);
  } catch {
    return NextResponse.json(
      { error: "Server not configured" },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
  if (!ok) {
    return NextResponse.json(
      { error: "Invalid credentials" },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  let token: string;
  try {
    token = makeSession(email);
  } catch {
    return NextResponse.json(
      { error: "Server not configured" },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }

  const res = NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24,
  });
  return res;
}
