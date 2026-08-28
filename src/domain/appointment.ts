export type AppointmentScheduleInput = {
  startsAt: string;
  durationMinutes: number;
  timeZone: string;
  summary?: string | null;
};

export type NormalizedAppointmentSchedule = {
  startsAt: Date;
  endsAt: Date;
  durationMinutes: number;
  timeZone: string;
  summary: string | null;
};

export function calendarEventIdForLead(leadId: string): string {
  return `bam${leadId.replace(/-/g, "").toLowerCase()}`;
}

export function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format();
    return true;
  } catch {
    return false;
  }
}

export function normalizeAppointmentSchedule(
  input: AppointmentScheduleInput,
  now = new Date(),
): NormalizedAppointmentSchedule {
  const startsAt = new Date(input.startsAt);
  if (Number.isNaN(startsAt.getTime())) throw new Error("Appointment start time is invalid");
  if (startsAt.getTime() <= now.getTime()) throw new Error("Appointment must be scheduled in the future");
  if (!Number.isInteger(input.durationMinutes) || input.durationMinutes < 15 || input.durationMinutes > 240) {
    throw new Error("Appointment duration must be between 15 and 240 minutes");
  }

  const timeZone = input.timeZone.trim();
  if (!isValidTimeZone(timeZone)) throw new Error("Appointment time zone is invalid");

  const summary = input.summary?.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200) || null;

  return {
    startsAt,
    endsAt: new Date(startsAt.getTime() + input.durationMinutes * 60_000),
    durationMinutes: input.durationMinutes,
    timeZone,
    summary,
  };
}
