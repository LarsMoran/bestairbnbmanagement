import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRequestRole } from "@/lib/auth/session";
import { isSameOriginRequest } from "@/lib/security/request";
import {
  AppointmentConflictError,
  AppointmentLeadNotFoundError,
  AppointmentValidationError,
  CalendarAuthorizationError,
  CalendarProviderError,
  CalendarServiceDisabledError,
  scheduleLeadAppointment,
} from "@/services/appointment-scheduling";

const paramsSchema = z.object({ leadId: z.uuid() });
const scheduleSchema = z.object({
  startsAt: z.string().min(1).max(100),
  durationMinutes: z.number().int().min(15).max(240),
  timeZone: z.string().trim().min(1).max(100),
  summary: z.string().trim().max(200).nullable().optional(),
});

export async function POST(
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON" }, { status: 400 });
  }

  const parsedBody = scheduleSchema.safeParse(body);
  if (!parsedBody.success) {
    return NextResponse.json(
      { error: "Invalid appointment", details: z.flattenError(parsedBody.error).fieldErrors },
      { status: 400 },
    );
  }

  try {
    return NextResponse.json({ appointment: await scheduleLeadAppointment(parsedParams.data.leadId, parsedBody.data) });
  } catch (error) {
    if (error instanceof AppointmentValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof AppointmentLeadNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof AppointmentConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    if (error instanceof CalendarAuthorizationError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    if (error instanceof CalendarServiceDisabledError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    if (error instanceof CalendarProviderError) {
      return NextResponse.json({ error: error.message }, { status: 502 });
    }

    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Appointment could not be scheduled" },
      { status: 500 },
    );
  }
}
