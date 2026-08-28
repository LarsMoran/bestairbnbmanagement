import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import { getEnv } from "@/lib/env";
import * as schema from "./schema";

type Database = PostgresJsDatabase<typeof schema>;

const globalForDb = globalThis as unknown as {
  sqlClient?: Sql;
  db?: Database;
};

export function getDb(): Database {
  const env = getEnv();

  if (!env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not configured");
  }

  if (!globalForDb.sqlClient) {
    globalForDb.sqlClient = postgres(env.DATABASE_URL, {
      max: env.NODE_ENV === "production" ? 10 : 1,
      prepare: false,
    });
  }

  if (!globalForDb.db) {
    globalForDb.db = drizzle(globalForDb.sqlClient, { schema });
  }

  return globalForDb.db;
}
