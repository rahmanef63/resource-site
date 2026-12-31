import { NextRequest, NextResponse } from "next/server";
import { isSameOriginRequest, NO_STORE_HEADERS, SESSION_COOKIE } from "@/lib/admin-auth";

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json(
      { error: "Cross-origin request forbidden" },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  const res = NextResponse.json({ ok: true }, { headers: NO_STORE_HEADERS });
  res.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return res;
}
