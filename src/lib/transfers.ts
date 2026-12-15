import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { anthropic } from "@ai-sdk/anthropic";
import { generateText, isStepCount, Output } from "ai";
import { z } from "zod";
import { APP_DIR } from "./preferences";

const CACHE_FILE = path.join(APP_DIR, "transfers.json");
const MAX_AGE_MS = 30 * 86_400_000;

export const GroundTransferSchema = z.object({
  fromCity: z.string(),
  toAirport: z.string(),
  costEur: z.number().min(0).describe("Typical one-way adult fare in EUR, cheapest common option"),
  hours: z.number().min(0).describe("Door-to-terminal time, including getting from the station to the airport"),
  mode: z.string().describe("For example: bus, train, bus + airport train"),
  source: z.enum(["web-search", "model-estimate", "home"]),
  checkedAt: z.string(),
});
export type GroundTransfer = z.infer<typeof GroundTransferSchema>;

const ResearchSchema = GroundTransferSchema.pick({ costEur: true, hours: true, mode: true });
type Cache = Record<string, GroundTransfer>;

async function readCache(): Promise<Cache> {
  try {
    return z.record(z.string(), GroundTransferSchema).parse(JSON.parse(await readFile(CACHE_FILE, "utf8")));
  } catch {
    return {};
  }
}

let writeChain = Promise.resolve();
const inflight = new Map<string, Promise<GroundTransfer>>();

function saveToCache(key: string, transfer: GroundTransfer) {
  writeChain = writeChain.then(async () => {
    const cache = await readCache();
    cache[key] = transfer;
    await mkdir(path.dirname(CACHE_FILE), { recursive: true });
    await writeFile(CACHE_FILE, JSON.stringify(cache, null, 2));
  });
  return writeChain;
}

async function research(fromCity: string, toAirport: string, withWebSearch: boolean) {
  const { output } = await generateText({
    model: anthropic("claude-haiku-5-5"),
    tools: withWebSearch ? { web_search: anthropic.tools.webSearch_20260318({ maxUses: 3 }) } : undefined,
    stopWhen: isStepCount(4),
    output: Output.object({ schema: ResearchSchema }),
    prompt:
      `How much does a one-way trip from ${fromCity} city centre to ${toAirport} airport cost by public ground transport ` +
      `(bus or train), and how long does it take including the last leg to the terminal? ` +
      (withWebSearch
        ? "Search for current prices on the operators' own sites."
        : "Answer from your own knowledge.") +
      " Give the cheapest commonly used option.",
  });
  return output;
}

export async function getGroundTransfer(fromCity: string, homeAirport: string, toAirport: string): Promise<GroundTransfer> {
  const now = new Date();
  if (toAirport === homeAirport) {
    return { fromCity, toAirport, costEur: 0, hours: 0, mode: "home airport", source: "home", checkedAt: now.toISOString() };
  }

  const key = `${fromCity}->${toAirport}`;
  const cached = (await readCache())[key];
  if (cached && now.getTime() - Date.parse(cached.checkedAt) < MAX_AGE_MS) return cached;

  let pending = inflight.get(key);
  if (!pending) {
    pending = lookUp(fromCity, toAirport, key, now).finally(() => inflight.delete(key));
    inflight.set(key, pending);
  }
  return pending;
}

async function lookUp(fromCity: string, toAirport: string, key: string, now: Date): Promise<GroundTransfer> {
  let found: z.infer<typeof ResearchSchema>;
  let source: GroundTransfer["source"] = "web-search";
  try {
    found = await research(fromCity, toAirport, true);
  } catch (error) {
    console.warn(`[transfers] web search failed for ${key}, using model estimate:`, (error as Error).message);
    found = await research(fromCity, toAirport, false);
    source = "model-estimate";
  }

  const transfer = GroundTransferSchema.parse({ ...found, fromCity, toAirport, source, checkedAt: now.toISOString() });
  await saveToCache(key, transfer);
  return transfer;
}
