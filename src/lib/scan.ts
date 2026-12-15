import { eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { agentRuns } from "../db/schema";
import { AGENT_MODEL, runAgent, type AgentRun } from "./agent/agent";
import { sendAlerts, type SentAlert } from "./alerts";
import type { Preferences } from "./preferences";
import { isSampleMode } from "./travelpayouts/client";

export async function runScan(
  prefs: Preferences,
  opts: { notify: boolean } = { notify: true },
): Promise<AgentRun & { runId: number; alerts: SentAlert[] }> {
  const sampleMode = isSampleMode();
  const db = await getDb();
  const [{ id: runId }] = await db
    .insert(agentRuns)
    .values({ status: "running", model: AGENT_MODEL, sampleMode, startedAt: new Date() })
    .returning({ id: agentRuns.id });

  let run: AgentRun;
  try {
    run = await runAgent(prefs);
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
  } catch (error) {
    await db
      .update(agentRuns)
      .set({ status: "failed", finishedAt: new Date(), error: String((error as Error).stack ?? error) })
      .where(eq(agentRuns.id, runId));
    throw error;
  }

  const alerts = opts.notify && !sampleMode ? await sendAlerts(run.result.picks, { renotifyDropPct: prefs.renotifyDropPct, runId }) : [];
  return { ...run, runId, alerts };
}
