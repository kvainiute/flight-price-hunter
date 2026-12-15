import { sql } from "drizzle-orm";
import { getDb } from "../db/client";
import { priceObservations } from "../db/schema";
import type { Fare } from "./travelpayouts/client";

const CHUNK = 500;

export async function recordObservations(fares: Fare[], source: "travelpayouts" | "sample", now = new Date()) {
  if (fares.length === 0) return;
  const db = await getDb();
  const observedOn = now.toISOString().slice(0, 10);
  const rows = fares.map((f) => ({
    source,
    origin: f.origin,
    destination: f.destination,
    departDate: f.departDate,
    returnDate: f.returnDate,
    stops: f.stops,
    price: f.price,
    currency: "EUR",
    airline: f.airline,
    observedOn,
    observedAt: now,
  }));

  for (let i = 0; i < rows.length; i += CHUNK) {
    await db
      .insert(priceObservations)
      .values(rows.slice(i, i + CHUNK))
      .onConflictDoUpdate({
        target: [
          priceObservations.source,
          priceObservations.origin,
          priceObservations.destination,
          priceObservations.departDate,
          priceObservations.returnDate,
          priceObservations.stops,
          priceObservations.observedOn,
        ],
        set: {
          price: sql`min(${priceObservations.price}, excluded.price)`,
          airline: sql`case when excluded.price < ${priceObservations.price} then excluded.airline else ${priceObservations.airline} end`,
          observedAt: sql`excluded.observed_at`,
        },
      });
  }
}
