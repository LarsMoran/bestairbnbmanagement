import { google } from "googleapis";
import { getAuthorizedGoogleClient } from "./connection";
import { createGoogleOAuthClient } from "./oauth";

export type CalendarAppointmentInput = {
  eventId: string;
  attendeeEmail: string;
  attendeeName: string | null;
  summary: string;
  description: string;
  startsAt: Date;
  endsAt: Date;
  timeZone: string;
};

function eventBody(input: CalendarAppointmentInput, includeId = true) {
  return {
    ...(includeId ? { id: input.eventId } : {}),
    summary: input.summary,
    description: input.description,
    start: { dateTime: input.startsAt.toISOString(), timeZone: input.timeZone },
    end: { dateTime: input.endsAt.toISOString(), timeZone: input.timeZone },
    attendees: [{ email: input.attendeeEmail, displayName: input.attendeeName ?? undefined }],
    reminders: { useDefault: true },
  };
}

export class CalendarGateway {
  private readonly client;

  private constructor(auth: ReturnType<typeof createGoogleOAuthClient>) {
    this.client = google.calendar({ version: "v3", auth });
  }

  static async create() {
    const { client } = await getAuthorizedGoogleClient();
    return new CalendarGateway(client);
  }

  async listUpcomingEvents(days = 14) {
    const timeMin = new Date();
    const timeMax = new Date(timeMin);
    timeMax.setDate(timeMax.getDate() + days);

    const response = await this.client.events.list({
      calendarId: "primary",
      timeMin: timeMin.toISOString(),
      timeMax: timeMax.toISOString(),
      singleEvents: true,
      orderBy: "startTime",
      maxResults: 100,
    });

    return response.data.items ?? [];
  }

  async createAppointment(input: CalendarAppointmentInput) {
    const response = await this.client.events.insert({
      calendarId: "primary",
      sendUpdates: "all",
      requestBody: eventBody(input),
    });

    return response.data;
  }

  async updateAppointment(eventId: string, input: CalendarAppointmentInput) {
    const response = await this.client.events.patch({
      calendarId: "primary",
      eventId,
      sendUpdates: "all",
      requestBody: eventBody(input, false),
    });

    return response.data;
  }
}
