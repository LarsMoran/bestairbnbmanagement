import Link from "next/link";
import type { ReactNode } from "react";
import type { AuthUser } from "@/lib/auth/token";

type AppShellProps = {
  active: "ops" | "monitor";
  children: ReactNode;
  user: AuthUser;
};

const navigation = [
  { key: "ops", label: "Operations", href: "/ops" },
  { key: "monitor", label: "Monitoring", href: "/monitor" },
] as const;

export function AppShell({ active, children, user }: AppShellProps) {
  const visibleNavigation = navigation.filter((item) => item.key !== "ops" || user.role === "ops");

  return (
    <div className="min-h-screen">
      <header className="border-b border-[var(--border)] bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[var(--brand)]">
              Best Airbnb Management
            </p>
            <p className="mt-1 text-sm text-[var(--muted)]">Lead operations workspace</p>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-3">
            <nav className="flex rounded-full border border-[var(--border)] bg-[var(--surface-muted)] p-1">
              {visibleNavigation.map((item) => (
                <Link
                  key={item.key}
                  href={item.href}
                  className={`rounded-full px-4 py-2 text-sm font-medium transition ${
                    active === item.key
                      ? "bg-[var(--brand)] text-white shadow-sm"
                      : "text-[var(--muted)] hover:text-[var(--foreground)]"
                  }`}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
              {user.role === "ops" ? "Operator" : "Monitor"}
            </span>
            <form action="/api/auth/logout" method="post">
              <button
                className="rounded-lg border border-[var(--border)] bg-white px-3 py-2 text-sm font-medium text-[var(--muted)] hover:text-[var(--foreground)]"
                type="submit"
              >
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-6 py-10">{children}</main>
    </div>
  );
}
