import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRequestRole } from "@/lib/auth/session";
import { isSameOriginRequest } from "@/lib/security/request";
import {
  editAndSyncProposal,
  getProposalForReview,
  ProposalNotFoundError,
} from "@/services/proposal-generation.server";

const paramsSchema = z.object({ proposalId: z.uuid() });
const editSchema = z.object({
  subject: z.string().trim().min(1).max(160),
  textBody: z.string().trim().min(1).max(30_000),
});

function rejectForeignOrigin(request: NextRequest) {
  return !isSameOriginRequest(request)
    ? NextResponse.json({ error: "Forbidden origin" }, { status: 403 })
    : null;
}

function proposalError(error: unknown) {
  if (error instanceof ProposalNotFoundError) {
    return NextResponse.json({ error: error.message }, { status: 404 });
  }

  return NextResponse.json(
    { error: error instanceof Error ? error.message : "Proposal operation failed" },
    { status: 500 },
  );
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ proposalId: string }> },
) {
  const authError = requireRequestRole(request, ["ops", "monitor"]);
  if (authError) return authError;

  const originError = rejectForeignOrigin(request);
  if (originError) return originError;

  const parsedParams = paramsSchema.safeParse(await context.params);
  if (!parsedParams.success) {
    return NextResponse.json({ error: "Invalid proposal id" }, { status: 400 });
  }

  try {
    return NextResponse.json({ proposal: await getProposalForReview(parsedParams.data.proposalId) });
  } catch (error) {
    return proposalError(error);
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ proposalId: string }> },
) {
  const authError = requireRequestRole(request, ["ops"]);
  if (authError) return authError;

  const originError = rejectForeignOrigin(request);
  if (originError) return originError;

  const parsedParams = paramsSchema.safeParse(await context.params);
  if (!parsedParams.success) {
    return NextResponse.json({ error: "Invalid proposal id" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON" }, { status: 400 });
  }

  const parsedBody = editSchema.safeParse(body);
  if (!parsedBody.success) {
    return NextResponse.json(
      { error: "Invalid proposal update", details: z.flattenError(parsedBody.error).fieldErrors },
      { status: 400 },
    );
  }

  try {
    const proposal = await editAndSyncProposal(parsedParams.data.proposalId, parsedBody.data);
    return NextResponse.json({ proposal });
  } catch (error) {
    return proposalError(error);
  }
}
