import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { Tier, Preferences } from "./preferences";

const DATA_URL = "https://api.travelpayouts.com/data/en";
const CACHE_DIR = path.join(process.cwd(), ".cache");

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

const CitySchema = z.object({ code: z.string(), name: z.string().nullable(), country_code: z.string() });

let byCode: Map<string, Airport> | undefined;
let citiesByCode: Map<string, z.infer<typeof CitySchema>> | undefined;
const countryNames = new Intl.DisplayNames(["en"], { type: "region" });

async function loadCachedJson(file: string): Promise<unknown> {
  const cacheFile = path.join(CACHE_DIR, file);
  try {
    return JSON.parse(await readFile(cacheFile, "utf8"));
  } catch {
    const res = await fetch(`${DATA_URL}/${file}`);
    if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
    const json = await res.json();
    await mkdir(CACHE_DIR, { recursive: true });
    await writeFile(cacheFile, JSON.stringify(json));
    return json;
  }
}

export async function getAirport(code: string): Promise<Airport | undefined> {
  if (!byCode) {
    const raw = z.array(z.unknown()).parse(await loadCachedJson("airports.json"));
    byCode = new Map();
    for (const item of raw) {
      const parsed = AirportSchema.safeParse(item);
      if (parsed.success) byCode.set(parsed.data.code, parsed.data);
    }
  }
  // Fare data can use city codes (e.g. LON) as well as airport codes (LHR).
  return byCode.get(code) ?? [...byCode.values()].find((a) => a.city_code === code && a.flightable);
}

const EUROPE = new Set(
  ("AD AL AT AX BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK " +
    "MT NL NO PL PT RO RS RU SE SI SJ SK SM UA VA XK").split(" "),
);

export async function isExotic(code: string): Promise<boolean> {
  const airport = await getAirport(code);
  return airport !== undefined && !EUROPE.has(airport.country_code);
}

export async function placeName(code: string): Promise<string> {
  if (!citiesByCode) {
    const raw = z.array(z.unknown()).parse(await loadCachedJson("cities.json"));
    citiesByCode = new Map();
    for (const item of raw) {
      const parsed = CitySchema.safeParse(item);
      if (parsed.success) citiesByCode.set(parsed.data.code, parsed.data);
    }
  }
  const city = citiesByCode.get(code) ?? citiesByCode.get((await getAirport(code))?.city_code ?? "");
  if (!city) return code;
  return `${city.name ?? code}, ${countryNames.of(city.country_code) ?? city.country_code}`;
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
