"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

type ProposalReviewProps = {
  proposalId: string | null;
};

type ProposalReviewData = {
  id: string;
  recipient: string | null;
  subject: string;
  htmlBody: string;
  textBody: string;
  status: "generated" | "synced" | "edited" | "failed";
  version: number;
  updatedAt: string;
};

export function ProposalReview({ proposalId }: ProposalReviewProps) {
  const router = useRouter();
  const [proposal, setProposal] = useState<ProposalReviewData | null>(null);
  const [subject, setSubject] = useState("");
  const [textBody, setTextBody] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const modalContentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open && proposal) modalContentRef.current?.scrollTo({ top: 0 });
  }, [open, proposal]);

  async function loadProposal() {
    if (!proposalId) return;
    setOpen(true);
    setLoading(true);
    setError(null);

    try {
      const response = await fetch(`/api/proposals/${proposalId}`);
      const result = (await response.json()) as { proposal?: ProposalReviewData; error?: string };
      if (!response.ok || !result.proposal) throw new Error(result.error ?? "Proposal could not be loaded");
      setProposal(result.proposal);
      setSubject(result.proposal.subject);
      setTextBody(result.proposal.textBody);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Proposal could not be loaded");
    } finally {
      setLoading(false);
    }
  }

  async function saveProposal() {
    if (!proposalId) return;
    setSaving(true);
    setError(null);

    try {
      const response = await fetch(`/api/proposals/${proposalId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ subject, textBody }),
      });
      const result = (await response.json()) as { proposal?: ProposalReviewData; error?: string };
      if (!response.ok || !result.proposal) throw new Error(result.error ?? "Proposal could not be saved");
      setProposal(result.proposal);
      setSubject(result.proposal.subject);
      setTextBody(result.proposal.textBody);
      router.refresh();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Proposal could not be saved");
    } finally {
      setSaving(false);
    }
  }

  if (!proposalId) {
    return <p className="mt-1 text-xs text-[var(--muted)]">No draft yet</p>;
  }

  return (
    <>
      <button
        type="button"
        onClick={loadProposal}
        className="mt-1 text-xs font-semibold text-[var(--brand)] underline-offset-2 hover:underline"
      >
        Review draft
      </button>
      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Review Gmail draft"
        >
          <div
            ref={modalContentRef}
            className="max-h-[92vh] w-full max-w-6xl overflow-y-auto rounded-2xl bg-white shadow-2xl"
          >
            <div className="flex items-start justify-between border-b border-[var(--border)] px-6 py-4">
              <div>
                <h2 className="text-xl font-semibold">Showcase Gmail draft</h2>
                <p className="mt-1 text-sm text-[var(--muted)]">
                  {proposal ? `To ${proposal.recipient ?? "unknown recipient"} · version ${proposal.version}` : "Loading…"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm hover:bg-[var(--surface-muted)]"
              >
                Close
              </button>
            </div>
            {loading ? <p className="px-6 py-12 text-center text-[var(--muted)]">Loading draft…</p> : null}
            {!loading && proposal ? (
              <div className="grid gap-6 p-6 lg:grid-cols-2">
                <div>
                  <label className="block text-sm font-semibold" htmlFor={`proposal-subject-${proposal.id}`}>
                    Subject
                  </label>
                  <input
                    id={`proposal-subject-${proposal.id}`}
                    value={subject}
                    maxLength={160}
                    onChange={(event) => setSubject(event.target.value)}
                    className="mt-2 w-full rounded-lg border border-[var(--border)] px-3 py-2"
                  />
                  <label className="mt-4 block text-sm font-semibold" htmlFor={`proposal-body-${proposal.id}`}>
                    Email body
                  </label>
                  <textarea
                    id={`proposal-body-${proposal.id}`}
                    value={textBody}
                    maxLength={30_000}
                    rows={20}
                    onChange={(event) => setTextBody(event.target.value)}
                    className="mt-2 w-full rounded-lg border border-[var(--border)] px-3 py-2 font-mono text-sm"
                  />
                  {error ? <p className="mt-3 text-sm text-red-700" role="alert">{error}</p> : null}
                  <button
                    type="button"
                    disabled={saving || !subject.trim() || !textBody.trim()}
                    onClick={saveProposal}
                    className="mt-4 rounded-lg bg-[var(--brand)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--brand-strong)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {saving ? "Updating Gmail draft…" : "Save and update Gmail draft"}
                  </button>
                </div>
                <div>
                  <p className="mb-2 text-sm font-semibold">Rendered preview</p>
                  <iframe
                    title="Proposal preview"
                    sandbox=""
                    srcDoc={proposal.htmlBody}
                    className="h-[620px] w-full rounded-lg border border-[var(--border)] bg-white"
                  />
                </div>
              </div>
            ) : null}
            {!loading && error && !proposal ? <p className="px-6 py-10 text-center text-red-700">{error}</p> : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
