import { and, count, desc, eq, gte, lte, sql } from "drizzle-orm";
import {
  findLeadCrossReferences,
  type LeadCrossReferenceReason,
} from "@/domain/lead-cross-reference";
import { getDb } from "@/lib/db/client";
import {
  calendarEventLinks,
  gmailMessages,
  jobs,
  leadMessages,
  leads,
  mailboxAccounts,
  properties,
  proposals,
  zones,
} from "@/lib/db/schema";

export type OperationsLead = {
  id: string;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  propertyId: string | null;
  propertyAddress: string | null;
  zoneName: string | null;
  status: "incoming" | "scheduled" | "warm" | "cold";
  coldReason: string | null;
  processingStatus: "queued" | "parsing" | "analyzed" | "drafted" | "failed";
  messageCount: number;
  lastMessageAt: string | null;
  latestSubject: string | null;
  proposalStatus: "generated" | "synced" | "edited" | "failed" | null;
  proposalId: string | null;
  appointmentStartsAt: string | null;
  appointmentSummary: string | null;
  crossReferences: Array<{
    leadId: string;
    matchedBy: LeadCrossReferenceReason[];
    contactEmail: string | null;
    propertyAddress: string | null;
  }>;
};

export type OperationsDashboard = {
  counts: Record<"incoming" | "scheduled" | "warm" | "cold", number>;
  totalLeads: number;
  lastSyncedAt: string | null;
  failedJobsLast24Hours: number;
  upcomingCalendarEvents: number;
  leads: OperationsLead[];
};

export const emptyOperationsDashboard: OperationsDashboard = {
  counts: { incoming: 0, scheduled: 0, warm: 0, cold: 0 },
  totalLeads: 0,
  lastSyncedAt: null,
  failedJobsLast24Hours: 0,
  upcomingCalendarEvents: 0,
  leads: [],
};

function toIsoString(value: Date | string | null): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export async function getOperationsDashboard(): Promise<OperationsDashboard> {
  const database = getDb();
  const now = new Date();
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1_000);
  const weekAhead = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1_000);

  const statusCountsPromise = database
    .select({ status: leads.status, value: count() })
    .from(leads)
    .groupBy(leads.status);
  const recentLeadsPromise = database
    .select({
      id: leads.id,
      contactName: leads.contactName,
      contactEmail: leads.contactEmail,
      contactPhone: leads.contactPhone,
      propertyId: leads.propertyId,
      propertyAddress: properties.displayAddress,
      zoneName: zones.name,
      status: leads.status,
      coldReason: leads.coldReason,
      processingStatus: leads.processingStatus,
      messageCount: sql<number>`(
        select count(*)::int
        from ${leadMessages}
        where ${leadMessages.leadId} = ${leads.id}
      )`,
      lastMessageAt: sql<Date | string | null>`(
        select max(${gmailMessages.receivedAt})
        from ${gmailMessages}
        inner join ${leadMessages} on ${leadMessages.gmailMessageId} = ${gmailMessages.id}
        where ${leadMessages.leadId} = ${leads.id}
      )`,
      latestSubject: sql<string | null>`(
        select ${gmailMessages.subject}
        from ${gmailMessages}
        inner join ${leadMessages} on ${leadMessages.gmailMessageId} = ${gmailMessages.id}
        where ${leadMessages.leadId} = ${leads.id}
        order by ${gmailMessages.receivedAt} desc nulls last, ${gmailMessages.createdAt} desc
        limit 1
      )`,
      proposalStatus: sql<OperationsLead["proposalStatus"]>`(
        select ${proposals.status}
        from ${proposals}
        where ${proposals.leadId} = ${leads.id}
        order by ${proposals.updatedAt} desc
        limit 1
      )`,
      proposalId: sql<string | null>`(
        select ${proposals.id}
        from ${proposals}
        where ${proposals.leadId} = ${leads.id}
        order by ${proposals.updatedAt} desc
        limit 1
      )`,
      appointmentStartsAt: sql<Date | string | null>`(
        select ${calendarEventLinks.startsAt}
        from ${calendarEventLinks}
        where ${calendarEventLinks.leadId} = ${leads.id}
        order by ${calendarEventLinks.createdAt} desc
        limit 1
      )`,
      appointmentSummary: sql<string | null>`(
        select ${calendarEventLinks.summary}
        from ${calendarEventLinks}
        where ${calendarEventLinks.leadId} = ${leads.id}
        order by ${calendarEventLinks.createdAt} desc
        limit 1
      )`,
    })
    .from(leads)
    .leftJoin(properties, eq(properties.id, leads.propertyId))
    .leftJoin(zones, eq(zones.id, leads.zoneId))
    .orderBy(desc(leads.updatedAt))
    .limit(25);
  const crossReferenceCandidatesPromise = database
    .select({
      id: leads.id,
      contactEmail: leads.contactEmail,
      contactPhone: leads.contactPhone,
      propertyId: leads.propertyId,
      propertyAddress: properties.displayAddress,
    })
    .from(leads)
    .leftJoin(properties, eq(properties.id, leads.propertyId));
  const totalsPromise = database.select({ value: count() }).from(leads);
  const mailboxPromise = database
    .select({ lastSyncedAt: mailboxAccounts.lastSyncedAt })
    .from(mailboxAccounts)
    .orderBy(desc(mailboxAccounts.lastSyncedAt))
    .limit(1);
  const failedJobsPromise = database
    .select({ value: count() })
    .from(jobs)
    .where(and(eq(jobs.status, "failed"), gte(jobs.updatedAt, dayAgo)));
  const calendarPromise = database
    .select({ value: count() })
    .from(calendarEventLinks)
    .where(and(gte(calendarEventLinks.startsAt, now), lte(calendarEventLinks.startsAt, weekAhead)));

  const [
    statusRows,
    recentRows,
    crossReferenceCandidates,
    totalRows,
    mailboxRows,
    failedJobRows,
    calendarRows,
  ] = await Promise.all([
    statusCountsPromise,
    recentLeadsPromise,
    crossReferenceCandidatesPromise,
    totalsPromise,
    mailboxPromise,
    failedJobsPromise,
    calendarPromise,
  ]);

  const counts = { ...emptyOperationsDashboard.counts };
  for (const row of statusRows) counts[row.status] = Number(row.value);

  return {
    counts,
    totalLeads: Number(totalRows[0]?.value ?? 0),
    lastSyncedAt: mailboxRows[0]?.lastSyncedAt?.toISOString() ?? null,
    failedJobsLast24Hours: Number(failedJobRows[0]?.value ?? 0),
    upcomingCalendarEvents: Number(calendarRows[0]?.value ?? 0),
    leads: recentRows.map((row) => {
      const relatedLeads = findLeadCrossReferences(row, crossReferenceCandidates).map((reference) => {
        const candidate = crossReferenceCandidates.find(({ id }) => id === reference.leadId);
        return {
          ...reference,
          contactEmail: candidate?.contactEmail ?? null,
          propertyAddress: candidate?.propertyAddress ?? null,
        };
      });

      return {
        ...row,
        messageCount: Number(row.messageCount),
        lastMessageAt: toIsoString(row.lastMessageAt),
        appointmentStartsAt: toIsoString(row.appointmentStartsAt),
        crossReferences: relatedLeads,
      };
    }),
  };
}
