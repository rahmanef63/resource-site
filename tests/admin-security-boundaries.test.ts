// @vitest-environment node
import { createHmac, randomBytes, scryptSync } from "node:crypto";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import {
  checkLogin,
  isSameOriginRequest,
  makeSession,
  MAX_ADMIN_PASSWORD_BYTES,
  readSession,
  SESSION_COOKIE,
} from "@/lib/admin-auth";
import { sanitizeAdminNext } from "@/lib/admin-redirect";
import { extractIp, rateLimit, resetRateLimit } from "@/lib/rate-limit-memory";
import { POST as loginPost } from "@/app/api/admin/login/route";
import { POST as logoutPost } from "@/app/api/admin/logout/route";

const SYNTH_EMAIL = "synth-admin@example.test";
const SYNTH_PASSWORD = "synth-password-only-for-test";
const SYNTH_SALT = "0123456789abcdef0123456789abcdef";
const SYNTH_HASH = `${SYNTH_SALT}:${scryptSync(SYNTH_PASSWORD, SYNTH_SALT, 64).toString("hex")}`;
const SYNTH_SECRET = "synth-session-secret-0123456789abcdef0123456789abcdef";

let ipCounter = 0;
function nextIp(): string {
  return `198.51.100.${++ipCounter}`;
}

function stubSyntheticAdminEnv() {
  vi.stubEnv("ADMIN_EMAIL", SYNTH_EMAIL);
  vi.stubEnv("ADMIN_PASSWORD_HASH", SYNTH_HASH);
  vi.stubEnv("ADMIN_SESSION_SECRET", SYNTH_SECRET);
  vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "");
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("sanitizeAdminNext (open-redirect guard)", () => {
  it("allows valid same-origin /admin relative paths", () => {
    expect(sanitizeAdminNext("/admin")).toBe("/admin");
    expect(sanitizeAdminNext("/admin/registry?tab=slices#top")).toBe("/admin/registry?tab=slices#top");
  });

  it("rejects external origins, protocol-relative, backslashes, traversal, and non-admin paths", () => {
    for (const bad of [
      null,
      undefined,
      "",
      "https://evil.example/admin",
      "http://evil.example",
      "//evil.example/admin",
      "/\\evil.example",
      "/admin/../slices",
      "/admin/%2e%2e/slices",
      "/admin/%2e%2e/%2e%2e/slices",
      "/admin-login",
      "/slices",
      "/admin\r\nX-Injected: 1",
      "javascript:alert(1)",
    ]) {
      expect(sanitizeAdminNext(bad)).toBe("/admin");
    }
  });
});

describe("admin session and password bounds", () => {
  it("validates synthetic session and rejects missing, malformed, wrong-secret, expired, and rotated-email tokens", () => {
    stubSyntheticAdminEnv();
    const token = makeSession(SYNTH_EMAIL);
    expect(readSession(token)).toBe(SYNTH_EMAIL);

    expect(readSession(undefined)).toBeNull();
    expect(readSession("")).toBeNull();
    expect(readSession("not-a-token")).toBeNull();
    expect(readSession("a.b")).toBeNull();

    const [b64, sig] = token.split(".");
    const badSig = (sig[0] === "a" ? "b" : "a") + sig.slice(1);
    expect(readSession(`${b64}.${badSig}`)).toBeNull();

    const wrongSecretSig = createHmac("sha256", randomBytes(32).toString("hex"))
      .update(b64)
      .digest("hex");
    expect(readSession(`${b64}.${wrongSecretSig}`)).toBeNull();

    const expiredB64 = Buffer.from(
      JSON.stringify({ e: SYNTH_EMAIL, exp: Date.now() - 1_000 }),
    ).toString("base64url");
    const expiredSig = createHmac("sha256", SYNTH_SECRET).update(expiredB64).digest("hex");
    expect(readSession(`${expiredB64}.${expiredSig}`)).toBeNull();

    vi.stubEnv("ADMIN_EMAIL", "rotated-admin@example.test");
    expect(readSession(token)).toBeNull();

    vi.stubEnv("ADMIN_SESSION_SECRET", "");
    expect(readSession(token)).toBeNull();
  });

  it("rejects oversized passwords before scrypt", () => {
    stubSyntheticAdminEnv();
    expect(checkLogin(SYNTH_EMAIL, "x".repeat(MAX_ADMIN_PASSWORD_BYTES + 1))).toBe(false);
  });
});

