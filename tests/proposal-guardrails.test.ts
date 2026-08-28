import { describe, expect, it } from "vitest";
import { checkProposalGrounding } from "@/domain/proposal-guardrails";
import type { ProposalRenderContext, ShowcaseCopy } from "@/domain/proposal";

const context: ProposalRenderContext = {
  contactName: "Owner",
  propertyAddress: "123 Ocean Drive",
  propertyType: "Apartment",
  bedrooms: 2,
  zoneName: "Coastal",
  services: [{ name: "24/7 Guest Support", description: "Guest communication and issue resolution." }],
};

const copy: ShowcaseCopy = {
  subject: "A plan for 123 Ocean Drive",
  opening: "Thank you for sharing the property details.",
  propertyOverview: "We prepared an initial outline for your 2-bedroom property.",
  serviceHighlights: ["Our 24/7 guest support covers communication and issue resolution."],
  nextStep: "Reply to discuss the details.",
  closing: "Kind regards,\nBest Airbnb Management",
};

describe("proposal grounding guardrails", () => {
  it("accepts numbers grounded in trusted property and service fields", () => {
    expect(checkProposalGrounding(copy, context)).toEqual({ ok: true, violations: [] });
  });

  it("does not trust numbers supplied only through enquiry notes", () => {
    const result = checkProposalGrounding(
      { ...copy, opening: "We can increase revenue by 30%." },
      context,
    );

    expect(result.ok).toBe(false);
    expect(result.violations).toContain("unsupported-numbers:30%");
  });
});
