import * as nextEnvNamespace from "@next/env";
import { z } from "zod";

const optionalUrl = z.string().url().optional().or(z.literal(""));

// @next/env is CommonJS. Native Node ESM exposes it under `default`, while
// tools such as drizzle-kit can unwrap that default while bundling their config.
// Normalize both module shapes so every non-Next entry point loads .env files.
type NextEnvModule = typeof import("@next/env");
const nextEnv =
  (nextEnvNamespace as NextEnvModule & { default?: NextEnvModule }).default ?? nextEnvNamespace;

// Next.js loads .env files for the web runtime automatically. The explicit call
// keeps worker, seed, tests, and other Node entry points on the same load order.
nextEnv.loadEnvConfig(process.cwd());

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]),
  APP_URL: z.string().url(),
  APP_ENCRYPTION_KEY: z.string().optional(),
  CRON_SECRET: z.string().optional(),
  DEMO_MODE: z.enum(["true", "false"]).transform((value) => value === "true"),
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must contain at least 32 characters"),
  AUTH_SESSION_TTL_SECONDS: z.coerce.number().int().min(300).max(7 * 24 * 60 * 60).default(28_800),
  AUTH_OPS_EMAIL: z.string().email(),
  AUTH_OPS_PASSWORD: z.string().min(12),
  AUTH_MONITOR_EMAIL: z.string().email(),
  AUTH_MONITOR_PASSWORD: z.string().min(12),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_REDIRECT_URI: optionalUrl,
  GOOGLE_REFRESH_TOKEN: z.string().optional(),
  GOOGLE_MAILBOX_ADDRESS: z.string().email().optional().or(z.literal("")),
  AI_PROVIDER: z.enum(["openrouter", "anthropic"]).default("openrouter"),
  OPENROUTER_API_KEY: z.string().optional(),
  OPENROUTER_BASE_URL: z.string().url().default("https://openrouter.ai/api"),
  OPENROUTER_MODEL: z.string().min(1).default("openrouter/free"),
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().min(1, "ANTHROPIC_MODEL is required"),
  GMAIL_SYNC_INTERVAL_MS: z.coerce.number().int().min(10_000),
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | undefined;

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    const result = envSchema.safeParse(process.env);

    if (!result.success) {
      const details = result.error.issues
        .map((issue) => `${issue.path.join(".") || "environment"}: ${issue.message}`)
        .join("; ");
      throw new Error(`Invalid environment configuration: ${details}`);
    }

    cachedEnv = result.data;
  }

  return cachedEnv;
}

export function integrationReadiness() {
  const env = getEnv();

  return {
    database: Boolean(env.DATABASE_URL),
    google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GOOGLE_REDIRECT_URI),
    ai: env.AI_PROVIDER === "openrouter" ? Boolean(env.OPENROUTER_API_KEY) : Boolean(env.ANTHROPIC_API_KEY),
    aiProvider: env.AI_PROVIDER,
  };
}
