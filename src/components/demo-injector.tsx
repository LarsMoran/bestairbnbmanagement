"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import type { DemoDelivery, DemoScenario } from "@/domain/demo-fixtures";

type InjectionResponse = {
  status?: "injected" | "duplicate";
  error?: string;
  lead?: {
    status: string;
    processingStatus: string;
    proposalStatus: string | null;
  };
  proposal?: { status: string } | null;
};

export function DemoInjector() {
  const router = useRouter();
  const [scenario, setScenario] = useState<DemoScenario>("in-zone");
  const [delivery, setDelivery] = useState<DemoDelivery>("local");
  const [lastFixtureId, setLastFixtureId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const requestInFlight = useRef(false);

  async function inject(replay: boolean) {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    const fixtureId = replay && lastFixtureId ? lastFixtureId : crypto.randomUUID();
    setPending(true);
    setMessage(null);

    try {
      const response = await fetch("/api/demo/inject", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scenario, delivery, fixtureId }),
      });
      const result = (await response.json()) as InjectionResponse;
      if (!response.ok) throw new Error(result.error ?? "Demo injection failed");

      setLastFixtureId(fixtureId);
      setMessage(
        result.status === "duplicate"
          ? "Duplicate ignored; the existing lead was kept."
          : `Lead injected: ${result.lead?.status ?? "created"}; proposal ${result.proposal?.status ?? "skipped"}.`,
      );
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Demo injection failed");
    } finally {
      requestInFlight.current = false;
      setPending(false);
    }
  }

  return (
    <div className="rounded-xl border border-[var(--border)] bg-white p-3 shadow-sm">
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs font-medium text-[var(--muted)]">
          Demo scenario
          <select
            aria-label="Demo scenario"
            value={scenario}
            disabled={pending}
            onChange={(event) => setScenario(event.target.value as DemoScenario)}
            className="mt-1 block rounded-lg border border-[var(--border)] bg-white px-2 py-2 text-sm text-[var(--foreground)]"
          >
            <option value="in-zone">In-zone lead</option>
            <option value="related-owner">Same phone, different property</option>
            <option value="outside-zone">Outside service area</option>
            <option value="incomplete">Incomplete enquiry</option>
          </select>
        </label>
        <label className="text-xs font-medium text-[var(--muted)]">
          Draft delivery
          <select
            aria-label="Draft delivery"
            value={delivery}
            disabled={pending}
            onChange={(event) => setDelivery(event.target.value as DemoDelivery)}
            className="mt-1 block rounded-lg border border-[var(--border)] bg-white px-2 py-2 text-sm text-[var(--foreground)]"
          >
            <option value="local">Local preview</option>
            <option value="gmail">Gmail draft</option>
          </select>
        </label>
        <button
          type="button"
          disabled={pending}
          onClick={() => inject(false)}
          className="rounded-lg bg-[var(--brand)] px-3 py-2 text-sm font-semibold text-white hover:bg-[var(--brand-strong)] disabled:cursor-wait disabled:opacity-60"
        >
          {pending ? "Injecting…" : "Inject lead"}
        </button>
        <button
          type="button"
          disabled={pending || !lastFixtureId}
          onClick={() => inject(true)}
          className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-semibold hover:bg-[var(--surface-muted)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          Replay last
        </button>
      </div>
      <p className="mt-2 text-xs text-[var(--muted)]" role="status">
        {message ?? "Fixtures exercise parsing, thread identity, cross-references, zone matching, and proposal creation without inbound traffic."}
      </p>
    </div>
  );
}
