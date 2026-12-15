import { and, asc, eq, gte } from "drizzle-orm";
import { getDb } from "../db/client";
import { priceObservations } from "../db/schema";
import { median, percentile } from "./pricing";

type Source = "travelpayouts" | "sample";

export type RouteHistory = {
  observations: number;
  days: number;
  median: number;
  min: number;
  firstSeen: Map<string, { price: number; on: string }>;
  percentile: (p: number) => number;
};

export const fareKey = (f: { departDate: string; returnDate: string; stops: number }) =>
  `${f.departDate}|${f.returnDate}|${f.stops}`;

export async function getRouteHistory(args: {
  origin: string;
  destination: string;
  source: Source;
  lookbackDays: number;
  now: Date;
}): Promise<RouteHistory> {
  const since = new Date(args.now.getTime() - args.lookbackDays * 86_400_000).toISOString().slice(0, 10);
  const db = await getDb();
  const rows = await db
    .select({
      departDate: priceObservations.departDate,
      returnDate: priceObservations.returnDate,
      stops: priceObservations.stops,
      price: priceObservations.price,
      observedOn: priceObservations.observedOn,
    })
    .from(priceObservations)
    .where(
      and(
        eq(priceObservations.source, args.source),
        eq(priceObservations.origin, args.origin),
        eq(priceObservations.destination, args.destination),
        gte(priceObservations.observedOn, since),
      ),
    )
    .orderBy(asc(priceObservations.observedOn));

  const prices = rows.map((r) => r.price);
  const firstSeen = new Map<string, { price: number; on: string }>();
  for (const r of rows) {
    const key = fareKey(r);
    if (!firstSeen.has(key)) firstSeen.set(key, { price: r.price, on: r.observedOn });
  }

  return {
    observations: rows.length,
    days: new Set(rows.map((r) => r.observedOn)).size,
    median: median(prices),
    min: prices.reduce((a, b) => Math.min(a, b), NaN),
    firstSeen,
    percentile: (p) => percentile(prices, p),
  };
}
