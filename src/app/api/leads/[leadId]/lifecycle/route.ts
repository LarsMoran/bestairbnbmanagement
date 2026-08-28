import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { leadStatuses } from "@/domain/lead";
import { requireRequestRole } from "@/lib/auth/session";
import { isSameOriginRequest } from "@/lib/security/request";
import {
  LeadLifecycleConflictError,
  LeadNotFoundError,
  updateLeadLifecycle,
} from "@/services/lead-lifecycle";

const paramsSchema = z.object({ leadId: z.uuid() });
const bodySchema = z.object({
  status: z.enum(leadStatuses),
  coldReason: z.string().trim().max(500).nullable().optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ leadId: string }> },
) {
  const authError = requireRequestRole(request, ["ops"]);
  if (authError) return authError;

  if (!isSameOriginRequest(request)) {
    return NextResponse.json({ error: "Forbidden origin" }, { status: 403 });
  }

  const parsedParams = paramsSchema.safeParse(await context.params);
  if (!parsedParams.success) {
    return NextResponse.json({ error: "Invalid lead id" }, { status: 400 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON" }, { status: 400 });
  }

  const parsedBody = bodySchema.safeParse(payload);
  if (!parsedBody.success) {
    return NextResponse.json(
      { error: "Invalid lifecycle update", details: z.flattenError(parsedBody.error).fieldErrors },
      { status: 400 },
    );
  }

  try {
    const lead = await updateLeadLifecycle(
      parsedParams.data.leadId,
      parsedBody.data.status,
      parsedBody.data.coldReason,
    );

    return NextResponse.json({ lead });
  } catch (error) {
    if (error instanceof LeadNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }

    if (error instanceof LeadLifecycleConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }

    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Lifecycle update failed" },
      { status: 500 },
    );
  }
}
