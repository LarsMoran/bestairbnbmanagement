import Link from "next/link";
import { connection } from "next/server";
import { AppShell } from "@/components/app-shell";
import { DemoInjector } from "@/components/demo-injector";
import { LeadTable } from "@/components/lead-table";
import { StatCard } from "@/components/stat-card";
import { requirePageRole } from "@/lib/auth/session";
import { getEnv } from "@/lib/env";
import { emptyOperationsDashboard, getOperationsDashboard } from "@/services/operations-dashboard";

export default async function OperationsPage() {
  const user = await requirePageRole(["ops"], "/ops");
  await connection();
  const demoMode = getEnv().DEMO_MODE;

  const { dashboard, databaseError } = await getOperationsDashboard()
    .then((data) => ({ dashboard: data, databaseError: null as string | null }))
    .catch((error: unknown) => ({
      dashboard: emptyOperationsDashboard,
      databaseError: error instanceof Error ? error.message : "PostgreSQL is unavailable",
    }));

  return (
    <AppShell active="ops" user={user}>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-[var(--brand)]">Operations</p>
          <h1 className="mt-2 text-4xl font-semibold tracking-tight">Lead pipeline</h1>
          <p className="mt-3 max-w-2xl text-[var(--muted)]">
            Review property analysis, update lifecycle stages, and approve Gmail showcase drafts.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3">
          {demoMode ? <DemoInjector /> : null}
          <span className="rounded-full bg-[var(--accent)] px-3 py-1 text-sm font-medium text-[var(--brand-strong)]">
            Operator access
          </span>
          <Link
            href="/api/google/connect"
            className="rounded-lg bg-[var(--brand)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--brand-strong)]"
          >
            Connect Google
          </Link>
        </div>
      </div>
      {databaseError ? (
        <div className="mb-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          Dashboard could not load PostgreSQL data: {databaseError}
        </div>
      ) : null}
      <section className="mb-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Incoming" value={String(dashboard.counts.incoming)} detail="New leads awaiting review" />
        <StatCard label="Scheduled" value={String(dashboard.counts.scheduled)} detail="Appointment stage" />
        <StatCard label="Warm" value={String(dashboard.counts.warm)} detail="Active opportunities" />
        <StatCard label="Cold" value={String(dashboard.counts.cold)} detail="Closed or outside service area" />
      </section>
      <LeadTable leads={dashboard.leads} />
    </AppShell>
  );
}
