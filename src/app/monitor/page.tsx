import { connection } from "next/server";
import { AppShell } from "@/components/app-shell";
import { LeadTable } from "@/components/lead-table";
import { StatCard } from "@/components/stat-card";
import { requirePageRole } from "@/lib/auth/session";
import { emptyOperationsDashboard, getOperationsDashboard } from "@/services/operations-dashboard";

function formatLastSync(value: string | null): string {
  if (!value) return "Never";
  return new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(
    new Date(value),
  );
}

export default async function MonitoringPage() {
  const user = await requirePageRole(["ops", "monitor"], "/monitor");
  await connection();
  const dashboard = await getOperationsDashboard().catch(() => emptyOperationsDashboard);

  return (
    <AppShell active="monitor" user={user}>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-[var(--brand)]">Monitoring</p>
          <h1 className="mt-2 text-4xl font-semibold tracking-tight">System oversight</h1>
          <p className="mt-3 max-w-2xl text-[var(--muted)]">
            Read-only health, mailbox activity, upcoming appointments, and lead coverage.
          </p>
        </div>
        <span className="rounded-full border border-[var(--border)] bg-white px-3 py-1 text-sm font-medium">
          Read-only access
        </span>
      </div>
      <section className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Last Gmail sync" value={formatLastSync(dashboard.lastSyncedAt)} detail="Mailbox activity" />
        <StatCard label="Processing failures" value={String(dashboard.failedJobsLast24Hours)} detail="Last 24 hours" />
        <StatCard label="Calendar events" value={String(dashboard.upcomingCalendarEvents)} detail="Next 7 days" />
        <StatCard label="All leads" value={String(dashboard.totalLeads)} detail="Across every lifecycle" />
      </section>
      <div className="opacity-90">
        <LeadTable leads={dashboard.leads} showSync={false} readOnly />
      </div>
    </AppShell>
  );
}
