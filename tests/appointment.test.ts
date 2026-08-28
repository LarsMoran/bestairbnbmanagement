import { describe, expect, it } from "vitest";
import {
  calendarEventIdForLead,
  isValidTimeZone,
  normalizeAppointmentSchedule,
} from "@/domain/appointment";

describe("appointment scheduling", () => {
  it("builds a deterministic Google-safe event id", () => {
    const eventId = calendarEventIdForLead("faeb129e-ca7e-4991-9dc1-616e0b67c8d9");

    expect(eventId).toBe("bamfaeb129eca7e49919dc1616e0b67c8d9");
    expect(eventId).toMatch(/^[a-v0-9]+$/);
  });

  it("normalizes a future appointment and calculates its end", () => {
    const schedule = normalizeAppointmentSchedule(
      {
        startsAt: "2026-08-28T10:00:00.000Z",
        durationMinutes: 45,
        timeZone: "Europe/Moscow",
        summary: "Initial call\r\nwith owner",
      },
      new Date("2026-08-27T10:00:00.000Z"),
    );

    expect(schedule.endsAt.toISOString()).toBe("2026-08-28T10:45:00.000Z");
    expect(schedule.summary).toBe("Initial call with owner");
  });

  it("rejects past appointments and invalid time zones", () => {
    expect(() =>
      normalizeAppointmentSchedule(
        { startsAt: "2026-08-26T10:00:00.000Z", durationMinutes: 30, timeZone: "UTC" },
        new Date("2026-08-27T10:00:00.000Z"),
      ),
    ).toThrow("future");
    expect(isValidTimeZone("Not/AZone")).toBe(false);
  });
});
