"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { canTransitionLead, leadStatuses, type LeadStatus } from "@/domain/lead";
import { OUTSIDE_SERVICE_AREA_REASON } from "@/domain/zone-matching";

type LeadLifecycleControlProps = {
  leadId: string;
  status: LeadStatus;
  coldReason: string | null;
};

function titleCase(value: string): string {
  return value.replace(/_/g, " ").replace(/^./, (character) => character.toUpperCase());
}

export function LeadLifecycleControl({ leadId, status, coldReason }: LeadLifecycleControlProps) {
  const router = useRouter();
  const [selectedStatus, setSelectedStatus] = useState<LeadStatus>(status);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const outsideServiceArea = coldReason === OUTSIDE_SERVICE_AREA_REASON;

  async function saveLifecycle() {
    setSaving(true);
    setMessage(null);

    try {
      const response = await fetch(`/api/leads/${leadId}/lifecycle`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          status: selectedStatus,
          coldReason: selectedStatus === "cold" ? reason : null,
        }),
      });
      const result = (await response.json()) as { error?: string };

      if (!response.ok) throw new Error(result.error ?? "Lifecycle update failed");

      setMessage("Saved");
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Lifecycle update failed");
    } finally {
      setSaving(false);
    }
  }

  if (outsideServiceArea) {
    return (
      <div>
        <p>Cold</p>
        <p className="mt-1 max-w-44 text-xs text-[var(--muted)]">Outside service area</p>
      </div>
    );
  }

  return (
    <div className="min-w-44">
      <div className="flex items-center gap-2">
        <select
          aria-label="Lifecycle status"
          value={selectedStatus}
          disabled={saving}
          onChange={(event) => {
            setSelectedStatus(event.target.value as LeadStatus);
            setMessage(null);
          }}
          className="min-w-28 rounded-lg border border-[var(--border)] bg-white px-2 py-1.5 text-sm disabled:opacity-60"
        >
          {leadStatuses.map((candidate) => (
            <option
              key={candidate}
              value={candidate}
              disabled={!canTransitionLead(status, candidate) || (candidate === "scheduled" && status !== "scheduled")}
            >
              {titleCase(candidate)}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={saving || selectedStatus === status}
          onClick={saveLifecycle}
          className="rounded-lg border border-[var(--brand)] px-2.5 py-1.5 text-xs font-semibold text-[var(--brand)] hover:bg-[var(--surface-muted)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {saving ? "Saving…" : "Apply"}
        </button>
      </div>
      {selectedStatus === "cold" && status !== "cold" ? (
        <input
          value={reason}
          maxLength={500}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Cold reason (optional)"
          className="mt-2 w-full rounded-lg border border-[var(--border)] px-2 py-1.5 text-xs"
        />
      ) : null}
      {message ? (
        <p className={`mt-1 text-xs ${message === "Saved" ? "text-emerald-700" : "text-red-700"}`} role="status">
          {message}
        </p>
      ) : coldReason ? (
        <p className="mt-1 max-w-44 text-xs text-[var(--muted)]">{titleCase(coldReason)}</p>
      ) : null}
    </div>
  );
}
