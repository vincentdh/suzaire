CREATE TABLE `offer_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`offer_id` integer NOT NULL,
	`at` text NOT NULL,
	`kind` text NOT NULL,
	`data` text NOT NULL,
	`actor` text,
	FOREIGN KEY (`offer_id`) REFERENCES `offers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `offer_events_offer` ON `offer_events` (`offer_id`);--> statement-breakpoint
CREATE TABLE `offers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`employer` text NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`url` text,
	`source` text,
	`language` text,
	`location` text,
	`work_mode` text,
	`job_type` text,
	`salary_min` integer,
	`salary_max` integer,
	`status` text DEFAULT 'new' NOT NULL,
	`seen_at` text,
	`updated_at` text NOT NULL,
	`folder` text,
	`notes` text DEFAULT '' NOT NULL,
	`blocker` text,
	`sent_at` text
);
--> statement-breakpoint
CREATE INDEX `offers_user_status` ON `offers` (`user_id`,`status`);