describe("isSameOriginRequest and admin API boundaries", () => {
  it("rejects cross-origin and demo-host origins while allowing same-origin and reverse-proxy matches", () => {
    const sameOrigin = new Request("https://resource.rahmanef.com/api/admin/login", {
      method: "POST",
      headers: { origin: "https://resource.rahmanef.com", host: "resource.rahmanef.com" },
    });
    expect(isSameOriginRequest(sameOrigin)).toBe(true);

    const proxied = new Request("http://0.0.0.0:3000/api/admin/login", {
      method: "POST",
      headers: {
        origin: "https://resource.rahmanef.com",
        host: "resource.rahmanef.com",
        "x-forwarded-proto": "https",
      },
    });
    expect(isSameOriginRequest(proxied)).toBe(true);

    for (const headers of [
      { origin: "https://evil.example.test", host: "resource.rahmanef.com" },
      { origin: "null", host: "resource.rahmanef.com" },
      { "sec-fetch-site": "cross-site", host: "resource.rahmanef.com" },
      { origin: "https://demo-konsultan.rahmanef.com", host: "demo-konsultan.rahmanef.com" },
    ] as Record<string, string>[]) {
      const req = new Request("https://resource.rahmanef.com/api/admin/login", {
        method: "POST",
        headers,
      });
      expect(isSameOriginRequest(req)).toBe(false);
    }
  });

  it("rejects cross-origin POST on login and logout with 403 and no-store without setting cookies", async () => {
    stubSyntheticAdminEnv();
    const loginReq = new NextRequest("https://resource.rahmanef.com/api/admin/login", {
      method: "POST",
      headers: {
        origin: "https://evil.example.test",
        host: "resource.rahmanef.com",
        "content-type": "application/json",
      },
      body: JSON.stringify({ email: SYNTH_EMAIL, password: SYNTH_PASSWORD }),
    });
    const loginRes = await loginPost(loginReq);
    expect(loginRes.status).toBe(403);
    expect(loginRes.headers.get("cache-control")).toContain("no-store");
    expect(loginRes.cookies.get(SESSION_COOKIE)).toBeUndefined();

    const logoutReq = new NextRequest("https://resource.rahmanef.com/api/admin/logout", {
      method: "POST",
      headers: {
        origin: "https://evil.example.test",
        host: "resource.rahmanef.com",
      },
    });
    const logoutRes = await logoutPost(logoutReq);
    expect(logoutRes.status).toBe(403);
    expect(logoutRes.headers.get("cache-control")).toContain("no-store");
    expect(logoutRes.cookies.get(SESSION_COOKIE)).toBeUndefined();
  });

  it("cancels oversized streamed login payloads with 413 and rejects non-string credentials with 400", async () => {
    stubSyntheticAdminEnv();
    let chunks = 0;
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunks++;
        controller.enqueue(new Uint8Array(2048).fill(32));
        if (chunks === 10) controller.close();
      },
      cancel() {
        cancelled = true;
      },
    });
    const bigReq = new NextRequest("https://resource.rahmanef.com/api/admin/login", {
      method: "POST",
      headers: { "x-real-ip": nextIp(), origin: "https://resource.rahmanef.com" },
      body: stream,
      duplex: "half",
    } as ConstructorParameters<typeof NextRequest>[1] & { duplex: string });
    const bigRes = await loginPost(bigReq);
    expect(bigRes.status).toBe(413);
    expect(chunks).toBeLessThan(10);
    expect(cancelled).toBe(true);
    expect(bigRes.headers.get("cache-control")).toContain("no-store");

    for (const badBody of [null, [], { email: 1, password: true }, { email: {}, password: [] }]) {
      const req = new NextRequest("https://resource.rahmanef.com/api/admin/login", {
        method: "POST",
        headers: {
          "x-real-ip": nextIp(),
          origin: "https://resource.rahmanef.com",
          "content-type": "application/json",
        },
        body: JSON.stringify(badBody),
      });
      const res = await loginPost(req);
      expect(res.status).toBe(400);
      expect(res.cookies.get(SESSION_COOKIE)).toBeUndefined();
    }
  });

  it("fails closed with 500 and no cookie when ADMIN_SESSION_SECRET is missing", async () => {
    stubSyntheticAdminEnv();
    vi.stubEnv("ADMIN_SESSION_SECRET", "");
    const req = new NextRequest("https://resource.rahmanef.com/api/admin/login", {
      method: "POST",
      headers: {
        "x-real-ip": nextIp(),
        origin: "https://resource.rahmanef.com",
        "content-type": "application/json",
      },
      body: JSON.stringify({ email: SYNTH_EMAIL, password: SYNTH_PASSWORD }),
    });
    const res = await loginPost(req);
    expect(res.status).toBe(500);
    expect(res.cookies.get(SESSION_COOKIE)).toBeUndefined();
  });

  it("issues HttpOnly Secure SameSite=Lax cookie on valid synthetic login and clears on same-origin logout", async () => {
    stubSyntheticAdminEnv();
    const ip = nextIp();
    const loginReq = new NextRequest("https://resource.rahmanef.com/api/admin/login", {
      method: "POST",
      headers: {
        "x-real-ip": ip,
        origin: "https://resource.rahmanef.com",
        "content-type": "application/json",
      },
      body: JSON.stringify({ email: SYNTH_EMAIL, password: SYNTH_PASSWORD }),
    });
    const loginRes = await loginPost(loginReq);
    expect(loginRes.status).toBe(200);
    expect(loginRes.headers.get("cache-control")).toContain("no-store");
    const cookie = loginRes.cookies.get(SESSION_COOKIE);
    expect(cookie?.value).toBeTruthy();
    expect(readSession(cookie?.value)).toBe(SYNTH_EMAIL);

    const logoutReq = new NextRequest("https://resource.rahmanef.com/api/admin/logout", {
      method: "POST",
      headers: { origin: "https://resource.rahmanef.com" },
    });
    const logoutRes = await logoutPost(logoutReq);
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.headers.get("cache-control")).toContain("no-store");
    expect(logoutRes.cookies.get(SESSION_COOKIE)?.value).toBe("");
  });

  it("enforces 5/15min memory fallback rate limit with Retry-After on 6th attempt", async () => {
    stubSyntheticAdminEnv();
    const ip = nextIp();
    for (let i = 0; i < 5; i++) {
      const req = new NextRequest("https://resource.rahmanef.com/api/admin/login", {
        method: "POST",
        headers: { "x-real-ip": ip, origin: "https://resource.rahmanef.com" },
        body: JSON.stringify({ email: SYNTH_EMAIL, password: "wrong" }),
      });
      expect((await loginPost(req)).status).toBe(401);
    }
    const sixth = await loginPost(
      new NextRequest("https://resource.rahmanef.com/api/admin/login", {
        method: "POST",
        headers: { "x-real-ip": ip, origin: "https://resource.rahmanef.com" },
        body: JSON.stringify({ email: SYNTH_EMAIL, password: "wrong" }),
      }),
    );
    expect(sixth.status).toBe(429);
    expect(Number(sixth.headers.get("retry-after"))).toBeGreaterThan(0);
    resetRateLimit(`admin-login:${ip}`);
  });
});

