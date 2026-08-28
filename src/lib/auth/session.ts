import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse, type NextRequest } from "next/server";
import { getEnv } from "@/lib/env";
import {
  AUTH_COOKIE_NAME,
  authenticateCredentials,
  createSessionToken,
  homeForRole,
  verifySessionToken,
  type AuthCredential,
  type AuthRole,
  type AuthUser,
} from "@/lib/auth/token";

function configuredCredentials(): AuthCredential[] {
  const env = getEnv();
  return [
    { id: "ops", role: "ops", email: env.AUTH_OPS_EMAIL, password: env.AUTH_OPS_PASSWORD },
    { id: "monitor", role: "monitor", email: env.AUTH_MONITOR_EMAIL, password: env.AUTH_MONITOR_PASSWORD },
  ];
}

export function authenticateLogin(email: string, password: string): AuthUser | null {
  const env = getEnv();
  return authenticateCredentials(email, password, configuredCredentials(), env.AUTH_SECRET);
}

export function getRequestSession(request: NextRequest): AuthUser | null {
  return verifySessionToken(request.cookies.get(AUTH_COOKIE_NAME)?.value, getEnv().AUTH_SECRET);
}

export async function getCurrentSession(): Promise<AuthUser | null> {
  const cookieStore = await cookies();
  return verifySessionToken(cookieStore.get(AUTH_COOKIE_NAME)?.value, getEnv().AUTH_SECRET);
}

export async function requirePageRole(
  roles: readonly AuthRole[],
  returnTo: "/ops" | "/monitor",
): Promise<AuthUser> {
  const session = await getCurrentSession();
  if (!session) redirect(`/login?next=${encodeURIComponent(returnTo)}`);
  if (!roles.includes(session.role)) redirect(homeForRole(session.role));
  return session;
}

export function requireRequestRole(request: NextRequest, roles: readonly AuthRole[]): NextResponse | null {
  const session = getRequestSession(request);
  if (!session) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!roles.includes(session.role)) return NextResponse.json({ error: "Insufficient permissions" }, { status: 403 });
  return null;
}

export function attachSessionCookie(response: NextResponse, user: AuthUser): void {
  const env = getEnv();
  response.cookies.set(
    AUTH_COOKIE_NAME,
    createSessionToken(user, env.AUTH_SECRET, env.AUTH_SESSION_TTL_SECONDS),
    {
      httpOnly: true,
      maxAge: env.AUTH_SESSION_TTL_SECONDS,
      path: "/",
      sameSite: "lax",
      secure: env.NODE_ENV === "production",
      priority: "high",
    },
  );
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(AUTH_COOKIE_NAME, "", {
    httpOnly: true,
    maxAge: 0,
    path: "/",
    sameSite: "lax",
    secure: getEnv().NODE_ENV === "production",
  });
}
