import { desc } from "drizzle-orm";
import { getDb } from "../src/db/client";
import { agentRuns } from "../src/db/schema";
import { loadPreferences } from "../src/lib/preferences";
import {
  installSchedule,
  LOG_FILE,
  nextScan,
  PLIST_PATH,
  PROJECT_ROOT,
  runScheduledScanNow,
  scheduleStatus,
  uninstallSchedule,
} from "../src/lib/schedule";

const command = process.argv[2];
const hh = (h: number) => `${String(h).padStart(2, "0")}:00`;

switch (command) {
  case "install": {
    const prefs = await loadPreferences();
    await installSchedule(prefs.scanHours);
    console.log(`Scheduled scans at ${prefs.scanHours.map(hh).join(", ")} (local time).`);
    console.log(`Next scan: ${nextScan(prefs.scanHours).toLocaleString("en-GB")}`);
    console.log(`Runs from: ${PROJECT_ROOT}`);
    console.log("If you move this folder or change Node version, run npm run schedule:install again.");
    console.log(`Log: ${LOG_FILE}`);
    break;
  }
  case "uninstall": {
    const wasLoaded = await uninstallSchedule();
    console.log(wasLoaded ? "Schedule removed." : "No schedule was installed.");
    break;
  }
  case "run-now": {
    await runScheduledScanNow();
    console.log(`Started a scan in the background. Follow it with: tail -f "${LOG_FILE}"`);
    break;
  }
  case "status": {
    const status = await scheduleStatus();
    if (!status.loaded) {
      console.log("Schedule is not installed. Run: npm run schedule:install");
    } else {
      const prefs = await loadPreferences();
      console.log(`Installed: ${PLIST_PATH}`);
      console.log(`State: ${status.state ?? "unknown"}, last exit code: ${status.lastExitCode ?? "none yet"}`);
      console.log(`Scan times: ${prefs.scanHours.map(hh).join(", ")}. Next: ${nextScan(prefs.scanHours).toLocaleString("en-GB")}`);
    }
    const db = await getDb();
    const runs = await db.select().from(agentRuns).orderBy(desc(agentRuns.startedAt)).limit(5);
    console.log(runs.length ? "\nRecent runs:" : "\nNo runs yet.");
    for (const r of runs) {
      const picks = Array.isArray(r.picks) ? r.picks.length : 0;
      console.log(`  #${r.id} ${r.startedAt.toLocaleString("en-GB")}  ${r.status}  ${picks} picks${r.sampleMode ? "  (sample data)" : ""}`);
    }
    break;
  }
  default:
    console.log("Usage: npm run schedule:<install|uninstall|status|run-now>");
    process.exit(1);
}
