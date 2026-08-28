import { defineConfig } from "drizzle-kit";
import { getEnv } from "./src/lib/env";

const env = getEnv();

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/lib/db/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: env.DATABASE_URL,
  },
  strict: true,
  verbose: true,
});
