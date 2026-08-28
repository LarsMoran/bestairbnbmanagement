import { NextResponse } from "next/server";
import { getEnv, integrationReadiness } from "@/lib/env";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({
    status: "ok",
    environment: getEnv().NODE_ENV,
    integrations: integrationReadiness(),
    timestamp: new Date().toISOString(),
  });
}
