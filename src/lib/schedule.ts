import { execFile } from "node:child_process";
import { access, constants, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);

export const LABEL = "com.flightpricehunter.scan";
export const PLIST_PATH = path.join(os.homedir(), "Library", "LaunchAgents", `${LABEL}.plist`);
export const LOG_FILE = path.join(os.homedir(), "Library", "Logs", "flight-price-hunter", "scan.log");
export const PROJECT_ROOT = fileURLToPath(new URL("../..", import.meta.url));

const domain = () => `gui/${process.getuid!()}`;

const xml = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

export function buildPlist(args: { scanHours: number[]; nodePath: string; projectRoot: string; logFile: string }): string {
  const programArguments = [
    args.nodePath,
    path.join(args.projectRoot, "node_modules", "tsx", "dist", "cli.mjs"),
    path.join(args.projectRoot, "scripts", "run-agent.ts"),
    "--scheduled",
  ];
  const intervals = args.scanHours
    .map((h) => `    <dict><key>Hour</key><integer>${h}</integer><key>Minute</key><integer>0</integer></dict>`)
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${programArguments.map((a) => `    <string>${xml(a)}</string>`).join("\n")}
  </array>
  <key>WorkingDirectory</key>
  <string>${xml(args.projectRoot)}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
  </dict>
  <key>StartCalendarInterval</key>
  <array>
${intervals}
  </array>
  <key>ProcessType</key>
  <string>Background</string>
  <key>StandardOutPath</key>
  <string>${xml(args.logFile)}</string>
  <key>StandardErrorPath</key>
  <string>${xml(args.logFile)}</string>
</dict>
</plist>
`;
}

// Homebrew's Cellar path changes on every upgrade; its opt/ symlink does not.
export async function stableNodePath(execPath = process.execPath): Promise<string> {
  const match = execPath.match(/^(.*)\/Cellar\/([^/]+)\/[^/]+\/bin\/node$/);
  if (!match) return execPath;
  const optPath = `${match[1]}/opt/${match[2]}/bin/node`;
  try {
    await access(optPath, constants.X_OK);
    return optPath;
  } catch {
    return execPath;
  }
}

async function isLoaded(): Promise<boolean> {
  try {
    await run("/bin/launchctl", ["print", `${domain()}/${LABEL}`]);
    return true;
  } catch {
    return false;
  }
}

export async function installSchedule(scanHours: number[]): Promise<void> {
  const nodePath = await stableNodePath();
  const plist = buildPlist({ scanHours, nodePath, projectRoot: PROJECT_ROOT, logFile: LOG_FILE });
  await mkdir(path.dirname(PLIST_PATH), { recursive: true });
  await mkdir(path.dirname(LOG_FILE), { recursive: true });
  await writeFile(PLIST_PATH, plist);
  await run("/usr/bin/plutil", ["-lint", PLIST_PATH]);
  if (await isLoaded()) await run("/bin/launchctl", ["bootout", `${domain()}/${LABEL}`]);
  await run("/bin/launchctl", ["bootstrap", domain(), PLIST_PATH]);
}

export async function uninstallSchedule(): Promise<boolean> {
  const loaded = await isLoaded();
  if (loaded) await run("/bin/launchctl", ["bootout", `${domain()}/${LABEL}`]);
  await rm(PLIST_PATH, { force: true });
  return loaded;
}

export async function runScheduledScanNow(): Promise<void> {
  await run("/bin/launchctl", ["kickstart", `${domain()}/${LABEL}`]);
}

export async function scheduleStatus(): Promise<{ loaded: boolean; state?: string; lastExitCode?: string }> {
  try {
    const { stdout } = await run("/bin/launchctl", ["print", `${domain()}/${LABEL}`]);
    return {
      loaded: true,
      state: stdout.match(/^\s*state = (.+)$/m)?.[1],
      lastExitCode: stdout.match(/^\s*last exit code = (.+)$/m)?.[1],
    };
  } catch {
    return { loaded: false };
  }
}

export function nextScan(scanHours: number[], now = new Date()): Date {
  for (let day = 0; day < 2; day++) {
    for (const hour of [...scanHours].sort((a, b) => a - b)) {
      const t = new Date(now);
      t.setDate(now.getDate() + day);
      t.setHours(hour, 0, 0, 0);
      if (t > now) return t;
    }
  }
  throw new Error("scanHours is empty");
}
