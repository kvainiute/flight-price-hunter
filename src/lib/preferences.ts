import { mkdir, readFile, writeFile } from "node:fs/promises";
import { z } from "zod";
import { APP_DIR, PREFERENCES_FILE } from "./paths";

export const TierSchema = z.enum(["short", "medium", "long"]);
export type Tier = z.infer<typeof TierSchema>;

const iata = z.string().length(3).toUpperCase();

export const PreferencesSchema = z.object({
  homeCity: z.object({ name: z.string().min(1), airport: iata }),
  origins: z.array(iata).min(1),
  searchWindowMonths: z.number().int().min(1).max(12),
  distanceTiers: z
    .object({ shortMaxKm: z.number().positive(), mediumMaxKm: z.number().positive() })
    .refine((t) => t.shortMaxKm < t.mediumMaxKm, "shortMaxKm must be below mediumMaxKm"),
  tripNights: z.record(
    TierSchema,
    z.object({ min: z.number().int().min(1), max: z.number().int().min(1) }).refine((n) => n.min <= n.max, "min must be <= max"),
  ),
  stopPenaltyPctOfUsual: z.number().min(0).max(100),
  dealPercentile: z.number().min(1).max(50),
  followedDestinations: z.array(iata),
  minHistoryDays: z.number().int().min(1).default(7),
  historyLookbackDays: z.number().int().min(7).default(90),
  renotifyDropPct: z.number().min(0).max(100).default(5),
  scanHours: z.array(z.number().int().min(0).max(23)).min(1).default([8, 12, 16, 20]),
  exoticness: z.number().int().min(0).max(3).default(0),
});
export type Preferences = z.infer<typeof PreferencesSchema>;

export const DEFAULT_PREFERENCES: Omit<Preferences, "homeCity" | "origins"> = {
  searchWindowMonths: 12,
  distanceTiers: { shortMaxKm: 1500, mediumMaxKm: 4000 },
  tripNights: {
    short: { min: 2, max: 4 },
    medium: { min: 6, max: 8 },
    long: { min: 10, max: 16 },
  },
  stopPenaltyPctOfUsual: 15,
  dealPercentile: 25,
  followedDestinations: [],
  minHistoryDays: 7,
  historyLookbackDays: 90,
  renotifyDropPct: 5,
  scanHours: [8, 12, 16, 20],
  exoticness: 1,
};

export { PREFERENCES_FILE };

export async function loadPreferences(): Promise<Preferences> {
  let raw: string;
  try {
    raw = await readFile(PREFERENCES_FILE, "utf8");
  } catch {
    throw new Error(`No preferences yet. Run: npm run setup`);
  }
  return PreferencesSchema.parse(JSON.parse(raw));
}

export async function loadExistingPreferences(): Promise<Preferences | undefined> {
  try {
    return await loadPreferences();
  } catch {
    return undefined;
  }
}

export async function savePreferences(prefs: Preferences): Promise<void> {
  const valid = PreferencesSchema.parse(prefs);
  await mkdir(APP_DIR, { recursive: true });
  await writeFile(PREFERENCES_FILE, JSON.stringify(valid, null, 2) + "\n");
}
