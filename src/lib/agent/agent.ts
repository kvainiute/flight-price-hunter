import { anthropic } from "@ai-sdk/anthropic";
import { isStepCount, Output, ToolLoopAgent, type StopCondition } from "ai";
import { z } from "zod";
import type { Preferences } from "../preferences";
import { monthsAhead } from "../pricing";
import { createTools, type TripOption } from "./tools";

export const AGENT_MODEL = "claude-haiku-5-5";
const MAX_STEPS = 15;
const MAX_TOTAL_TOKENS = 200_000;

export const PickSchema = z.object({
  origin: z.string(),
  destination: z.string(),
  departDate: z.string(),
  returnDate: z.string(),
  fare: z.number(),
  effectivePrice: z.number(),
  stops: z.number().int(),
  usualPrice: z.number(),
  usualPriceBasis: z.enum(["history", "snapshot"]),
  firstSeenPrice: z.number().nullable(),
  firstSeenOn: z.string().nullable(),
  priceDropPct: z.number().nullable(),
  exotic: z.boolean().default(false),
  reason: z.string(),
  bookingUrl: z.string().url(),
});
export const RunResultSchema = z.object({ picks: z.array(PickSchema).max(3) });
export type Pick = z.infer<typeof PickSchema>;

const AgentAnswerSchema = z.object({
  picks: z
    .array(
      z.object({
        optionId: z.string().describe("optionId copied exactly from a getPriceCalendar result"),
        reason: z.string().max(200).describe("One sentence for the email. No em dashes."),
      }),
    )
    .max(6),
});

const MAX_PICKS = 3;
const RESERVED_EXOTIC_PICKS = [0, 0, 1, 2];

const INSTRUCTIONS = `You find genuinely good flight deals for one traveller. Their preferences are in the prompt. Prices come from tools; never invent or recompute numbers.

How to work:
1. In one step, call searchCheapest (no destination) for every origin, getGroundTransfer for every origin, and searchCheapest with a destination for each followed destination.
2. Pick the 3 to 6 most promising routes overall: the ones furthest below the median of similar trips. Routes marked exotic (outside Europe) are compared with other exotic routes. When exoticness in the preferences is 1 or more, also add the 2 most promising exotic routes, even if others look cheaper.
3. In one step, call getPriceCalendar for each of them (the same destination may be checked from more than one origin).
4. Answer with up to 6 candidates, best first, using optionIds from getPriceCalendar. Code keeps the best 3 and may hold places for exotic deals, so list every exotic option with isDeal: true among your candidates.

Rules for picks:
- Only options with isDeal: true. An empty list is a good answer when nothing is a real deal.
- Rank by effectivePrice. Prefer the home airport: a non-home origin must save clearly more than its transfer cost, and a long ground trip (several hours) needs a big saving.
- Fewer stops is better; this is already priced into effectivePrice.
- At most one pick per destination.
- Each reason: one plain sentence that names the place as given in "place" (never guess a name from the code), saying why it is good (for example how far below the usual price it is), and mention the ground transfer when the origin is not the home airport. No em dashes.
- If an option has priceDropPct, mention the drop and since when (firstSeenOn), for example "down 18% since 2 Jan".
- When usualPriceBasis is "snapshot", the route has little history yet: do not call the usual price "usual for this route", say "compared with other dates".`;

export function choosePicks<T extends { option: { exotic: boolean } }>(candidates: T[], exoticness: number): T[] {
  const reserved = candidates.filter((c) => c.option.exotic).slice(0, RESERVED_EXOTIC_PICKS[exoticness]);
  const chosen = [...reserved, ...candidates.filter((c) => !reserved.includes(c))].slice(0, MAX_PICKS);
  return candidates.filter((c) => chosen.includes(c));
}

export type AgentRun = {
  result: z.infer<typeof RunResultSchema>;
  steps: number;
  toolCalls: { step: number; tool: string; input: unknown }[];
  inputTokens: number;
  outputTokens: number;
  stoppedBy: string;
  durationMs: number;
};

const tokenBudgetSpent: StopCondition<any> = ({ steps }) =>
  steps.reduce((sum, s) => sum + (s.usage.inputTokens ?? 0) + (s.usage.outputTokens ?? 0), 0) > MAX_TOTAL_TOKENS;

export async function runAgent(prefs: Preferences, now = new Date()): Promise<AgentRun> {
  const started = Date.now();
  const { tools, options } = createTools(prefs, now);

  const agent = new ToolLoopAgent({
    model: anthropic(AGENT_MODEL),
    instructions: INSTRUCTIONS,
    tools,
    stopWhen: [isStepCount(MAX_STEPS), tokenBudgetSpent],
    output: Output.object({ schema: AgentAnswerSchema }),
  });

  const res = await agent.generate({
    prompt:
      `Today is ${now.toISOString().slice(0, 10)}. Search months: ${monthsAhead(now, prefs.searchWindowMonths).join(", ")}.\n` +
      `Preferences:\n${JSON.stringify(prefs, null, 2)}`,
  });

  const candidates: { option: TripOption; reason: string }[] = [];
  for (const { optionId, reason } of res.output.picks) {
    const option = options.get(optionId);
    if (!option) {
      console.warn(`[agent] dropped unknown optionId ${optionId}`);
      continue;
    }
    if (!option.isDeal) {
      console.warn(`[agent] dropped ${optionId}: not a deal by the rules`);
      continue;
    }
    if (candidates.some((c) => c.option.destination === option.destination)) continue;
    candidates.push({ option, reason });
  }

  const picks: Pick[] = [];
  for (const { option, reason } of choosePicks(candidates, prefs.exoticness)) {
    picks.push({
      origin: option.origin,
      destination: option.destination,
      departDate: option.departDate,
      returnDate: option.returnDate,
      fare: option.fare,
      effectivePrice: option.effectivePrice,
      stops: option.stops,
      usualPrice: option.usualPrice,
      usualPriceBasis: option.usualPriceBasis,
      firstSeenPrice: option.firstSeenPrice,
      firstSeenOn: option.firstSeenOn,
      priceDropPct: option.priceDropPct,
      exotic: option.exotic,
      reason,
      bookingUrl: option.bookingUrl,
    });
  }

  return {
    result: RunResultSchema.parse({ picks }),
    steps: res.steps.length,
    toolCalls: res.steps.flatMap((s, i) => s.toolCalls.map((c) => ({ step: i + 1, tool: c.toolName, input: c.input }))),
    inputTokens: res.totalUsage.inputTokens ?? 0,
    outputTokens: res.totalUsage.outputTokens ?? 0,
    stoppedBy: String(res.stoppedBy),
    durationMs: Date.now() - started,
  };
}
