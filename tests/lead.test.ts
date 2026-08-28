import { describe, expect, it } from "vitest";
import { canTransitionLead, isInsideServiceArea, normalizePostalCode } from "@/domain/lead";

describe("lead lifecycle", () => {
  it("allows a new lead to become scheduled", () => {
    expect(canTransitionLead("incoming", "scheduled")).toBe(true);
  });

  it("does not reopen a cold lead directly as scheduled", () => {
    expect(canTransitionLead("cold", "scheduled")).toBe(false);
  });

  it("allows an incoming lead to become warm when a conversation starts", () => {
    expect(canTransitionLead("incoming", "warm")).toBe(true);
  });

  it("allows a manually closed lead to be reopened as incoming", () => {
    expect(canTransitionLead("cold", "incoming")).toBe(true);
  });

  it("does not move a warm lead backwards to incoming", () => {
    expect(canTransitionLead("warm", "incoming")).toBe(false);
  });
});

describe("zone matching", () => {
  it("normalizes postal code spacing and case", () => {
    expect(normalizePostalCode(" sw1a 1aa ")).toBe("SW1A1AA");
  });

  it("matches only configured postal codes", () => {
    expect(isInsideServiceArea("SW1A 1AA", ["SW1A1AA", "90210"])).toBe(true);
    expect(isInsideServiceArea("10001", ["SW1A1AA", "90210"])).toBe(false);
  });
});
