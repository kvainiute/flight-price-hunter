import { eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { agentRuns } from "../db/schema";
import { AGENT_MODEL, runAgent, type AgentRun } from "./agent/agent";
import type { Preferences } from "./preferences";
import { isSampleMode } from "./travelpayouts/client";

export async function runScan(prefs: Preferences): Promise<AgentRun & { runId: number }> {
  const db = await getDb();
  const [{ id: runId }] = await db
    .insert(agentRuns)
    .values({ status: "running", model: AGENT_MODEL, sampleMode: isSampleMode(), startedAt: new Date() })
    .returning({ id: agentRuns.id });

  try {
    const run = await runAgent(prefs);
    await db
      .update(agentRuns)
      .set({
        status: "succeeded",
        finishedAt: new Date(),
        steps: run.steps,
        stoppedBy: run.stoppedBy,
        inputTokens: run.inputTokens,
        outputTokens: run.outputTokens,
        toolCalls: run.toolCalls,
        picks: run.result.picks,
      })
      .where(eq(agentRuns.id, runId));
    return { ...run, runId };
  } catch (error) {
    await db
      .update(agentRuns)
      .set({ status: "failed", finishedAt: new Date(), error: String((error as Error).stack ?? error) })
      .where(eq(agentRuns.id, runId));
    throw error;
  }
}
