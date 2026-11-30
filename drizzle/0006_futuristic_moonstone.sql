CREATE TABLE `signup_codes` (
	`code` text PRIMARY KEY NOT NULL,
	`valid_from` text NOT NULL,
	`valid_until` text NOT NULL,
	`used_on` text,
	`used_by` text,
	FOREIGN KEY (`used_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
