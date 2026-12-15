CREATE TABLE `alerts_sent` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`run_id` integer,
	`origin` text NOT NULL,
	`destination` text NOT NULL,
	`depart_date` text NOT NULL,
	`return_date` text NOT NULL,
	`stops` integer NOT NULL,
	`price` real NOT NULL,
	`notifier` text NOT NULL,
	`sent_at` integer NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `agent_runs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `alerts_sent_fare_idx` ON `alerts_sent` (`origin`,`destination`,`depart_date`,`return_date`,`stops`);