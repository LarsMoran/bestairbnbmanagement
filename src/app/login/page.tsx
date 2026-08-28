import { redirect } from "next/navigation";
import { getCurrentSession } from "@/lib/auth/session";
import { homeForRole } from "@/lib/auth/token";

type LoginPageProps = {
  searchParams: Promise<{ error?: string; next?: string }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const session = await getCurrentSession();
  if (session) redirect(homeForRole(session.role));

  const params = await searchParams;
  const invalid = params.error === "invalid";

  return (
    <main className="grid min-h-screen place-items-center px-6 py-12">
      <section className="w-full max-w-md rounded-3xl border border-[var(--border)] bg-white p-8 shadow-xl shadow-emerald-950/5">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[var(--brand)]">
          Best Airbnb Management
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Workspace sign in</h1>
        <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
          Operations users can manage leads and integrations. Monitoring users receive read-only access.
        </p>

        {invalid ? (
          <div role="alert" className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            The email or password is incorrect.
          </div>
        ) : null}

        <form action="/api/auth/login" method="post" className="mt-7 space-y-5">
          <input type="hidden" name="next" value={params.next ?? ""} />
          <label className="block text-sm font-medium">
            Email
            <input
              autoComplete="username"
              className="mt-2 w-full rounded-xl border border-[var(--border)] bg-white px-4 py-3 outline-none transition focus:border-[var(--brand)] focus:ring-2 focus:ring-emerald-100"
              name="email"
              required
              type="email"
            />
          </label>
          <label className="block text-sm font-medium">
            Password
            <input
              autoComplete="current-password"
              className="mt-2 w-full rounded-xl border border-[var(--border)] bg-white px-4 py-3 outline-none transition focus:border-[var(--brand)] focus:ring-2 focus:ring-emerald-100"
              minLength={12}
              name="password"
              required
              type="password"
            />
          </label>
          <button className="w-full rounded-xl bg-[var(--brand)] px-4 py-3 font-semibold text-white transition hover:bg-[var(--brand-strong)]" type="submit">
            Sign in
          </button>
        </form>
      </section>
    </main>
  );
}