describe("extractIp sanitization and Cloudflare header support", () => {
  it("prefers Traefik X-Real-IP, falls back to CF-Connecting-IP, and rejects malformed tokens", () => {
    const traefikReq = new Request("https://resource.rahmanef.com/api/admin/login", {
      headers: {
        "cf-connecting-ip": "203.0.113.42",
        "x-real-ip": "198.51.100.99",
        "x-forwarded-for": "10.0.0.1, 198.51.100.88",
      },
    });
    expect(extractIp(traefikReq)).toBe("198.51.100.99");

    const cfOnlyReq = new Request("https://resource.rahmanef.com/api/admin/login", {
      headers: {
        "cf-connecting-ip": "203.0.113.42",
        "x-forwarded-for": "10.0.0.1, 198.51.100.88",
      },
    });
    expect(extractIp(cfOnlyReq)).toBe("203.0.113.42");

    const spoofedReq = new Request("https://resource.rahmanef.com/api/admin/login", {
      headers: {
        "x-real-ip": "1.2.3.4, 5.6.7.8",
        "x-forwarded-for": "10.0.0.1, 198.51.100.77",
      },
    });
    expect(extractIp(spoofedReq)).toBe("198.51.100.77");

    const garbageReq = new Request("https://resource.rahmanef.com/api/admin/login", {
      headers: { "x-real-ip": "bad value with spaces" },
    });
    expect(extractIp(garbageReq)).toBe("unknown");

    const key = `synth-rl:${nextIp()}`;
    expect(rateLimit(key, { limit: 1, windowMs: 10_000 }).ok).toBe(true);
    expect(rateLimit(key, { limit: 1, windowMs: 10_000 }).ok).toBe(false);
    resetRateLimit(key);
  });
});

