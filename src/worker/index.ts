import { getEnv } from "@/lib/env";
import { runGmailSync } from "@/services/gmail-sync";

const env = getEnv();

async function tick() {
  try {
    const result = await runGmailSync();
    console.info("gmail-sync", result);
  } catch (error) {
    console.error("gmail-sync failed", error);
  }
}

console.info(`Worker started; Gmail sync interval is ${env.GMAIL_SYNC_INTERVAL_MS}ms`);
void tick();
setInterval(() => void tick(), env.GMAIL_SYNC_INTERVAL_MS);
