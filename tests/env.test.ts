import { describe, expect, it } from "vitest";
import { getEnv } from "@/lib/env";

describe("environment configuration", () => {
  it("loads required values from the root .env file", () => {
    const env = getEnv();

    expect(env.APP_URL).toBe(process.env.APP_URL);
    expect(env.DATABASE_URL).toBe(process.env.DATABASE_URL);
    expect(["openrouter", "anthropic"]).toContain(env.AI_PROVIDER);
    expect(env.OPENROUTER_MODEL).toBeTruthy();
    expect(env.ANTHROPIC_MODEL).toBe(process.env.ANTHROPIC_MODEL);
    expect(env.GMAIL_SYNC_INTERVAL_MS).toBe(Number(process.env.GMAIL_SYNC_INTERVAL_MS));
    expect(env.DEMO_MODE).toBe(process.env.DEMO_MODE === "true");
  });
});
