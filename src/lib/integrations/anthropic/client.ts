import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { getEnv, type AppEnv } from "@/lib/env";

export const extractedLeadSchema = z.object({
  contactName: z.string().nullable().describe("Name of the person making the enquiry"),
  contactEmail: z.string().nullable().describe("Email address found in the source email"),
  contactPhone: z.string().nullable().describe("Phone number exactly as provided"),
  propertyAddress: z.string().nullable().describe("Complete property address as written"),
  postalCode: z.string().nullable().describe("Postal or ZIP code"),
  propertyType: z.string().nullable().describe("Property type, for example apartment or house"),
  bedrooms: z.number().int().nonnegative().nullable().describe("Number of bedrooms"),
  notes: z.array(z.string().max(300)).max(12).describe("Other relevant facts about the enquiry"),
  missingFields: z.array(z.enum([
    "contactName",
    "contactEmail",
    "contactPhone",
    "propertyAddress",
    "postalCode",
    "propertyType",
    "bedrooms",
  ])).max(7).describe("Important lead fields absent from the source email"),
  confidence: z.number().min(0).max(1).describe("Overall extraction confidence"),
});

export type ExtractedLead = z.infer<typeof extractedLeadSchema>;

type AIEnvironment = Pick<
  AppEnv,
  | "AI_PROVIDER"
  | "APP_URL"
  | "OPENROUTER_API_KEY"
  | "OPENROUTER_BASE_URL"
  | "OPENROUTER_MODEL"
  | "ANTHROPIC_API_KEY"
  | "ANTHROPIC_MODEL"
>;

export type AIProviderConfiguration = {
  provider: "openrouter" | "anthropic";
  apiKey: string;
  baseURL?: string;
  model: string;
  defaultHeaders?: Record<string, string>;
};

export function resolveAIConfiguration(env: AIEnvironment): AIProviderConfiguration {
  if (env.AI_PROVIDER === "openrouter") {
    if (!env.OPENROUTER_API_KEY) {
      throw new Error("OPENROUTER_API_KEY is not configured");
    }

    return {
      provider: "openrouter",
      apiKey: env.OPENROUTER_API_KEY,
      baseURL: env.OPENROUTER_BASE_URL,
      model: env.OPENROUTER_MODEL,
      defaultHeaders: {
        "HTTP-Referer": env.APP_URL,
        "X-OpenRouter-Title": "Best Airbnb Management",
      },
    };
  }

  if (!env.ANTHROPIC_API_KEY) {
    throw new Error("ANTHROPIC_API_KEY is not configured");
  }

  return {
    provider: "anthropic",
    apiKey: env.ANTHROPIC_API_KEY,
    model: env.ANTHROPIC_MODEL,
  };
}

export function getAIClient() {
  const configuration = resolveAIConfiguration(getEnv());
  const client = new Anthropic({
    apiKey: configuration.apiKey,
    baseURL: configuration.baseURL,
    defaultHeaders: configuration.defaultHeaders,
    maxRetries: 0,
    timeout: 60_000,
  });

  return { client, configuration };
}
