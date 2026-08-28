import { describe, expect, it } from "vitest";
import {
  findLeadCrossReferences,
  normalizeContactEmail,
  normalizeContactPhone,
} from "@/domain/lead-cross-reference";

describe("lead cross-reference", () => {
  it("normalizes contact identifiers", () => {
    expect(normalizeContactEmail("  Owner@Example.COM ")).toBe("owner@example.com");
    expect(normalizeContactPhone("+1 (310) 555-0100")).toBe("13105550100");
  });

  it("links the same phone on a different property without treating it as the same lead", () => {
    const matches = findLeadCrossReferences(
      {
        id: "new-lead",
        contactEmail: "second@example.com",
        contactPhone: "+1 310 555 0100",
        propertyId: "property-b",
      },
      [
        {
          id: "previous-lead",
          contactEmail: "first@example.com",
          contactPhone: "+1 (310) 555-0100",
          propertyId: "property-a",
        },
      ],
    );

    expect(matches).toEqual([{ leadId: "previous-lead", matchedBy: ["phone"] }]);
  });

  it("links different contacts that refer to the same property", () => {
    const matches = findLeadCrossReferences(
      { id: "new-lead", contactEmail: "agent@example.com", contactPhone: null, propertyId: "property-a" },
      [
        {
          id: "previous-lead",
          contactEmail: "owner@example.com",
          contactPhone: null,
          propertyId: "property-a",
        },
      ],
    );

    expect(matches).toEqual([{ leadId: "previous-lead", matchedBy: ["property"] }]);
  });

  it("excludes the current lead and reports every matching dimension", () => {
    const incoming = {
      id: "lead-a",
      contactEmail: "owner@example.com",
      contactPhone: "+44 7700 900123",
      propertyId: "property-a",
    };

    expect(
      findLeadCrossReferences(incoming, [
        incoming,
        {
          id: "lead-b",
          contactEmail: "OWNER@example.com",
          contactPhone: "+44 (7700) 900123",
          propertyId: "property-a",
        },
      ]),
    ).toEqual([{ leadId: "lead-b", matchedBy: ["email", "phone", "property"] }]);
  });
});
