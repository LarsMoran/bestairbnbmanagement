import { createHmac, timingSafeEqual } from "node:crypto";

export const AUTH_COOKIE_NAME = "bam_session";
export const authRoles = ["ops", "monitor"] as const;

export type AuthRole = (typeof authRoles)[number];

export type AuthUser = {
  id: "ops" | "monitor";
  role: AuthRole;
};

export type AuthCredential = AuthUser & {
  email: string;
  password: string;
};

type SessionPayload = AuthUser & {
  version: 1;
  issuedAt: number;
  expiresAt: number;
};

function signature(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

function constantTimeTextEqual(left: string, right: string, secret: string): boolean {
  const leftDigest = createHmac("sha256", secret).update(left).digest();
  const rightDigest = createHmac("sha256", secret).update(right).digest();
  return timingSafeEqual(leftDigest, rightDigest);
}

function isSessionPayload(value: unknown): value is SessionPayload {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<SessionPayload>;

  return (
    candidate.version === 1 &&
    (candidate.id === "ops" || candidate.id === "monitor") &&
    (candidate.role === "ops" || candidate.role === "monitor") &&
    candidate.id === candidate.role &&
    Number.isInteger(candidate.issuedAt) &&
    Number.isInteger(candidate.expiresAt)
  );
}

export function createSessionToken(
  user: AuthUser,
  secret: string,
  ttlSeconds: number,
  now = new Date(),
): string {
  if (secret.length < 32) throw new Error("AUTH_SECRET must contain at least 32 characters");
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < 60) throw new Error("Session TTL is invalid");

  const issuedAt = Math.floor(now.getTime() / 1_000);
  const payload: SessionPayload = {
    version: 1,
    id: user.id,
    role: user.role,
    issuedAt,
    expiresAt: issuedAt + ttlSeconds,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString("base64url");

  return `${encodedPayload}.${signature(encodedPayload, secret)}`;
}

export function verifySessionToken(
  token: string | null | undefined,
  secret: string | null | undefined,
  now = new Date(),
): AuthUser | null {
  if (!token || !secret || secret.length < 32) return null;

  const [encodedPayload, suppliedSignature, extra] = token.split(".");
  if (!encodedPayload || !suppliedSignature || extra) return null;

  const expectedSignature = signature(encodedPayload, secret);
  const supplied = Buffer.from(suppliedSignature);
  const expected = Buffer.from(expectedSignature);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;

  try {
    const payload: unknown = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
    if (!isSessionPayload(payload)) return null;

    const nowSeconds = Math.floor(now.getTime() / 1_000);
    if (payload.expiresAt <= nowSeconds || payload.issuedAt > nowSeconds + 60) return null;

    return { id: payload.id, role: payload.role };
  } catch {
    return null;
  }
}

export function authenticateCredentials(
  email: string,
  password: string,
  credentials: readonly AuthCredential[],
  secret: string,
): AuthUser | null {
  const normalizedEmail = email.trim().toLowerCase();

  for (const credential of credentials) {
    const emailMatches = constantTimeTextEqual(normalizedEmail, credential.email.trim().toLowerCase(), secret);
    const passwordMatches = constantTimeTextEqual(password, credential.password, secret);
    if (emailMatches && passwordMatches) return { id: credential.id, role: credential.role };
  }

  return null;
}

export function homeForRole(role: AuthRole): "/ops" | "/monitor" {
  return role === "ops" ? "/ops" : "/monitor";
}

export function authorizedDestination(requested: string | null | undefined, role: AuthRole): string {
  if (!requested || !requested.startsWith("/") || requested.startsWith("//")) return homeForRole(role);

  const allowed = requested === "/monitor" || requested.startsWith("/monitor?") || requested.startsWith("/monitor/");
  const opsAllowed = requested === "/ops" || requested.startsWith("/ops?") || requested.startsWith("/ops/");

  if (allowed || (role === "ops" && opsAllowed)) return requested;
  return homeForRole(role);
}
