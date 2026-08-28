import { randomBytes, timingSafeEqual } from "node:crypto";
import { google } from "googleapis";
import { getEnv } from "@/lib/env";

export const GOOGLE_OAUTH_STATE_COOKIE = "google_oauth_state";

export const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.compose",
  "https://www.googleapis.com/auth/calendar.events",
] as const;

export function createGoogleOAuthClient(refreshToken?: string) {
  const env = getEnv();

  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REDIRECT_URI) {
    throw new Error("Google OAuth is not configured");
  }

  const client = new google.auth.OAuth2(
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_SECRET,
    env.GOOGLE_REDIRECT_URI,
  );

  if (refreshToken) {
    client.setCredentials({ refresh_token: refreshToken });
  }

  return client;
}

export function createGoogleOAuthState(): string {
  return randomBytes(32).toString("base64url");
}

export function isValidGoogleOAuthState(expected?: string, actual?: string): boolean {
  if (!expected || !actual) return false;

  const expectedBuffer = Buffer.from(expected);
  const actualBuffer = Buffer.from(actual);

  return (
    expectedBuffer.length === actualBuffer.length &&
    timingSafeEqual(expectedBuffer, actualBuffer)
  );
}

export function getGoogleAuthorizationUrl(state: string): string {
  const env = getEnv();

  return createGoogleOAuthClient().generateAuthUrl({
    access_type: "offline",
    include_granted_scopes: true,
    login_hint: env.GOOGLE_MAILBOX_ADDRESS || undefined,
    prompt: "consent",
    scope: [...GOOGLE_SCOPES],
    state,
  });
}
