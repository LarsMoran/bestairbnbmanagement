import { describe, expect, it } from "vitest";
import {
  authenticateCredentials,
  authorizedDestination,
  createSessionToken,
  verifySessionToken,
  type AuthCredential,
} from "@/lib/auth/token";

const secret = "test-secret-with-at-least-thirty-two-characters";
const credentials: AuthCredential[] = [
  { id: "ops", role: "ops", email: "ops@example.com", password: "strong-ops-password" },
  { id: "monitor", role: "monitor", email: "monitor@example.com", password: "strong-monitor-password" },
];
const now = new Date("2026-08-28T10:00:00.000Z");

describe("authentication tokens", () => {
  it("signs and verifies the minimum role session payload", () => {
    const token = createSessionToken({ id: "ops", role: "ops" }, secret, 3_600, now);
    expect(verifySessionToken(token, secret, new Date("2026-08-28T10:30:00.000Z"))).toEqual({
      id: "ops",
      role: "ops",
    });
  });

  it("rejects tampered, expired, and wrongly signed sessions", () => {
    const token = createSessionToken({ id: "monitor", role: "monitor" }, secret, 600, now);
    const [payload, signature] = token.split(".");

    expect(verifySessionToken(`${payload}x.${signature}`, secret, now)).toBeNull();
    expect(verifySessionToken(token, `${secret}-different`, now)).toBeNull();
    expect(verifySessionToken(token, secret, new Date("2026-08-28T10:10:00.000Z"))).toBeNull();
  });
});

describe("role authentication", () => {
  it("matches configured credentials without making email casing significant", () => {
    expect(authenticateCredentials(" OPS@EXAMPLE.COM ", "strong-ops-password", credentials, secret)).toEqual({
      id: "ops",
      role: "ops",
    });
    expect(authenticateCredentials("ops@example.com", "wrong-password", credentials, secret)).toBeNull();
  });

  it("prevents monitor sessions from using an operations return path", () => {
    expect(authorizedDestination("/ops?from=login", "monitor")).toBe("/monitor");
    expect(authorizedDestination("/monitor", "monitor")).toBe("/monitor");
    expect(authorizedDestination("https://evil.example", "ops")).toBe("/ops");
    expect(authorizedDestination("//evil.example", "ops")).toBe("/ops");
  });
});
