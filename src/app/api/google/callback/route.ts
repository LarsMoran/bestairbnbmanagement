import { google } from "googleapis";
import { NextRequest, NextResponse } from "next/server";
import { getRequestSession } from "@/lib/auth/session";
import { homeForRole } from "@/lib/auth/token";
import { getEnv } from "@/lib/env";
import { saveGoogleMailboxConnection } from "@/lib/integrations/google/connection";
import {
  createGoogleOAuthClient,
  GOOGLE_OAUTH_STATE_COOKIE,
  isValidGoogleOAuthState,
} from "@/lib/integrations/google/oauth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function escapeHtml(value: string): string {
  return value.replace(/[&<>'"]/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "'": "&#39;",
      '"': "&quot;",
    };
    return entities[character] ?? character;
  });
}

function callbackPage(title: string, message: string, status = 200) {
  const response = new NextResponse(
    `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)}</title>
    <style>
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f5f7f4; color: #17201b; font-family: Arial, sans-serif; }
      main { width: min(560px, calc(100% - 40px)); padding: 32px; border: 1px solid #dce3dc; border-radius: 18px; background: white; box-shadow: 0 16px 50px rgba(23, 32, 27, 0.08); }
      h1 { margin: 0 0 12px; font-size: 28px; }
      p { margin: 0 0 24px; color: #647067; line-height: 1.6; }
      a { display: inline-block; padding: 10px 16px; border-radius: 9px; background: #215c43; color: white; text-decoration: none; font-weight: 700; }
    </style>
  </head>
  <body>
    <main>
      <h1>${escapeHtml(title)}</h1>
      <p>${escapeHtml(message)}</p>
      <a href="/ops">Return to Operations</a>
    </main>
  </body>
</html>`,
    {
      status,
      headers: { "content-type": "text/html; charset=utf-8" },
    },
  );

  response.cookies.set(GOOGLE_OAUTH_STATE_COOKIE, "", {
    httpOnly: true,
    maxAge: 0,
    path: "/",
    sameSite: "lax",
  });

  return response;
}

export async function GET(request: NextRequest) {
  const session = getRequestSession(request);
  if (!session) {
    return NextResponse.redirect(new URL("/login?next=/ops", request.url));
  }
  if (session.role !== "ops") {
    return NextResponse.redirect(new URL(homeForRole(session.role), request.url));
  }

  const oauthError = request.nextUrl.searchParams.get("error");
  if (oauthError) {
    return callbackPage("Google authorization cancelled", "Google did not grant mailbox access.", 400);
  }

  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state") ?? undefined;
  const expectedState = request.cookies.get(GOOGLE_OAUTH_STATE_COOKIE)?.value;

  if (!code || !isValidGoogleOAuthState(expectedState, state)) {
    return callbackPage(
      "Invalid OAuth callback",
      "The authorization request is missing or its security state has expired. Start the connection again.",
      400,
    );
  }

  try {
    const env = getEnv();
    const oauthClient = createGoogleOAuthClient();
    const { tokens } = await oauthClient.getToken(code);

    if (!tokens.refresh_token) {
      return callbackPage(
        "Refresh token was not issued",
        "Revoke the app in your Google Account permissions, then reconnect and approve access again.",
        400,
      );
    }

    oauthClient.setCredentials(tokens);
    const gmail = google.gmail({ version: "v1", auth: oauthClient });
    const profile = await gmail.users.getProfile({ userId: "me" });
    const mailboxAddress = profile.data.emailAddress?.trim().toLowerCase();

    if (!mailboxAddress) {
      throw new Error("Google did not return the mailbox address");
    }

    const expectedMailbox = env.GOOGLE_MAILBOX_ADDRESS?.trim().toLowerCase();
    if (expectedMailbox && mailboxAddress !== expectedMailbox) {
      return callbackPage(
        "Wrong Google account",
        `Expected ${expectedMailbox}, but Google authorized ${mailboxAddress}. Start again with the configured mailbox.`,
        403,
      );
    }

    await saveGoogleMailboxConnection(mailboxAddress, tokens.refresh_token);

    return callbackPage(
      "Google mailbox connected",
      `${mailboxAddress} is connected. Its refresh token is encrypted and stored in PostgreSQL; it is not exposed in the browser or logs.`,
    );
  } catch (error) {
    console.error(
      "Google OAuth callback failed:",
      error instanceof Error ? error.message : "Unknown error",
    );
    return callbackPage(
      "Google connection failed",
      "Check the database, encryption key, OAuth credentials, redirect URI, and enabled Google APIs, then try again.",
      500,
    );
  }
}
