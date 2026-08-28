import { describe, expect, it } from "vitest";
import { buildDemoFixture, buildDemoShowcaseCopy } from "@/domain/demo-fixtures";
import { parseGmailMessage } from "@/lib/integrations/google/mime";

describe("demo fixtures", () => {
  it("builds a parseable in-zone message with deterministic identity", () => {
    const first = buildDemoFixture("in-zone", "replay-1", "leads@example.com");
    const second = buildDemoFixture("in-zone", "replay-1", "leads@example.com");
    const parsed = parseGmailMessage(first.rawMessage);

    expect(parsed.gmailMessageId).toBe("demo-in-zone-replay-1");
    expect(parsed.gmailMessageId).toBe(parseGmailMessage(second.rawMessage).gmailMessageId);
    expect(parsed.textBody).toContain("90210");
    expect(first.analysis.extracted.postalCode).toBe("90210");
    expect(first.analysis.provider).toBe("fixture");
  });

  it("contains explicit outside-zone and incomplete scenarios", () => {
    const outside = buildDemoFixture("outside-zone", "outside-1", "leads@example.com");
    const incomplete = buildDemoFixture("incomplete", "incomplete-1", "leads@example.com");

    expect(outside.analysis.extracted.postalCode).toBe("10001");
    expect(incomplete.analysis.extracted.propertyAddress).toBeNull();
    expect(incomplete.analysis.extracted.missingFields).toContain("postalCode");
  });

  it("models the same phone on a separate email, thread, and property", () => {
    const original = buildDemoFixture("in-zone", "original", "leads@example.com");
    const related = buildDemoFixture("related-owner", "related", "leads@example.com");

    expect(related.rawMessage.threadId).not.toBe(original.rawMessage.threadId);
    expect(related.analysis.extracted.contactPhone).toBe(original.analysis.extracted.contactPhone);
    expect(related.analysis.extracted.contactEmail).not.toBe(original.analysis.extracted.contactEmail);
    expect(related.analysis.extracted.propertyAddress).not.toBe(original.analysis.extracted.propertyAddress);
  });

  it("builds proposal highlights from dynamic service descriptions", () => {
    const copy = buildDemoShowcaseCopy("1440 Laurel Way", ["Guest support", "Turnover coordination"]);

    expect(copy.serviceHighlights).toEqual(["Guest support", "Turnover coordination"]);
    expect(copy.subject).toContain("1440 Laurel Way");
  });
});
