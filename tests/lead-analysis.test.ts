import { describe, expect, it } from "vitest";
import { buildLeadAnalysisInput } from "@/services/lead-analysis";

describe("Claude lead analysis input", () => {
  it("passes raw email evidence to Claude without heuristic extraction", () => {
    const input = JSON.parse(
      buildLeadAnalysisInput({
        gmailMessageId: "message-1",
        gmailThreadId: "thread-1",
        historyId: "1",
        from: { name: null, email: null },
        replyTo: { name: null, email: null },
        toAddress: "team@example.com",
        subject: "Management enquiry",
        receivedAt: new Date("2026-01-01T00:00:00Z"),
        textBody: "The property is a two-bedroom apartment.",
        htmlBody: "",
        snippet: null,
        labelIds: ["INBOX"],
        sizeEstimate: 100,
        headers: {
          from: "Property Owner <owner@example.com>",
          "reply-to": "owner@example.com",
          to: "team@example.com",
        },
      }),
    ) as Record<string, unknown>;

    expect(input).toEqual({
      subject: "Management enquiry",
      fromHeader: "Property Owner <owner@example.com>",
      replyToHeader: "owner@example.com",
      toHeader: "team@example.com",
      body: "The property is a two-bedroom apartment.",
    });
  });
});
