import { describe, expect, it } from "vitest";
import {
  normalizeEmailSubject,
  normalizeProposalClosing,
  normalizeProposalOpening,
  renderEditedProposalHtml,
  renderShowcaseProposal,
  type ProposalRenderContext,
  type ShowcaseCopy,
} from "@/domain/proposal";

const context: ProposalRenderContext = {
  contactName: "Alex <Owner>",
  propertyAddress: "123 Ocean Drive",
  propertyType: "Apartment",
  bedrooms: 2,
  zoneName: "Demo Coastal Zone",
  services: [
    {
      name: "Full-service management",
      description: "Guest communication and property care.",
    },
  ],
};

const copy: ShowcaseCopy = {
  subject: "A plan for 123 Ocean Drive",
  opening: "Thank you for telling us about your property.",
  propertyOverview: "We prepared an initial management outline.",
  serviceHighlights: ["We coordinate guests and day-to-day property care."],
  nextStep: "Reply with a suitable time to discuss the details.",
  closing: "Kind regards,\nBest Airbnb Management",
};

describe("showcase proposal rendering", () => {
  it("renders only configured services into HTML and text", () => {
    const proposal = renderShowcaseProposal(copy, context);

    expect(proposal.htmlBody).toContain("Full-service management");
    expect(proposal.textBody).toContain("Services available in Demo Coastal Zone");
    expect(proposal.textBody).toContain("guests");
  });

  it("escapes contact and operator-edited content", () => {
    const proposal = renderShowcaseProposal(copy, context);
    const edited = renderEditedProposalHtml("Hello\n\n<script>alert('x')</script>");

    expect(proposal.htmlBody).toContain("Alex &lt;Owner&gt;");
    expect(proposal.htmlBody).not.toContain("Alex <Owner>");
    expect(edited).toContain("&lt;script&gt;");
    expect(edited).not.toContain("<script>");
  });

  it("removes header injection characters from subjects", () => {
    expect(normalizeEmailSubject("Proposal\r\nBcc: attacker@example.com")).toBe(
      "Proposal Bcc: attacker@example.com",
    );
  });

  it("keeps template-owned greetings and signatures singular", () => {
    expect(normalizeProposalOpening("Dear Alex,\nThank you for your enquiry.")).toBe(
      "Thank you for your enquiry.",
    );
    expect(normalizeProposalClosing("Sincerely,")).toBe(
      "Sincerely,\nBest Airbnb Management",
    );
  });
});
