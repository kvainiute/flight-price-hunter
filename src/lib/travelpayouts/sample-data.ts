import type { PricesForDatesParams, PricesForDatesResponse } from "./client";

// Made-up fares shaped like the API response, so the loop runs without a token.
const DESTINATIONS: Record<string, number> = {
  CPH: 70, BER: 60, BGY: 75, BCN: 110, CDG: 95, LTN: 65, FCO: 100, ATH: 140,
  AYT: 170, LIS: 160, TBS: 180, TFS: 230, DXB: 330, BKK: 560, JFK: 520,
};

const ORIGIN_FACTOR: Record<string, number> = { VNO: 1, KUN: 0.85, RIX: 0.82, WAW: 0.7 };

function seeded(...parts: string[]): () => number {
  let h = 2166136261;
  for (const ch of parts.join("|")) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

const ddmm = (iso: string) => iso.slice(8, 10) + iso.slice(5, 7);

export function samplePricesForDates({ origin, destination, month }: PricesForDatesParams): PricesForDatesResponse {
  const destinations = destination ? [destination] : Object.keys(DESTINATIONS);
  const data: PricesForDatesResponse["data"] = [];

  for (const dest of destinations) {
    const base = DESTINATIONS[dest];
    if (!base) continue;
    const rand = seeded(origin, dest, month);
    const count = destination ? 12 : 1;
    for (let i = 0; i < count; i++) {
      const day = 1 + Math.floor(rand() * 27);
      const nights = base > 300 ? 10 + Math.floor(rand() * 6) : base > 150 ? 5 + Math.floor(rand() * 4) : 2 + Math.floor(rand() * 3);
      const depart = new Date(`${month}-${String(day).padStart(2, "0")}T00:00:00Z`);
      const back = new Date(depart.getTime() + nights * 86_400_000);
      const stops = rand() < 0.5 ? 0 : rand() < 0.8 ? 1 : 2;
      const dip = rand() < 0.12 ? 0.55 : 1;
      const price = Math.round(base * (ORIGIN_FACTOR[origin] ?? 1) * (0.75 + rand() * 0.6) * (1 - stops * 0.08) * dip);
      const departIso = depart.toISOString().slice(0, 10);
      const backIso = back.toISOString().slice(0, 10);
      data.push({
        origin,
        destination: dest,
        price,
        airline: ["BT", "FR", "W6", "LO", "TK"][Math.floor(rand() * 5)],
        departure_at: `${departIso}T07:30:00+02:00`,
        return_at: `${backIso}T19:10:00+02:00`,
        transfers: stops,
        return_transfers: stops,
        link: `/search/${origin}${ddmm(departIso)}${dest}${ddmm(backIso)}1?sample=1`,
      });
    }
  }

  data.sort((a, b) => a.price - b.price);
  return { success: true, currency: "eur", data };
}
