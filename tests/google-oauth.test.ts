import { describe, expect, it } from "vitest";
import {
  createGoogleOAuthState,
  isValidGoogleOAuthState,
} from "@/lib/integrations/google/oauth";

describe("Google OAuth state", () => {
  it("creates unique, high-entropy values", () => {
    const first = createGoogleOAuthState();
    const second = createGoogleOAuthState();

    expect(first).not.toBe(second);
    expect(first.length).toBeGreaterThanOrEqual(40);
  });

  it("accepts only the exact state value", () => {
    const state = createGoogleOAuthState();

    expect(isValidGoogleOAuthState(state, state)).toBe(true);
    expect(isValidGoogleOAuthState(state, `${state}x`)).toBe(false);
    expect(isValidGoogleOAuthState(state, undefined)).toBe(false);
  });
});
