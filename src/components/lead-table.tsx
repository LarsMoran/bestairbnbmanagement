"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { AppointmentScheduler } from "@/components/appointment-scheduler";
import { LeadLifecycleControl } from "@/components/lead-lifecycle-control";
import { ProposalReview } from "@/components/proposal-review";
import type { OperationsLead } from "@/services/operations-dashboard";

type LeadTableProps = {
  leads: OperationsLead[];
  showSync?: boolean;
  readOnly?: boolean;
};

function titleCase(value: string): string {
  return value.replace(/_/g, " ").replace(/^./, (character) => character.toUpperCase());
}

function formatTimestamp(value: string | null): string {
  if (!value) return "No timestamp";
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(value));
}

export function LeadTable({ leads, showSync = true, readOnly = false }: LeadTableProps) {
  const router = useRouter();
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  async function syncGmail() {
    setSyncing(true);
    setSyncMessage(null);

    try {
      const response = await fetch("/api/jobs/gmail-sync", { method: "POST" });
      const result = (await response.json()) as {
        error?: string;
        reason?: string;
        status?: string;
        processed?: number;
        analyzed?: number;
        zoneMatched?: number;
        outsideZone?: number;
        drafted?: number;
        proposalSkipped?: number;
        duplicates?: number;
        failed?: number;
      };

      if (!response.ok) throw new Error(result.error ?? "Gmail sync failed");
      setSyncMessage(
        result.status === "skipped"
          ? (result.reason ?? "Required integration is not configured.")
          : `Imported ${result.processed ?? 0}; analyzed ${result.analyzed ?? 0}; drafts synced ${result.drafted ?? 0}; zones matched ${result.zoneMatched ?? 0}; outside area ${result.outsideZone ?? 0}; failed ${result.failed ?? 0}.`,
      );
      router.refresh();
    } catch (error) {
      setSyncMessage(error instanceof Error ? error.message : "Gmail sync failed");
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
        <div>
          <h2 className="font-semibold">Recent leads</h2>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {syncMessage ?? "Live data from PostgreSQL; newest activity is shown first."}
          </p>
        </div>
        {showSync ? (
          <button
            type="button"
            disabled={syncing}
            onClick={syncGmail}
            className="rounded-lg bg-[var(--brand)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--brand-strong)] disabled:cursor-wait disabled:opacity-60"
          >
            {syncing ? "Syncing…" : "Sync Gmail"}
          </button>
        ) : null}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-[var(--surface-muted)] text-xs uppercase tracking-wide text-[var(--muted)]">
            <tr>
              <th className="px-5 py-3">Contact</th>
              <th className="px-5 py-3">Property</th>
              <th className="px-5 py-3">Zone</th>
              <th className="px-5 py-3">Lifecycle</th>
              <th className="px-5 py-3">Processing</th>
              <th className="px-5 py-3">Activity</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {leads.map((lead) => (
              <tr key={lead.id} className="hover:bg-[var(--surface-muted)]/60">
                <td className="px-5 py-4">
                  <p className="font-medium">{lead.contactName ?? lead.contactEmail ?? "Unknown sender"}</p>
                  <p className="mt-1 max-w-64 truncate text-xs text-[var(--muted)]">
                    {lead.latestSubject ?? lead.contactEmail ?? "No subject"}
                  </p>
                </td>
                <td className="px-5 py-4">
                  <p>{lead.propertyAddress ?? "Pending analysis"}</p>
                  {lead.crossReferences.length > 0 ? (
                    <details className="mt-2 max-w-64 text-xs text-[var(--muted)]">
                      <summary className="cursor-pointer font-medium text-[var(--brand)]">
                        {lead.crossReferences.length} related lead
                        {lead.crossReferences.length === 1 ? "" : "s"}
                      </summary>
                      <ul className="mt-2 space-y-2">
                        {lead.crossReferences.map((reference) => (
                          <li key={reference.leadId}>
                            <p>{reference.propertyAddress ?? reference.contactEmail ?? "Unknown lead"}</p>
                            <p>Matched by {reference.matchedBy.join(", ")}</p>
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </td>
                <td className="px-5 py-4 text-[var(--muted)]">{lead.zoneName ?? "Unassigned"}</td>
                <td className="px-5 py-4">
                  {readOnly ? (
                    <div>
                      <p>{titleCase(lead.status)}</p>
                      {lead.coldReason ? (
                        <p className="mt-1 max-w-44 text-xs text-[var(--muted)]">{titleCase(lead.coldReason)}</p>
                      ) : null}
                    </div>
                  ) : (
                    <LeadLifecycleControl
                      key={`${lead.id}:${lead.status}:${lead.coldReason ?? ""}`}
                      leadId={lead.id}
                      status={lead.status}
                      coldReason={lead.coldReason}
                    />
                  )}
                </td>
                <td className="px-5 py-4">
                  <p>{lead.proposalStatus ? titleCase(lead.proposalStatus) : titleCase(lead.processingStatus)}</p>
                  {!readOnly ? <ProposalReview proposalId={lead.proposalId} /> : null}
                </td>
                <td className="px-5 py-4 text-[var(--muted)]">
                  <p>{formatTimestamp(lead.lastMessageAt)}</p>
                  <p className="mt-1 text-xs">{lead.messageCount} message{lead.messageCount === 1 ? "" : "s"}</p>
                  {readOnly ? (
                    lead.appointmentStartsAt ? (
                      <p className="mt-2 text-xs">Appointment: {formatTimestamp(lead.appointmentStartsAt)}</p>
                    ) : null
                  ) : (
                    <AppointmentScheduler
                      leadId={lead.id}
                      status={lead.status}
                      contactEmail={lead.contactEmail}
                      zoneName={lead.zoneName}
                      existingStartsAt={lead.appointmentStartsAt}
                      existingSummary={lead.appointmentSummary}
                    />
                  )}
                </td>
              </tr>
            ))}
            {leads.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-5 py-10 text-center text-[var(--muted)]">
                  No leads yet. Run Gmail sync to import Inbox messages.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
