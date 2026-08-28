import { createHash } from "node:crypto";
import type { gmail_v1 } from "googleapis";
import type { ShowcaseCopy } from "@/domain/proposal";
import type { ExtractedLead } from "@/lib/integrations/anthropic/client";
import type { LeadAnalysisResult } from "@/services/lead-analysis";

export const demoScenarios = ["in-zone", "related-owner", "outside-zone", "incomplete"] as const;
export type DemoScenario = (typeof demoScenarios)[number];
export type DemoDelivery = "local" | "gmail";

type DemoFixtureDefinition = {
  senderName: string;
  senderEmail: string;
  subject: string;
  body: string;
  extracted: ExtractedLead;
};

const fixtures: Record<DemoScenario, DemoFixtureDefinition> = {
  "in-zone": {
    senderName: "Olivia Carter",
    senderEmail: "olivia.carter@example.com",
    subject: "Airbnb management for my Beverly Hills home",
    body: `Hello,

I am looking for full-service Airbnb management for my three-bedroom house at
1440 Laurel Way, Beverly Hills, CA 90210. The property is furnished and I would
like to start hosting next month. Please let me know what services you offer.

Best,
Olivia Carter
+1 310 555 0142`,
    extracted: {
      contactName: "Olivia Carter",
      contactEmail: "olivia.carter@example.com",
      contactPhone: "+1 310 555 0142",
      propertyAddress: "1440 Laurel Way, Beverly Hills, CA 90210",
      postalCode: "90210",
      propertyType: "House",
      bedrooms: 3,
      notes: ["The property is furnished.", "The owner would like to start hosting next month."],
      missingFields: [],
      confidence: 0.99,
    },
  },
  "related-owner": {
    senderName: "Olivia Carter",
    senderEmail: "olivia.secondhome@example.com",
    subject: "Management for my second Beverly Hills property",
    body: `Hello,

I would also like a management proposal for my two-bedroom property at
701 North Canon Drive, Beverly Hills, CA 90210. This is a separate property
from my other enquiry and I am writing from a different email account.

Best,
Olivia Carter
+1 310 555 0142`,
    extracted: {
      contactName: "Olivia Carter",
      contactEmail: "olivia.secondhome@example.com",
      contactPhone: "+1 310 555 0142",
      propertyAddress: "701 North Canon Drive, Beverly Hills, CA 90210",
      postalCode: "90210",
      propertyType: "House",
      bedrooms: 2,
      notes: ["This is a separate property from the owner's other enquiry."],
      missingFields: [],
      confidence: 0.99,
    },
  },
  "outside-zone": {
    senderName: "Marcus Reed",
    senderEmail: "marcus.reed@example.com",
    subject: "Management enquiry for Manhattan apartment",
    body: `Hi,

Could you manage my two-bedroom apartment at 350 Fifth Avenue, New York, NY
10001? I need help with pricing, guest messages, and turnovers.

Thanks,
Marcus Reed`,
    extracted: {
      contactName: "Marcus Reed",
      contactEmail: "marcus.reed@example.com",
      contactPhone: null,
      propertyAddress: "350 Fifth Avenue, New York, NY 10001",
      postalCode: "10001",
      propertyType: "Apartment",
      bedrooms: 2,
      notes: ["The owner needs pricing, guest communication, and turnover support."],
      missingFields: ["contactPhone"],
      confidence: 0.98,
    },
  },
  incomplete: {
    senderName: "Taylor Morgan",
    senderEmail: "taylor.morgan@example.com",
    subject: "Question about property management",
    body: `Hello,

I may need help managing a short-term rental later this year. Could someone
contact me to explain how your service works?

Taylor`,
    extracted: {
      contactName: "Taylor Morgan",
      contactEmail: "taylor.morgan@example.com",
      contactPhone: null,
      propertyAddress: null,
      postalCode: null,
      propertyType: null,
      bedrooms: null,
      notes: ["The prospective owner is considering management later this year."],
      missingFields: ["contactPhone", "propertyAddress", "postalCode", "propertyType", "bedrooms"],
      confidence: 0.82,
    },
  },
};

function base64Url(value: string): string {
  return Buffer.from(value, "utf8").toString("base64url");
}

function safeFixtureId(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "-").slice(0, 80);
}

export function buildDemoFixture(
  scenario: DemoScenario,
  fixtureId: string,
  mailboxAddress: string,
): { rawMessage: gmail_v1.Schema$Message; analysis: LeadAnalysisResult } {
  const fixture = fixtures[scenario];
  const stableId = `demo-${scenario}-${safeFixtureId(fixtureId) || "default"}`;
  const rawMessage: gmail_v1.Schema$Message = {
    id: stableId,
    threadId: stableId,
    historyId: "demo",
    internalDate: String(Date.parse("2026-08-27T10:00:00.000Z")),
    labelIds: ["INBOX"],
    snippet: fixture.body.slice(0, 160),
    sizeEstimate: Buffer.byteLength(fixture.body, "utf8"),
    payload: {
      mimeType: "text/plain",
      headers: [
        { name: "From", value: `${fixture.senderName} <${fixture.senderEmail}>` },
        { name: "Reply-To", value: fixture.senderEmail },
        { name: "To", value: mailboxAddress },
        { name: "Subject", value: fixture.subject },
        { name: "Date", value: "Thu, 27 Aug 2026 10:00:00 +0000" },
        { name: "Content-Type", value: "text/plain; charset=utf-8" },
      ],
      body: { data: base64Url(fixture.body) },
    },
  };
  const inputHash = createHash("sha256").update(JSON.stringify(rawMessage)).digest("hex");

  return {
    rawMessage,
    analysis: {
      extracted: fixture.extracted,
      provider: "fixture",
      requestedModel: "demo-fixture-v1",
      model: "demo-fixture-v1",
      promptVersion: "demo-fixture-v1",
      inputHash,
      inputTokens: 0,
      outputTokens: 0,
    },
  };
}

export function buildDemoShowcaseCopy(
  propertyAddress: string,
  serviceDescriptions: string[],
): ShowcaseCopy {
  return {
    subject: `A tailored management plan for ${propertyAddress}`,
    opening: "Thank you for sharing the details of your property and your hosting plans.",
    propertyOverview: "We prepared an initial management outline based on the information in your enquiry.",
    serviceHighlights: serviceDescriptions,
    nextStep: "Reply with a convenient time and we can discuss the property, your goals, and the next steps.",
    closing: "Kind regards,\nBest Airbnb Management",
  };
}
