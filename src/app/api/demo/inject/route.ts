import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { demoScenarios } from "@/domain/demo-fixtures";
import { requireRequestRole } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";
import { isSameOriginRequest } from "@/lib/security/request";
import { injectDemoLead } from "@/services/demo-injection";

const requestSchema = z.object({
  scenario: z.enum(demoScenarios).default("in-zone"),
  fixtureId: z.string().trim().min(1).max(80).regex(/^[a-zA-Z0-9_-]+$/),
  delivery: z.enum(["local", "gmail"]).default("local"),
});

export async function POST(request: NextRequest) {
  const authError = requireRequestRole(request, ["ops"]);
  if (authError) return authError;

  if (!getEnv().DEMO_MODE) {
    return NextResponse.json({ error: "Demo injection is disabled" }, { status: 404 });
  }

  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Forbidden origin" }, { status: 403 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON" }, { status: 400 });
  }

  const parsed = requestSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid demo fixture", details: z.flattenError(parsed.error).fieldErrors },
      { status: 400 },
    );
  }

  try {
    return NextResponse.json(await injectDemoLead(parsed.data));
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Demo fixture injection failed" },
      { status: 500 },
    );
  }
}
