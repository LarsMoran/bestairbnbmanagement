import { NextRequest, NextResponse } from "next/server";
import {
  AUTH_COOKIE_NAME,
  homeForRole,
  verifySessionToken,
} from "@/lib/auth/token";

export function proxy(request: NextRequest) {
  const session = verifySessionToken(
    request.cookies.get(AUTH_COOKIE_NAME)?.value,
    process.env.AUTH_SECRET,
  );
  const path = request.nextUrl.pathname;

  if (path === "/login") {
    return session ? NextResponse.redirect(new URL(homeForRole(session.role), request.url)) : NextResponse.next();
  }

  if (!session) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", `${path}${request.nextUrl.search}`);
    return NextResponse.redirect(loginUrl);
  }

  if (path.startsWith("/ops") && session.role !== "ops") {
    return NextResponse.redirect(new URL("/monitor", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/login", "/ops/:path*", "/monitor/:path*"],
};
