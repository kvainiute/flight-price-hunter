import { execFile } from "node:child_process";
import { access, constants } from "node:fs/promises";
import { promisify } from "node:util";

const run = promisify(execFile);

export type Notification = {
  title: string;
  subtitle: string;
  message: string;
  url?: string;
  group?: string;
};

export type Notifier = "terminal-notifier" | "osascript";

// launchd starts jobs with a minimal PATH that does not include Homebrew.
const TERMINAL_NOTIFIER_PATHS = ["/opt/homebrew/bin/terminal-notifier", "/usr/local/bin/terminal-notifier"];

let terminalNotifier: Promise<string | undefined> | undefined;

function findTerminalNotifier(): Promise<string | undefined> {
  terminalNotifier ??= (async () => {
    for (const p of TERMINAL_NOTIFIER_PATHS) {
      try {
        await access(p, constants.X_OK);
        return p;
      } catch {}
    }
    try {
      const { stdout } = await run("/usr/bin/which", ["terminal-notifier"]);
      return stdout.trim() || undefined;
    } catch {
      return undefined;
    }
  })();
  return terminalNotifier;
}

export async function notify(n: Notification): Promise<Notifier> {
  const binary = await findTerminalNotifier();
  if (binary) {
    const args = ["-title", n.title, "-subtitle", n.subtitle, "-message", n.message];
    if (n.url) args.push("-open", n.url);
    if (n.group) args.push("-group", n.group);
    await run(binary, args);
    return "terminal-notifier";
  }

  await run("/usr/bin/osascript", [
    "-e", "on run argv",
    "-e", "display notification (item 1 of argv) with title (item 2 of argv) subtitle (item 3 of argv)",
    "-e", "end run",
    n.message, n.title, n.subtitle,
  ]);
  return "osascript";
}
