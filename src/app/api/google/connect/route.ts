import { NextRequest, NextResponse } from "next/server";
import { requireRequestRole } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";
import {
  createGoogleOAuthState,
  getGoogleAuthorizationUrl,
  GOOGLE_OAUTH_STATE_COOKIE,
} from "@/lib/integrations/google/oauth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(request: NextRequest) {
  const authError = requireRequestRole(request, ["ops"]);
  if (authError) return authError;

  try {
    const env = getEnv();
    const state = createGoogleOAuthState();
    const response = NextResponse.redirect(getGoogleAuthorizationUrl(state));

    response.cookies.set(GOOGLE_OAUTH_STATE_COOKIE, state, {
      httpOnly: true,
      maxAge: 10 * 60,
      path: "/",
      sameSite: "lax",
      secure: env.NODE_ENV === "production",
    });

    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Google OAuth is not configured";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
