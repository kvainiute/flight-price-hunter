# Flight Price Hunter

A small AI agent that runs on your Mac, watches flight prices across flexible dates and destinations, and picks out the few trips that are genuinely good deals for you.

It answers questions like:

- "Where can I go cheaply in the next year?"
- "When is the cheapest time to fly to Lisbon?"

It is a personal, local tool: your preferences, cache and API keys stay on your machine. Clone it and run setup with your own home city and rules.

> **Status:** early but complete end to end: the agent scans on a schedule, judges deals against price history, saves everything to a local SQLite database, and sends a macOS notification for each new deal.

## How it works

Each run, the agent (Claude, through the [Vercel AI SDK](https://ai-sdk.dev)) works through a few steps with a small set of tools:

1. **Search anywhere** from each of your origin airports, across the whole search window (12 months by default).
2. **Look up ground transfers** from your home city to each non-home airport (bus or train cost and time), using web search. Results are cached for 30 days.
3. **Shortlist** the destinations that are cheapest compared with similar-length trips.
4. **Open the price calendar** for those routes and filter to the right trip length for the distance.
5. **Return up to 3 picks**, each with a one-line reason and a booking link, or nothing if nothing is a real deal.
6. **Notify** you about each new pick with a macOS notification. Clicking it opens the booking page.

The model decides *what to look at*. Code does all the math: the model never computes or copies a price, and it picks options by id, so a pick can't contain a made-up number or link.

### What counts as a deal

There is no fixed budget. Prices are judged against other trips:

- **Usual price** of a route = the median of every fare seen for it over the last 90 days, once the route has at least 7 days of history. Before that, the median of today's fares across the search window.
- A fare is a **deal** only if it is both:
  - in the cheapest 25% of that route's fares, and
  - cheaper than the median for similar trips from the same airport: same distance tier (short, medium or long haul), and destinations outside Europe are compared with each other.
- Picks are ranked by **effective price**:

  ```
  effective price = fare + ground transfer cost + stops x 15% of the usual price
  ```

  So a cheaper fare from an airport 8 hours away by bus, or one with two stops, has to beat the home airport by a real margin.
- **Price drops:** when a fare is cheaper than when it was first seen, the pick says so (for example "down 18% since 2 Jan").
- **Exoticness** (0 to 3) makes room for destinations outside Europe, since cheap European city breaks otherwise win every time:

  | Level | Effect |
  |---|---|
  | 0 | No preference |
  | 1 | A few exotic routes are always checked |
  | 2 | One of the 3 picks is kept for an exotic deal, when there is one |
  | 3 | Two of the 3 picks are kept for exotic deals |

  An exotic pick still has to pass the same deal rules.

The percentages, trip lengths, distance tiers, exoticness and the days of history needed are your preferences, set in `npm run setup`.

### Notifications

You get one notification per new deal (at most 3 per scan). A deal you were already told about only notifies again when it is at least 5% cheaper than last time (a preference), and the title shows the old price, for example "VNO to LIS, 75 EUR (was 94)".

### Flight data

Fares come from the [Travelpayouts / Aviasales Data API](https://www.travelpayouts.com/). These are **cached prices** that Aviasales users found in roughly the last 48 hours, not live quotes. Always confirm the price on the booking page.

Without a Travelpayouts token the app uses **made-up sample fares**, so you can try the agent loop straight away. Sample runs never send notifications.

## Requirements

- macOS (data is stored in `~/Library/Application Support`)
- Node.js 22 or later
- An [Anthropic API key](https://console.anthropic.com/). Web search must be enabled for your organization in the Console settings; without it, transfer costs fall back to the model's own estimate.
- Optional: a free Travelpayouts account (API token, and an affiliate marker for booking links)
- Optional: [terminal-notifier](https://github.com/julienXX/terminal-notifier) (`brew install terminal-notifier`), so clicking a notification opens the deal. Without it, notifications still show but do nothing when clicked.

## Getting started

```bash
git clone <this repo>
cd flight-price-hunter
npm install
cp .env.example .env.local
```

Fill in `.env.local`:

| Variable | Required | What it is |
|---|---|---|
| `ANTHROPIC_API_KEY` | yes | Runs the agent and the transfer lookup |
| `TRAVELPAYOUTS_TOKEN` | no | Real fares. Leave empty to use sample data |
| `TRAVELPAYOUTS_MARKER` | no | Your affiliate marker, added to booking links |

Then set your preferences once:

```bash
npm run setup
```

It asks for your home city and airport, other airports you'd travel to by bus or train, trip lengths, and deal rules. Run it again any time to change them; your current answers are suggested.

Run the agent:

```bash
npm run agent
```

It prints every tool call, the picks and token usage, and sends notifications for new deals. Add `-- --no-notify` to skip notifications while experimenting:

```bash
npm run agent -- --no-notify
```

To check notifications work on your Mac (macOS may ask for permission the first time):

```bash
npm run notify:test
```

## Scheduled scans

Install the schedule once, from a clone in a permanent folder (the schedule points at this folder):

```bash
npm run schedule:install
```

Scans run at 08:00, 12:00, 16:00 and 20:00 local time by default (change them in `npm run setup`, then run `schedule:install` again). If the Mac is asleep at a scan time, the scan runs once when it wakes; if it is shut down, that scan is skipped. A scheduled scan waits up to 2 minutes for the network after waking, and sends a notification if it fails.

macOS may show a "Background Items Added" notice the first time; the job appears under System Settings > General > Login Items & Extensions.

| Command | What it does |
|---|---|
| `npm run schedule:install` | Install or update the schedule |
| `npm run schedule:status` | Show whether it is installed, the next scan, and recent runs |
| `npm run schedule:run-now` | Start a scheduled scan now, exactly as launchd would |
| `npm run schedule:uninstall` | Remove the schedule |

Logs go to `~/Library/Logs/flight-price-hunter/scan.log` (also visible in Console.app). If you move the project folder or switch Node versions, run `schedule:install` again.

## Where your data lives

| File | Contents |
|---|---|
| `~/Library/Application Support/flight-price-hunter/preferences.json` | Your preferences from setup |
| `~/Library/Application Support/flight-price-hunter/data.db` | SQLite database: fares seen, API response cache, ground transfers, run log, notifications sent |
| `.cache/airports.json` (in the project) | Airport list with coordinates, downloaded once |

Nothing personal is stored in the repository. The database is created and migrated automatically on first run.

To browse it:

```bash
npm run db:studio
```

## Project layout

```
scripts/
  setup.ts                 interactive preferences setup
  run-agent.ts             runs one scan, prints the result and notifies
  test-notification.ts     sends a test notification
  schedule.ts              install, remove and inspect the launchd schedule
drizzle/                   SQL migrations (generated)
src/db/
  schema.ts                database tables
  client.ts                opens the database and applies migrations
src/lib/
  paths.ts                 where local data is stored
  preferences.ts           preferences schema, defaults, load and save
  observations.ts          saves every fare seen, one row per fare per day
  history.ts               route price history and first-seen prices
  scan.ts                  runs the agent, logs the run and sends alerts
  alerts.ts                decides which picks to notify about
  notifier.ts              macOS notifications (terminal-notifier or built-in)
  schedule.ts              launchd job definition and launchctl helpers
  pricing.ts               percentiles, effective price, month helpers
  geo.ts                   airports, place names, distance tiers, inside or outside Europe
  transfers.ts             ground transfer lookup with web search and cache
  travelpayouts/
    client.ts              Data API client and response validation
    sample-data.ts         made-up fares for running without a token
  agent/
    tools.ts               the agent's tools
    agent.ts               the agent loop, instructions and output validation
```

## Roadmap

1. ~~Agent loop with sample data~~
2. ~~Local SQLite database (Drizzle): store fares, runs and transfers~~
3. ~~Price history: judge deals against prices seen over time, not just the current snapshot~~
4. ~~Native macOS notifications for new deals, without repeats~~
5. ~~Scheduled scans with launchd~~
6. Maybe: a menu bar app

## Development

```bash
npm run typecheck
npm run db:generate   # after changing src/db/schema.ts, creates a new migration
```

## License

[MIT](LICENSE)
