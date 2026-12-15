import { anthropic } from "@ai-sdk/anthropic";
import { generateText, isStepCount, Output } from "ai";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client";
import { groundTransfers } from "../db/schema";

const MAX_AGE_MS = 30 * 86_400_000;

const ResearchSchema = z.object({
  costEur: z.number().min(0).describe("Typical one-way adult fare in EUR, cheapest common option"),
  hours: z.number().min(0).describe("Door-to-terminal time, including getting from the station to the airport"),
  mode: z.string().describe("Two to six words, for example: bus, train, bus + city bus. No operator names or prices."),
  backedBySearch: z
    .boolean()
    .describe("true only if costEur and hours come from search results you read; false if you estimated them yourself"),
});

export type GroundTransfer = typeof groundTransfers.$inferSelect | {
  fromCity: string;
  toAirport: string;
  costEur: 0;
  hours: 0;
  mode: "home airport";
  source: "home";
  checkedAt: Date;
};

const inflight = new Map<string, Promise<GroundTransfer>>();

async function research(fromCity: string, toAirport: string, withWebSearch: boolean) {
  const { output, sources } = await generateText({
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
  const { backedBySearch, ...found } = output;
  return { found, fromSearch: withWebSearch && backedBySearch && sources.length > 0 };
}

export async function getGroundTransfer(fromCity: string, homeAirport: string, toAirport: string): Promise<GroundTransfer> {
  const now = new Date();
  if (toAirport === homeAirport) {
    return { fromCity, toAirport, costEur: 0, hours: 0, mode: "home airport", source: "home", checkedAt: now };
  }

  const db = await getDb();
  const [cached] = await db
    .select()
    .from(groundTransfers)
    .where(and(eq(groundTransfers.fromCity, fromCity), eq(groundTransfers.toAirport, toAirport)));
  if (cached && now.getTime() - cached.checkedAt.getTime() < MAX_AGE_MS) return cached;

  const key = `${fromCity}->${toAirport}`;
  let pending = inflight.get(key);
  if (!pending) {
    pending = lookUp(fromCity, toAirport, now).finally(() => inflight.delete(key));
    inflight.set(key, pending);
  }
  return pending;
}

async function lookUp(fromCity: string, toAirport: string, now: Date): Promise<GroundTransfer> {
  let result: Awaited<ReturnType<typeof research>>;
  try {
    result = await research(fromCity, toAirport, true);
  } catch (error) {
    console.warn(`[transfers] web search failed for ${fromCity}->${toAirport}, using model estimate:`, (error as Error).message);
    result = await research(fromCity, toAirport, false);
  }

  const source: "web-search" | "model-estimate" = result.fromSearch ? "web-search" : "model-estimate";
  const row = { fromCity, toAirport, ...result.found, source, checkedAt: now };
  const db = await getDb();
  await db
    .insert(groundTransfers)
    .values(row)
    .onConflictDoUpdate({ target: [groundTransfers.fromCity, groundTransfers.toAirport], set: row });
  return row;
}
