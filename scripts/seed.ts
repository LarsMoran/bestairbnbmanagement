import { getDb } from "@/lib/db/client";
import { services, zonePostalCodes, zoneServices, zones } from "@/lib/db/schema";

async function seed() {
  const db = getDb();

  await db.transaction(async (tx) => {
    const [zone] = await tx
      .insert(zones)
      .values({ name: "Demo Coastal Zone" })
      .onConflictDoUpdate({ target: zones.name, set: { active: true } })
      .returning();

    const [service] = await tx
      .insert(services)
      .values({
        name: "Full-service property management",
        description: "Guest communication, pricing, turnovers, and property care.",
      })
      .onConflictDoUpdate({
        target: services.name,
        set: { active: true },
      })
      .returning();

    if (!zone || !service) throw new Error("Failed to seed zone or service");

    await tx.insert(zonePostalCodes).values({ zoneId: zone.id, postalCode: "90210" }).onConflictDoNothing();
    await tx.insert(zoneServices).values({ zoneId: zone.id, serviceId: service.id }).onConflictDoNothing();
  });
}

seed()
  .then(() => {
    console.info("Seed complete");
    process.exit(0);
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
