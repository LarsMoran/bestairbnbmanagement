"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { LeadStatus } from "@/domain/lead";

type AppointmentSchedulerProps = {
  leadId: string;
  status: LeadStatus;
  contactEmail: string | null;
  zoneName: string | null;
  existingStartsAt: string | null;
  existingSummary: string | null;
};

function formatAppointment(value: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function AppointmentScheduler({
  leadId,
  status,
  contactEmail,
  zoneName,
  existingStartsAt,
  existingSummary,
}: AppointmentSchedulerProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [startsAt, setStartsAt] = useState("");
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [timeZone, setTimeZone] = useState("UTC");
  const [summary, setSummary] = useState(existingSummary ?? "");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const canSchedule = status !== "cold" && Boolean(contactEmail && zoneName);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const start = new Date(startsAt);
    if (Number.isNaN(start.getTime())) {
      setMessage("Choose a valid appointment time.");
      return;
    }

    setSaving(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/leads/${leadId}/appointment`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          startsAt: start.toISOString(),
          durationMinutes,
          timeZone,
          summary: summary.trim() || null,
        }),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Appointment could not be scheduled");

      setOpen(false);
      setMessage(existingStartsAt ? "Appointment updated" : "Appointment created");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Appointment could not be scheduled");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mt-2">
      {existingStartsAt ? (
        <p className="text-xs text-[var(--muted)]">
          {existingSummary ?? "Initial appointment"}<br />
          {formatAppointment(existingStartsAt)}
        </p>
      ) : null}
      {canSchedule ? (
        <button
          type="button"
          onClick={() => {
            setTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
            setOpen(true);
            setMessage(null);
          }}
          className="mt-1 text-xs font-semibold text-[var(--brand)] underline-offset-2 hover:underline"
        >
          {existingStartsAt ? "Reschedule" : "Schedule appointment"}
        </button>
      ) : null}
      {message ? (
        <p className={`mt-1 max-w-56 text-xs ${message.includes("created") || message.includes("updated") ? "text-emerald-700" : "text-red-700"}`} role="status">
          {message}
        </p>
      ) : null}
      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Schedule initial appointment"
        >
          <form onSubmit={submit} className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-xl font-semibold">
                  {existingStartsAt ? "Reschedule appointment" : "Schedule initial appointment"}
                </h2>
                <p className="mt-1 text-sm text-[var(--muted)]">Invitation recipient: {contactEmail}</p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm hover:bg-[var(--surface-muted)]"
              >
                Close
              </button>
            </div>
            <label className="mt-5 block text-sm font-semibold" htmlFor={`appointment-start-${leadId}`}>
              Date and time
            </label>
            <input
              id={`appointment-start-${leadId}`}
              type="datetime-local"
              required
              value={startsAt}
              onChange={(event) => setStartsAt(event.target.value)}
              className="mt-2 w-full rounded-lg border border-[var(--border)] px-3 py-2"
            />
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-sm font-semibold" htmlFor={`appointment-duration-${leadId}`}>
                  Duration
                </label>
                <select
                  id={`appointment-duration-${leadId}`}
                  value={durationMinutes}
                  onChange={(event) => setDurationMinutes(Number(event.target.value))}
                  className="mt-2 w-full rounded-lg border border-[var(--border)] bg-white px-3 py-2"
                >
                  <option value={30}>30 minutes</option>
                  <option value={45}>45 minutes</option>
                  <option value={60}>60 minutes</option>
                  <option value={90}>90 minutes</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-semibold" htmlFor={`appointment-zone-${leadId}`}>
                  Time zone
                </label>
                <input
                  id={`appointment-zone-${leadId}`}
                  value={timeZone}
                  onChange={(event) => setTimeZone(event.target.value)}
                  className="mt-2 w-full rounded-lg border border-[var(--border)] px-3 py-2"
                />
              </div>
            </div>
            <label className="mt-4 block text-sm font-semibold" htmlFor={`appointment-summary-${leadId}`}>
              Calendar title
            </label>
            <input
              id={`appointment-summary-${leadId}`}
              value={summary}
              maxLength={200}
              onChange={(event) => setSummary(event.target.value)}
              placeholder="Initial property management appointment"
              className="mt-2 w-full rounded-lg border border-[var(--border)] px-3 py-2"
            />
            <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Saving creates or updates the Google Calendar event and emails an invitation to the lead.
            </p>
            {message ? <p className="mt-3 text-sm text-red-700" role="alert">{message}</p> : null}
            <button
              type="submit"
              disabled={saving}
              className="mt-5 rounded-lg bg-[var(--brand)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--brand-strong)] disabled:cursor-wait disabled:opacity-60"
            >
              {saving
                ? "Saving appointment…"
                : existingStartsAt
                  ? "Update and email invitation"
                  : "Create and email invitation"}
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
