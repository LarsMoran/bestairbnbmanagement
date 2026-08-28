import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getRequestSession } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";
import { isSameOriginRequest } from "@/lib/security/request";
import { runGmailSync } from "@/services/gmail-sync";

function isAuthorized(request: NextRequest): boolean {
  const session = getRequestSession(request);
  if (session?.role === "ops" && isSameOriginRequest(request)) return true;

  const secret = getEnv().CRON_SECRET;
  if (!secret) return false;

  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const expectedBuffer = Buffer.from(secret);
  const suppliedBuffer = Buffer.from(supplied);

  return expectedBuffer.length === suppliedBuffer.length && timingSafeEqual(expectedBuffer, suppliedBuffer);
}

export async function POST(request: NextRequest) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await runGmailSync();
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Gmail sync failed" },
      { status: 500 },
    );
  }
}
