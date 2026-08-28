import { desc, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { mailboxAccounts } from "@/lib/db/schema";
import { getEnv } from "@/lib/env";
import { decryptSecret, encryptSecret } from "@/lib/security/crypto";
import { createGoogleOAuthClient } from "./oauth";

export async function saveGoogleMailboxConnection(email: string, refreshToken: string) {
  const normalizedEmail = email.trim().toLowerCase();
  const encryptedRefreshToken = encryptSecret(refreshToken);
  const now = new Date();

  const [account] = await getDb()
    .insert(mailboxAccounts)
    .values({
      email: normalizedEmail,
      encryptedRefreshToken,
    })
    .onConflictDoUpdate({
      target: mailboxAccounts.email,
      set: {
        encryptedRefreshToken,
        updatedAt: now,
      },
    })
    .returning({ id: mailboxAccounts.id, email: mailboxAccounts.email });

  if (!account) {
    throw new Error("Google mailbox connection could not be saved");
  }

  return account;
}

export async function getAuthorizedGoogleClient() {
  const env = getEnv();

  // Temporary local bootstrap fallback. OAuth callback persistence is preferred.
  if (env.GOOGLE_REFRESH_TOKEN) {
    return {
      email: env.GOOGLE_MAILBOX_ADDRESS || null,
      client: createGoogleOAuthClient(env.GOOGLE_REFRESH_TOKEN),
    };
  }

  const database = getDb();
  const expectedEmail = env.GOOGLE_MAILBOX_ADDRESS?.trim().toLowerCase();
  const [account] = expectedEmail
    ? await database
        .select()
        .from(mailboxAccounts)
        .where(eq(mailboxAccounts.email, expectedEmail))
        .limit(1)
    : await database
        .select()
        .from(mailboxAccounts)
        .orderBy(desc(mailboxAccounts.updatedAt))
        .limit(1);

  if (!account?.encryptedRefreshToken) {
    throw new Error("Google mailbox is not connected. Open /api/google/connect first.");
  }

  return {
    email: account.email,
    client: createGoogleOAuthClient(decryptSecret(account.encryptedRefreshToken)),
  };
}
