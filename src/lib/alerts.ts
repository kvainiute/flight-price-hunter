import { and, desc, eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { alertsSent } from "../db/schema";
import type { Pick } from "./agent/agent";
import { notify as defaultNotify, type Notification, type Notifier } from "./notifier";

export type SentAlert = { pick: Pick; previousPrice: number | null; notifier: Notifier };

async function lastAlertPrice(pick: Pick): Promise<number | null> {
  const db = await getDb();
  const [last] = await db
    .select({ price: alertsSent.price })
    .from(alertsSent)
    .where(
      and(
        eq(alertsSent.origin, pick.origin),
        eq(alertsSent.destination, pick.destination),
        eq(alertsSent.departDate, pick.departDate),
        eq(alertsSent.returnDate, pick.returnDate),
        eq(alertsSent.stops, pick.stops),
      ),
    )
    .orderBy(desc(alertsSent.sentAt))
    .limit(1);
  return last?.price ?? null;
}

const shortDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

export function toNotification(pick: Pick, previousPrice: number | null): Notification {
  const stops = pick.stops === 0 ? "direct" : pick.stops === 1 ? "1 stop" : `${pick.stops} stops`;
  return {
    title: `${pick.origin} to ${pick.destination}, ${pick.fare} EUR` + (previousPrice ? ` (was ${previousPrice})` : ""),
    subtitle: `${shortDate(pick.departDate)} to ${shortDate(pick.returnDate)}, ${stops}`,
    message: pick.reason,
    url: pick.bookingUrl,
    group: `fph-${pick.origin}-${pick.destination}-${pick.departDate}-${pick.returnDate}-${pick.stops}`,
  };
}

export async function sendAlerts(
  picks: Pick[],
  opts: { renotifyDropPct: number; runId: number; notify?: (n: Notification) => Promise<Notifier> },
): Promise<SentAlert[]> {
  const notify = opts.notify ?? defaultNotify;
  const db = await getDb();
  const sent: SentAlert[] = [];

  for (const pick of picks) {
    const previousPrice = await lastAlertPrice(pick);
    const cheaperEnough = previousPrice !== null && pick.fare <= previousPrice * (1 - opts.renotifyDropPct / 100);
    if (previousPrice !== null && !cheaperEnough) continue;

    try {
      const notifier = await notify(toNotification(pick, previousPrice));
      await db.insert(alertsSent).values({
        runId: opts.runId,
        origin: pick.origin,
        destination: pick.destination,
        departDate: pick.departDate,
        returnDate: pick.returnDate,
        stops: pick.stops,
        price: pick.fare,
        notifier,
        sentAt: new Date(),
      });
      sent.push({ pick, previousPrice, notifier });
    } catch (error) {
      console.warn(`[alerts] could not notify about ${pick.origin}->${pick.destination}:`, (error as Error).message);
    }
  }
  return sent;
}
