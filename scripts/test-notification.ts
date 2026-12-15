import { notify } from "../src/lib/notifier";

const notifier = await notify({
  title: "Flight Price Hunter",
  subtitle: "Test notification",
  message: "If you can see this, deal notifications will work. Click to open Aviasales.",
  url: "https://www.aviasales.com",
  group: "fph-test",
});

console.log(`Sent with ${notifier}.`);
if (notifier === "osascript") {
  console.log("Install terminal-notifier (brew install terminal-notifier) so clicking a notification opens the deal.");
}
console.log("Nothing showed up? Check System Settings > Notifications for terminal-notifier or Script Editor.");
