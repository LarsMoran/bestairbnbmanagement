import "server-only";

import { and, eq } from "drizzle-orm";
import { assertLeadTransition, type LeadStatus } from "@/domain/lead";
import { OUTSIDE_SERVICE_AREA_REASON } from "@/domain/zone-matching";
import { getDb } from "@/lib/db/client";
import { auditEvents, calendarEventLinks, leads } from "@/lib/db/schema";

export const MANUAL_COLD_REASON = "manually_closed";

export class LeadNotFoundError extends Error {
  constructor() {
    super("Lead not found");
    this.name = "LeadNotFoundError";
  }
}

export class LeadLifecycleConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LeadLifecycleConflictError";
  }
}

export type LeadLifecycleUpdate = {
  id: string;
  status: LeadStatus;
  coldReason: string | null;
};

function normalizeColdReason(value: string | null | undefined): string {
  return value?.trim() || MANUAL_COLD_REASON;
}

export async function updateLeadLifecycle(
  leadId: string,
  targetStatus: LeadStatus,
  coldReason?: string | null,
): Promise<LeadLifecycleUpdate> {
  const database = getDb();

  return database.transaction(async (tx) => {
    const [current] = await tx
      .select({
        id: leads.id,
        status: leads.status,
        coldReason: leads.coldReason,
      })
      .from(leads)
      .where(eq(leads.id, leadId))
      .limit(1);

    if (!current) throw new LeadNotFoundError();

    if (current.coldReason === OUTSIDE_SERVICE_AREA_REASON && targetStatus !== "cold") {
      throw new LeadLifecycleConflictError(
        "This lead is outside the service area. Add zone coverage before reopening it.",
      );
    }

    if (targetStatus === "scheduled" && current.status !== "scheduled") {
      const [appointment] = await tx
        .select({ id: calendarEventLinks.id })
        .from(calendarEventLinks)
        .where(eq(calendarEventLinks.leadId, leadId))
        .limit(1);
      if (!appointment) {
        throw new LeadLifecycleConflictError("Create a Calendar appointment before marking this lead scheduled.");
      }
    }

    try {
      assertLeadTransition(current.status, targetStatus);
    } catch {
      throw new LeadLifecycleConflictError(
        `Lifecycle cannot move from ${current.status} to ${targetStatus}.`,
      );
    }

    const nextColdReason =
      targetStatus === "cold"
        ? current.coldReason === OUTSIDE_SERVICE_AREA_REASON
          ? OUTSIDE_SERVICE_AREA_REASON
          : normalizeColdReason(coldReason)
        : null;

    if (current.status === targetStatus && current.coldReason === nextColdReason) {
      return current;
    }

    const [updated] = await tx
      .update(leads)
      .set({
        status: targetStatus,
        coldReason: nextColdReason,
        updatedAt: new Date(),
      })
      .where(and(eq(leads.id, leadId), eq(leads.status, current.status)))
      .returning({
        id: leads.id,
        status: leads.status,
        coldReason: leads.coldReason,
      });

    if (!updated) {
      throw new LeadLifecycleConflictError("The lead changed while you were editing it. Refresh and retry.");
    }

    await tx.insert(auditEvents).values({
      leadId,
      actor: "operator",
      action: "lead.lifecycle_changed",
      metadata: {
        from: current.status,
        to: updated.status,
        coldReason: updated.coldReason,
      },
    });

    return updated;
  });
}
