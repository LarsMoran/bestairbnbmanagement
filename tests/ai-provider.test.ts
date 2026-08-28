import { describe, expect, it } from "vitest";
import { resolveAIConfiguration } from "@/lib/integrations/anthropic/client";

const baseEnvironment = {
  APP_URL: "http://localhost:3000",
  OPENROUTER_API_KEY: "openrouter-test-key",
  OPENROUTER_BASE_URL: "https://openrouter.ai/api",
  OPENROUTER_MODEL: "openrouter/free",
  ANTHROPIC_API_KEY: "anthropic-test-key",
  ANTHROPIC_MODEL: "claude-haiku-4-5",
} as const;

describe("AI provider configuration", () => {
  it("routes the Anthropic SDK through OpenRouter by default", () => {
    expect(resolveAIConfiguration({ ...baseEnvironment, AI_PROVIDER: "openrouter" })).toMatchObject({
      provider: "openrouter",
      apiKey: "openrouter-test-key",
      baseURL: "https://openrouter.ai/api",
      model: "openrouter/free",
    });
  });

  it("switches to the native Anthropic endpoint for the demo", () => {
    expect(resolveAIConfiguration({ ...baseEnvironment, AI_PROVIDER: "anthropic" })).toEqual({
      provider: "anthropic",
      apiKey: "anthropic-test-key",
      model: "claude-haiku-4-5",
    });
  });

  it("requires the selected provider key", () => {
    expect(() =>
      resolveAIConfiguration({ ...baseEnvironment, AI_PROVIDER: "openrouter", OPENROUTER_API_KEY: undefined }),
    ).toThrow("OPENROUTER_API_KEY");
  });
});
