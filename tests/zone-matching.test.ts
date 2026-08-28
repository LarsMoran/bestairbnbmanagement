import { describe, expect, it } from "vitest";
import {
  lifecycleAfterZoneResolution,
  resolveZoneFromMappings,
} from "@/domain/zone-matching";

const mappings = [{ zoneId: "zone-1", zoneName: "Demo Coastal Zone", postalCode: "90210" }];

describe("zone resolution", () => {
  it("matches normalized postal codes", () => {
    expect(resolveZoneFromMappings(" 90210 ", mappings)).toEqual({
      kind: "matched",
      postalCode: "90210",
      zoneId: "zone-1",
      zoneName: "Demo Coastal Zone",
    });
  });

  it("marks a known postal code outside configured coverage as cold", () => {
    const resolution = resolveZoneFromMappings("10001", mappings);
    expect(resolution.kind).toBe("outside");
    expect(lifecycleAfterZoneResolution("incoming", null, resolution)).toEqual({
      status: "cold",
      coldReason: "outside_service_area",
    });
  });

  it("does not reject a lead when the postal code is missing", () => {
    const resolution = resolveZoneFromMappings(null, mappings);
    expect(resolution.kind).toBe("unknown");
    expect(lifecycleAfterZoneResolution("incoming", null, resolution)).toEqual({
      status: "incoming",
      coldReason: null,
    });
  });

  it("reopens an automatically rejected lead after a matching zone is configured", () => {
    const resolution = resolveZoneFromMappings("90210", mappings);
    expect(lifecycleAfterZoneResolution("cold", "outside_service_area", resolution)).toEqual({
      status: "incoming",
      coldReason: null,
    });
  });
});
