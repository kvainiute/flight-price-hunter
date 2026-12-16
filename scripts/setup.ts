import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

const { getAirport } = await import("../src/lib/geo");
const { DEFAULT_PREFERENCES, PREFERENCES_FILE, loadExistingPreferences, savePreferences } = await import(
  "../src/lib/preferences"
);

const rl = createInterface({ input, output });
const lines = rl[Symbol.asyncIterator]();
const current = await loadExistingPreferences();
const base = { ...DEFAULT_PREFERENCES, ...current };

async function ask(question: string, fallback?: string): Promise<string> {
  for (;;) {
    output.write(fallback ? `${question} [${fallback}]: ` : `${question}: `);
    const next = await lines.next();
    if (next.done) throw new Error("Setup cancelled");
    const answer = String(next.value).trim();
    if (answer) return answer;
    if (fallback !== undefined) return fallback;
  }
}

async function askAirports(question: string, fallback: string[], allowEmpty: boolean): Promise<string[]> {
  for (;;) {
    const answer = await ask(question, fallback.join(", ") || (allowEmpty ? "none" : undefined));
    const codes = answer === "none" ? [] : answer.split(/[\s,]+/).filter(Boolean).map((c) => c.toUpperCase());
    const unknown: string[] = [];
    for (const code of codes) {
      const airport = await getAirport(code);
      if (airport) console.log(`  ${code}: ${airport.name ?? airport.city_code}, ${airport.country_code}`);
      else unknown.push(code);
    }
    if (unknown.length === 0 && (allowEmpty || codes.length > 0)) return codes;
    if (unknown.length) console.log(`  Unknown code(s): ${unknown.join(", ")}. Try again.`);
  }
}

async function askNumber(question: string, fallback: number): Promise<number> {
  for (;;) {
    const n = Number(await ask(question, String(fallback)));
    if (Number.isFinite(n)) return n;
    console.log("  Please enter a number.");
  }
}

async function askLevel(question: string, fallback: number, max: number): Promise<number> {
  for (;;) {
    const n = Number(await ask(question, String(fallback)));
    if (Number.isInteger(n) && n >= 0 && n <= max) return n;
    console.log(`  Enter a whole number from 0 to ${max}.`);
  }
}

async function askRange(question: string, fallback: { min: number; max: number }) {
  for (;;) {
    const match = (await ask(question, `${fallback.min}-${fallback.max}`)).match(/^(\d+)\s*-\s*(\d+)$/);
    if (match && Number(match[1]) <= Number(match[2])) return { min: Number(match[1]), max: Number(match[2]) };
    console.log("  Use the form 2-4.");
  }
}

async function askHours(question: string, fallback: number[]): Promise<number[]> {
  for (;;) {
    const hours = (await ask(question, fallback.join(", "))).split(/[\s,]+/).filter(Boolean).map(Number);
    if (hours.length > 0 && hours.every((h) => Number.isInteger(h) && h >= 0 && h <= 23)) {
      return [...new Set(hours)].sort((a, b) => a - b);
    }
    console.log("  Use whole hours from 0 to 23, for example 8, 12, 16, 20.");
  }
}

console.log(current ? `Updating ${PREFERENCES_FILE}\n` : "First-time setup. Press Enter to accept a suggestion in [brackets].\n");

const cityName = await ask("Home city", current?.homeCity.name);
const [homeAirport] = await askAirports("Home airport (IATA code)", current ? [current.homeCity.airport] : [], false);
const otherOrigins = await askAirports(
  "Other airports you would travel to by bus or train (comma separated)",
  current?.origins.filter((o) => o !== homeAirport) ?? [],
  true,
);

console.log("\nTrip length in nights, by flight distance:");
const tripNights = {
  short: await askRange(`  Short-haul (up to ${base.distanceTiers.shortMaxKm} km)`, base.tripNights.short),
  medium: await askRange(`  Medium-haul (up to ${base.distanceTiers.mediumMaxKm} km)`, base.tripNights.medium),
  long: await askRange("  Long-haul", base.tripNights.long),
};

console.log("");
const searchWindowMonths = await askNumber("How many months ahead to search (1-12)", base.searchWindowMonths);
const stopPenaltyPctOfUsual = await askNumber("Penalty per stop, as % of the route's usual price", base.stopPenaltyPctOfUsual);
const dealPercentile = await askNumber("A deal must be in the cheapest N% of the route's fares. N", base.dealPercentile);
const minHistoryDays = await askNumber("Days of price history a route needs before it is trusted", base.minHistoryDays);
const renotifyDropPct = await askNumber("Notify again about a deal when it gets this % cheaper", base.renotifyDropPct);
const scanHours = await askHours("Scan at these hours, local time (comma separated)", base.scanHours);
console.log(
  "\nExoticness, for destinations outside Europe:\n" +
    "  0 = no preference\n" +
    "  1 = always look at a few exotic routes\n" +
    "  2 = keep one of the 3 picks for an exotic deal when there is one\n" +
    "  3 = keep two of the 3 picks for exotic deals",
);
const exoticness = await askLevel("Exoticness (0-3)", base.exoticness, 3);
const followedDestinations = await askAirports("Destinations to always check (comma separated)", base.followedDestinations, true);

rl.close();

await savePreferences({
  homeCity: { name: cityName, airport: homeAirport },
  origins: [homeAirport, ...otherOrigins.filter((o) => o !== homeAirport)],
  searchWindowMonths,
  distanceTiers: base.distanceTiers,
  tripNights,
  stopPenaltyPctOfUsual,
  dealPercentile,
  followedDestinations,
  minHistoryDays,
  historyLookbackDays: base.historyLookbackDays,
  renotifyDropPct,
  scanHours,
  exoticness,
});
console.log(`\nSaved to ${PREFERENCES_FILE}`);
console.log("If the schedule is installed, run npm run schedule:install again to apply new scan times.");
