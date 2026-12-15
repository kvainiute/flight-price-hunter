import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { Tier, Preferences } from "./preferences";

const AIRPORTS_URL = "https://api.travelpayouts.com/data/en/airports.json";
const CACHE_FILE = path.join(process.cwd(), ".cache", "airports.json");

const AirportSchema = z.object({
  code: z.string(),
  name: z.string().nullable(),
  city_code: z.string(),
  country_code: z.string(),
  iata_type: z.string(),
  flightable: z.boolean(),
  coordinates: z.object({ lat: z.number(), lon: z.number() }),
});
export type Airport = z.infer<typeof AirportSchema>;

let byCode: Map<string, Airport> | undefined;

async function loadAirportsJson(): Promise<unknown> {
  try {
    return JSON.parse(await readFile(CACHE_FILE, "utf8"));
  } catch {
    const res = await fetch(AIRPORTS_URL);
    if (!res.ok) throw new Error(`airports.json: HTTP ${res.status}`);
    const json = await res.json();
    await mkdir(path.dirname(CACHE_FILE), { recursive: true });
    await writeFile(CACHE_FILE, JSON.stringify(json));
    return json;
  }
}

export async function getAirport(code: string): Promise<Airport | undefined> {
  if (!byCode) {
    const raw = z.array(z.unknown()).parse(await loadAirportsJson());
    byCode = new Map();
    for (const item of raw) {
      const parsed = AirportSchema.safeParse(item);
      if (parsed.success) byCode.set(parsed.data.code, parsed.data);
    }
  }
  // Fare data can use city codes (e.g. LON) as well as airport codes (LHR).
  return byCode.get(code) ?? [...byCode.values()].find((a) => a.city_code === code && a.flightable);
}

export function greatCircleKm(a: Airport, b: Airport): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.coordinates.lat - a.coordinates.lat);
  const dLon = toRad(b.coordinates.lon - a.coordinates.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.coordinates.lat)) * Math.cos(toRad(b.coordinates.lat)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(h)));
}

export function tierForDistance(km: number, prefs: Preferences): Tier {
  if (km <= prefs.distanceTiers.shortMaxKm) return "short";
  if (km <= prefs.distanceTiers.mediumMaxKm) return "medium";
  return "long";
}

export async function distanceKm(from: string, to: string): Promise<number | undefined> {
  const [a, b] = await Promise.all([getAirport(from), getAirport(to)]);
  return a && b ? greatCircleKm(a, b) : undefined;
}
