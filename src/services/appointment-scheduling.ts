import "server-only";

import { desc, eq } from "drizzle-orm";
import {
  calendarEventIdForLead,
  normalizeAppointmentSchedule,
  type AppointmentScheduleInput,
} from "@/domain/appointment";
import { assertLeadTransition } from "@/domain/lead";
import { getDb } from "@/lib/db/client";
import { auditEvents, calendarEventLinks, leads, properties } from "@/lib/db/schema";
import {
  CalendarGateway,
  type CalendarAppointmentInput,
} from "@/lib/integrations/google/calendar";

type AppointmentGateway = Pick<CalendarGateway, "createAppointment" | "updateAppointment">;

export class AppointmentLeadNotFoundError extends Error {
  constructor() {
    super("Lead not found");
    this.name = "AppointmentLeadNotFoundError";
  }
}

export class AppointmentConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AppointmentConflictError";
  }
}

export class CalendarAuthorizationError extends Error {
  constructor() {
    super("Google Calendar write access is missing. Reconnect Google, approve Calendar access, and retry.");
    this.name = "CalendarAuthorizationError";
  }
}

export class CalendarServiceDisabledError extends Error {
  constructor() {
    super("Google Calendar API is disabled for this OAuth project. Enable Google Calendar API in Google Cloud Console, wait a few minutes, and retry.");
    this.name = "CalendarServiceDisabledError";
  }
}

export class CalendarProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CalendarProviderError";
  }
}

export class AppointmentValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AppointmentValidationError";
  }
}

function googleStatus(error: unknown): number | null {
  if (!error || typeof error !== "object") return null;
  const candidate = error as { code?: number | string; response?: { status?: number } };
  const status = Number(candidate.code ?? candidate.response?.status);
  return Number.isFinite(status) ? status : null;
}

function googleReason(error: unknown): string | null {
  if (!error || typeof error !== "object") return null;
  const candidate = error as {
    response?: { data?: { error?: { errors?: Array<{ reason?: string }>; details?: Array<{ reason?: string }> } } };
    cause?: { errors?: Array<{ reason?: string }>; details?: Array<{ reason?: string }> };
  };
  const details = candidate.response?.data?.error?.details ?? candidate.cause?.details ?? [];
  return (
    candidate.response?.data?.error?.errors?.[0]?.reason ??
    candidate.cause?.errors?.[0]?.reason ??
    details.find((detail) => detail.reason)?.reason ??
    null
  );
}

function translateGoogleError(error: unknown): never {
  const status = googleStatus(error);
  const reason = googleReason(error);

  if (reason === "accessNotConfigured" || reason === "SERVICE_DISABLED") {
    throw new CalendarServiceDisabledError();
  }
  if (status === 401 || reason === "insufficientPermissions") {
    throw new CalendarAuthorizationError();
  }

  throw new CalendarProviderError(error instanceof Error ? error.message : "Google Calendar request failed");
}

async function writeCalendarEvent(
  gateway: AppointmentGateway,
  existingEventId: string | null,
  input: CalendarAppointmentInput,
) {
  try {
    if (existingEventId) {
      return { event: await gateway.updateAppointment(existingEventId, input), operation: "updated" as const };
    }
    return { event: await gateway.createAppointment(input), operation: "created" as const };
  } catch (error) {
    const status = googleStatus(error);

    if (existingEventId && status === 404) {
      try {
        return { event: await gateway.createAppointment(input), operation: "created" as const };
      } catch (fallbackError) {
        translateGoogleError(fallbackError);
      }
    }
    if (!existingEventId && status === 409) {
      try {
        return { event: await gateway.updateAppointment(input.eventId, input), operation: "updated" as const };
      } catch (fallbackError) {
        translateGoogleError(fallbackError);
      }
    }
    translateGoogleError(error);
  }
}

