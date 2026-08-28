import { eq } from "drizzle-orm";
import {
  lifecycleAfterZoneResolution,
  resolveZoneFromMappings,
  type ZoneMapping,
  type ZoneResolution,
} from "@/domain/zone-matching";
import { getDb } from "@/lib/db/client";
import { auditEvents, leads, properties, zonePostalCodes, zones } from "@/lib/db/schema";

export async function loadActiveZoneMappings(): Promise<ZoneMapping[]> {
  return getDb()
    .select({
      zoneId: zones.id,
      zoneName: zones.name,
      postalCode: zonePostalCodes.postalCode,
    })
    .from(zonePostalCodes)
    .innerJoin(zones, eq(zones.id, zonePostalCodes.zoneId))
    .where(eq(zones.active, true));
}

export async function resolveActiveZone(postalCode: string | null | undefined): Promise<ZoneResolution> {
  return resolveZoneFromMappings(postalCode, await loadActiveZoneMappings());
}

export type ZoneBackfillResult = {
  matched: number;
  outside: number;
  unchanged: number;
};

export async function backfillLeadZones(): Promise<ZoneBackfillResult> {
  const database = getDb();
  const mappings = await loadActiveZoneMappings();
  const candidates = await database
    .select({
      leadId: leads.id,
      status: leads.status,
      coldReason: leads.coldReason,
      zoneId: leads.zoneId,
      postalCode: properties.postalCode,
    })
    .from(leads)
    .innerJoin(properties, eq(properties.id, leads.propertyId));

  const result: ZoneBackfillResult = { matched: 0, outside: 0, unchanged: 0 };

  for (const candidate of candidates) {
    const resolution = resolveZoneFromMappings(candidate.postalCode, mappings);
    if (resolution.kind === "unknown") {
      result.unchanged += 1;
      continue;
    }

    const lifecycle = lifecycleAfterZoneResolution(candidate.status, candidate.coldReason, resolution);
    const nextZoneId = resolution.kind === "matched" ? resolution.zoneId : null;
    const changed =
      candidate.zoneId !== nextZoneId ||
      candidate.status !== lifecycle.status ||
      candidate.coldReason !== lifecycle.coldReason;

    if (!changed) {
      result.unchanged += 1;
      continue;
    }

    await database.transaction(async (tx) => {
      await tx
        .update(leads)
        .set({
          zoneId: nextZoneId,
          status: lifecycle.status,
          coldReason: lifecycle.coldReason,
          updatedAt: new Date(),
        })
        .where(eq(leads.id, candidate.leadId));

      await tx.insert(auditEvents).values({
        leadId: candidate.leadId,
        actor: "zone-matcher",
        action: resolution.kind === "matched" ? "lead.zone_matched" : "lead.outside_service_area",
        metadata: {
          postalCode: resolution.postalCode,
          zoneId: resolution.zoneId,
          zoneName: resolution.zoneName,
          source: "backfill",
        },
      });
    });

    if (resolution.kind === "matched") result.matched += 1;
    else result.outside += 1;
  }

  return result;
}