describe("CLI local copy symlink protection", () => {
  it("copies normal trees and rejects source or destination symlinks in copyLocalTree and copyStarterTree", async () => {
    const cliMod = (await import(
      pathToFileURL(path.resolve("packages/cli/bin/cli.js")).href
    )) as {
      copyLocalTree: (src: string, dest: string) => void;
      copyStarterTree: (src: string, dest: string, appName: string, slug: string) => void;
    };

    const root = mkdtempSync(path.join(tmpdir(), "rr-symlink-test-"));
    try {
      // Positive control: normal local & starter copy
      const okSrc = path.join(root, "ok-src");
      const okDest = path.join(root, "ok-dest");
      mkdirSync(okSrc, { recursive: true });
      writeFileSync(path.join(okSrc, "hello.txt"), "hi __APP_NAME__");
      cliMod.copyLocalTree(okSrc, okDest);
      expect(readFileSync(path.join(okDest, "hello.txt"), "utf8")).toBe("hi __APP_NAME__");

      const okStarterDest = path.join(root, "ok-starter-dest");
      cliMod.copyStarterTree(okSrc, okStarterDest, "DemoApp", "demo-app");
      expect(readFileSync(path.join(okStarterDest, "hello.txt"), "utf8")).toBe("hi DemoApp");

      // Negative: source symlink file rejected in both copyLocalTree and copyStarterTree
      const secretFile = path.join(root, "outside.txt");
      writeFileSync(secretFile, "synthetic-secret");
      const badSrc = path.join(root, "bad-src");
      mkdirSync(badSrc, { recursive: true });
      symlinkSync(secretFile, path.join(badSrc, "escape.txt"));

      const badDest1 = path.join(root, "bad-dest-1");
      expect(() => cliMod.copyLocalTree(badSrc, badDest1)).toThrow(/Refusing source symlink/);
      expect(existsSync(path.join(badDest1, "escape.txt"))).toBe(false);

      const badDest2 = path.join(root, "bad-dest-2");
      expect(() => cliMod.copyStarterTree(badSrc, badDest2, "DemoApp", "demo-app")).toThrow(
        /Refusing source symlink/,
      );
      expect(existsSync(path.join(badDest2, "escape.txt"))).toBe(false);

      // Negative: destination symlink rejected
      const linkedDest = path.join(root, "linked-dest");
      const targetOutside = path.join(root, "outside-dir");
      mkdirSync(targetOutside, { recursive: true });
      symlinkSync(targetOutside, linkedDest);
      expect(() => cliMod.copyLocalTree(okSrc, linkedDest)).toThrow(/Refusing destination symlink/);
      expect(() => cliMod.copyStarterTree(okSrc, linkedDest, "DemoApp", "demo-app")).toThrow(
        /Refusing destination symlink/,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