export async function scheduleLeadAppointment(
  leadId: string,
  rawInput: AppointmentScheduleInput,
  gateway?: AppointmentGateway,
) {
  const database = getDb();
  let schedule;
  try {
    schedule = normalizeAppointmentSchedule(rawInput);
  } catch (error) {
    throw new AppointmentValidationError(error instanceof Error ? error.message : "Appointment is invalid");
  }
  const [lead] = await database
    .select({
      id: leads.id,
      status: leads.status,
      coldReason: leads.coldReason,
      zoneId: leads.zoneId,
      contactName: leads.contactName,
      contactEmail: leads.contactEmail,
      propertyAddress: properties.displayAddress,
    })
    .from(leads)
    .leftJoin(properties, eq(properties.id, leads.propertyId))
    .where(eq(leads.id, leadId))
    .limit(1);

  if (!lead) throw new AppointmentLeadNotFoundError();
  if (!lead.zoneId) throw new AppointmentConflictError("Assign an active service zone before scheduling.");
  if (!lead.contactEmail) throw new AppointmentConflictError("Lead does not have an email address for the invitation.");

  try {
    assertLeadTransition(lead.status, "scheduled");
  } catch {
    throw new AppointmentConflictError(`A ${lead.status} lead cannot be scheduled.`);
  }

  const [existingLink] = await database
    .select()
    .from(calendarEventLinks)
    .where(eq(calendarEventLinks.leadId, leadId))
    .orderBy(desc(calendarEventLinks.createdAt))
    .limit(1);
  const eventId = existingLink?.googleEventId ?? calendarEventIdForLead(leadId);
  const summary =
    schedule.summary ??
    `Initial property management appointment - ${lead.propertyAddress ?? lead.contactName ?? "lead"}`;
  const calendarInput: CalendarAppointmentInput = {
    eventId,
    attendeeEmail: lead.contactEmail,
    attendeeName: lead.contactName,
    summary,
    description: [
      "Initial property management appointment.",
      lead.propertyAddress ? `Property: ${lead.propertyAddress}` : null,
      "Created from Best Airbnb Management Ops.",
    ]
      .filter(Boolean)
      .join("\n"),
    startsAt: schedule.startsAt,
    endsAt: schedule.endsAt,
    timeZone: schedule.timeZone,
  };
  const calendar = gateway ?? (await CalendarGateway.create());
  const written = await writeCalendarEvent(calendar, existingLink?.googleEventId ?? null, calendarInput);
  const googleEventId = written.event.id ?? eventId;
  const now = new Date();

  const result = await database.transaction(async (tx) => {
    const [eventLink] = existingLink
      ? await tx
          .update(calendarEventLinks)
          .set({ googleEventId, startsAt: schedule.startsAt, summary })
          .where(eq(calendarEventLinks.id, existingLink.id))
          .returning()
      : await tx
          .insert(calendarEventLinks)
          .values({ leadId, googleEventId, startsAt: schedule.startsAt, summary })
          .returning();

    if (!eventLink) throw new Error("Calendar event link could not be persisted");

    await tx
      .update(leads)
      .set({ status: "scheduled", coldReason: null, updatedAt: now })
      .where(eq(leads.id, leadId));
    await tx.insert(auditEvents).values({
      leadId,
      actor: "operator",
      action: written.operation === "created" ? "appointment.created" : "appointment.rescheduled",
      metadata: {
        calendarEventLinkId: eventLink.id,
        googleEventId,
        startsAt: schedule.startsAt.toISOString(),
        endsAt: schedule.endsAt.toISOString(),
        durationMinutes: schedule.durationMinutes,
        timeZone: schedule.timeZone,
        attendeeEmail: lead.contactEmail,
      },
    });

    return eventLink;
  });

  return {
    id: result.id,
    googleEventId: result.googleEventId,
    startsAt: result.startsAt.toISOString(),
    summary: result.summary,
    status: "scheduled" as const,
    operation: written.operation,
  };
}
