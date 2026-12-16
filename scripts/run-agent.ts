import { lookup } from "node:dns/promises";
import { existsSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const { runScan } = await import("../src/lib/scan");
const { loadPreferences } = await import("../src/lib/preferences");
const { isSampleMode } = await import("../src/lib/travelpayouts/client");
const { notify: sendNotification } = await import("../src/lib/notifier");

const scheduled = process.argv.includes("--scheduled");
const notify = !process.argv.includes("--no-notify");

async function waitForNetwork(maxWaitMs = 120_000): Promise<boolean> {
  const deadline = Date.now() + maxWaitMs;
  for (;;) {
    try {
      await lookup("api.anthropic.com");
      return true;
    } catch {
      if (Date.now() > deadline) return false;
      await sleep(10_000);
    }
  }
}

async function fail(message: string): Promise<never> {
  console.error(message);
  if (scheduled) {
    await sendNotification({ title: "Flight Price Hunter", subtitle: "Scheduled scan failed", message }).catch(() => {});
  }
  process.exit(1);
}

if (scheduled) {
  console.log(`\n=== Scheduled scan ${new Date().toLocaleString("en-GB")} ===`);
  if (!(await waitForNetwork())) await fail("No network after 2 minutes, skipping this scan.");
}
if (!process.env.ANTHROPIC_API_KEY) await fail("ANTHROPIC_API_KEY is missing. Add it to .env.local");
if (isSampleMode()) console.log("No TRAVELPAYOUTS_TOKEN: using made-up sample fares.\n");

const run = await runScan(await loadPreferences(), { notify }).catch((error: Error) => fail(`Scan failed: ${error.message}`));

console.log("Tool calls:");
for (const call of run.toolCalls) console.log(`  step ${call.step}: ${call.tool} ${JSON.stringify(call.input)}`);

console.log(`\nPicks (${run.result.picks.length}):`);
for (const [i, p] of run.result.picks.entries()) {
  console.log(`\n${i + 1}. ${p.origin} -> ${p.destination}, ${p.departDate} to ${p.returnDate}${p.exotic ? " (outside Europe)" : ""}`);
  console.log(
    `   fare ${p.fare} EUR, usual ${p.usualPrice} EUR (${p.usualPriceBasis}), effective ${p.effectivePrice} EUR, stops ${p.stops}`,
  );
  if (p.priceDropPct) console.log(`   down ${p.priceDropPct}% from ${p.firstSeenPrice} EUR on ${p.firstSeenOn}`);
  console.log(`   ${p.reason}`);
  console.log(`   ${p.bookingUrl}`);
}

console.log(
  `\nRun #${run.runId}: ${run.steps} steps, ${run.inputTokens} in / ${run.outputTokens} out tokens, ` +
    `stopped by ${run.stoppedBy}, ${(run.durationMs / 1000).toFixed(1)}s`,
);

if (!notify) console.log("Notifications off (--no-notify).");
else if (isSampleMode()) console.log("Sample fares: no notifications sent.");
else if (run.alerts.length === 0) console.log("No new deals to notify about.");
else for (const a of run.alerts) console.log(`Notified (${a.notifier}): ${a.pick.origin} -> ${a.pick.destination} ${a.pick.fare} EUR`);
