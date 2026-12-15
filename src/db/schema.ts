import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const priceObservations = sqliteTable(
  "price_observations",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    source: text("source", { enum: ["travelpayouts", "sample"] }).notNull(),
    origin: text("origin").notNull(),
    destination: text("destination").notNull(),
    departDate: text("depart_date").notNull(),
    returnDate: text("return_date").notNull(),
    stops: integer("stops").notNull(),
    price: real("price").notNull(),
    currency: text("currency").notNull(),
    airline: text("airline").notNull(),
    observedOn: text("observed_on").notNull(),
    observedAt: integer("observed_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [
    uniqueIndex("price_observations_daily_uq").on(
      t.source, t.origin, t.destination, t.departDate, t.returnDate, t.stops, t.observedOn,
    ),
    index("price_observations_route_idx").on(t.origin, t.destination, t.observedOn),
  ],
);

export const searchCache = sqliteTable("search_cache", {
  requestKey: text("request_key").primaryKey(),
  response: text("response", { mode: "json" }).notNull(),
  fetchedAt: integer("fetched_at", { mode: "timestamp_ms" }).notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
});

export const groundTransfers = sqliteTable(
  "ground_transfers",
  {
    fromCity: text("from_city").notNull(),
    toAirport: text("to_airport").notNull(),
    costEur: real("cost_eur").notNull(),
    hours: real("hours").notNull(),
    mode: text("mode").notNull(),
    source: text("source", { enum: ["web-search", "model-estimate"] }).notNull(),
    checkedAt: integer("checked_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.fromCity, t.toAirport] })],
);

export const agentRuns = sqliteTable("agent_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  status: text("status", { enum: ["running", "succeeded", "failed"] }).notNull(),
  model: text("model").notNull(),
  sampleMode: integer("sample_mode", { mode: "boolean" }).notNull(),
  startedAt: integer("started_at", { mode: "timestamp_ms" }).notNull(),
  finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
  steps: integer("steps"),
  stoppedBy: text("stopped_by"),
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  toolCalls: text("tool_calls", { mode: "json" }),
  picks: text("picks", { mode: "json" }),
  error: text("error"),
});

export const alertsSent = sqliteTable(
  "alerts_sent",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    runId: integer("run_id").references(() => agentRuns.id),
    origin: text("origin").notNull(),
    destination: text("destination").notNull(),
    departDate: text("depart_date").notNull(),
    returnDate: text("return_date").notNull(),
    stops: integer("stops").notNull(),
    price: real("price").notNull(),
    notifier: text("notifier", { enum: ["terminal-notifier", "osascript"] }).notNull(),
    sentAt: integer("sent_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("alerts_sent_fare_idx").on(t.origin, t.destination, t.departDate, t.returnDate, t.stops)],
);
