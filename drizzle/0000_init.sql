CREATE TABLE `agent_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`status` text NOT NULL,
	`model` text NOT NULL,
	`sample_mode` integer NOT NULL,
	`started_at` integer NOT NULL,
	`finished_at` integer,
	`steps` integer,
	`stopped_by` text,
	`input_tokens` integer,
	`output_tokens` integer,
	`tool_calls` text,
	`picks` text,
	`error` text
);
--> statement-breakpoint
CREATE TABLE `ground_transfers` (
	`from_city` text NOT NULL,
	`to_airport` text NOT NULL,
	`cost_eur` real NOT NULL,
	`hours` real NOT NULL,
	`mode` text NOT NULL,
	`source` text NOT NULL,
	`checked_at` integer NOT NULL,
	PRIMARY KEY(`from_city`, `to_airport`)
);
--> statement-breakpoint
CREATE TABLE `price_observations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source` text NOT NULL,
	`origin` text NOT NULL,
	`destination` text NOT NULL,
	`depart_date` text NOT NULL,
	`return_date` text NOT NULL,
	`stops` integer NOT NULL,
	`price` real NOT NULL,
	`currency` text NOT NULL,
	`airline` text NOT NULL,
	`observed_on` text NOT NULL,
	`observed_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `price_observations_daily_uq` ON `price_observations` (`source`,`origin`,`destination`,`depart_date`,`return_date`,`stops`,`observed_on`);--> statement-breakpoint
CREATE INDEX `price_observations_route_idx` ON `price_observations` (`origin`,`destination`,`observed_on`);--> statement-breakpoint
CREATE TABLE `search_cache` (
	`request_key` text PRIMARY KEY NOT NULL,
	`response` text NOT NULL,
	`fetched_at` integer NOT NULL,
	`expires_at` integer NOT NULL
);
