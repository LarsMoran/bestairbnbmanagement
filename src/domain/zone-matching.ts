import type { LeadStatus } from "@/domain/lead";
import { normalizePostalCode } from "@/domain/lead";

export const OUTSIDE_SERVICE_AREA_REASON = "outside_service_area";

export type ZoneMapping = {
  zoneId: string;
  zoneName: string;
  postalCode: string;
};

export type ZoneResolution =
  | { kind: "unknown"; postalCode: null; zoneId: null; zoneName: null }
  | { kind: "outside"; postalCode: string; zoneId: null; zoneName: null }
  | { kind: "matched"; postalCode: string; zoneId: string; zoneName: string };

export function resolveZoneFromMappings(
  postalCode: string | null | undefined,
  mappings: readonly ZoneMapping[],
): ZoneResolution {
  if (!postalCode?.trim()) {
    return { kind: "unknown", postalCode: null, zoneId: null, zoneName: null };
  }

  const normalized = normalizePostalCode(postalCode);
  const match = mappings.find((candidate) => normalizePostalCode(candidate.postalCode) === normalized);

  return match
    ? {
        kind: "matched",
        postalCode: normalized,
        zoneId: match.zoneId,
        zoneName: match.zoneName,
      }
    : { kind: "outside", postalCode: normalized, zoneId: null, zoneName: null };
}

export function lifecycleAfterZoneResolution(
  currentStatus: LeadStatus,
  currentColdReason: string | null,
  resolution: ZoneResolution,
): { status: LeadStatus; coldReason: string | null } {
  if (resolution.kind === "unknown") {
    return { status: currentStatus, coldReason: currentColdReason };
  }

  if (resolution.kind === "outside") {
    return { status: "cold", coldReason: OUTSIDE_SERVICE_AREA_REASON };
  }

  if (currentStatus === "cold" && currentColdReason === OUTSIDE_SERVICE_AREA_REASON) {
    return { status: "incoming", coldReason: null };
  }

  return {
    status: currentStatus,
    coldReason: currentStatus === "cold" ? currentColdReason : null,
  };
}
