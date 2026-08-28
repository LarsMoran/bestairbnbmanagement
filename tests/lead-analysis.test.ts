import { describe, expect, it } from "vitest";
import { extractedLeadSchema } from "@/lib/integrations/anthropic/client";
import {
  buildLeadAnalysisInput,
  normalizeExtractedLead,
  normalizeOpenRouterLeadCandidate,
} from "@/services/lead-analysis";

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

  it("converts omitted nullable OpenRouter fields into the canonical lead shape", () => {
    const normalized = extractedLeadSchema.parse(
      normalizeOpenRouterLeadCandidate({
        missingFields: ["contactName", "contactEmail", "contactPhone", "propertyAddress"],
        confidence: 0.4,
      }),
    );

    expect(normalized).toMatchObject({
      contactName: null,
      contactEmail: null,
      contactPhone: null,
      propertyAddress: null,
      postalCode: null,
      propertyType: null,
      bedrooms: null,
      notes: [],
      confidence: 0.4,
    });
  });

  it("normalizes common nested contact and property output", () => {
    const normalized = extractedLeadSchema.parse(
      normalizeOpenRouterLeadCandidate({
        contact: { name: "Owner", email: "owner@example.com", phone: "+1 310 555 0100" },
        property: { address: "10 Palm Drive, Beverly Hills, CA 90210", zip: "90210", bedrooms: "3" },
        notes: "Ready next month",
        confidence: 92,
      }),
    );

    expect(normalized).toMatchObject({
      contactName: "Owner",
      contactEmail: "owner@example.com",
      propertyAddress: "10 Palm Drive, Beverly Hills, CA 90210",
      postalCode: "90210",
      bedrooms: 3,
      notes: ["Ready next month"],
      confidence: 0.92,
    });
  });

  it("turns an invalid model email into null and marks it missing", () => {
    const extracted = extractedLeadSchema.parse({
      contactName: "Owner",
      contactEmail: "not-an-email",
      contactPhone: null,
      propertyAddress: "10 Palm Drive",
      postalCode: "90210",
      propertyType: "House",
      bedrooms: 3,
      notes: [],
      missingFields: [],
      confidence: 0.8,
    });

    expect(normalizeExtractedLead(extracted)).toMatchObject({
      contactEmail: null,
      missingFields: ["contactEmail"],
    });
  });
});
