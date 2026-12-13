CREATE TABLE `limits` (
	`key` text PRIMARY KEY NOT NULL,
	`hits` integer NOT NULL,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `limit_expiry` ON `limits` (`expires`);--> statement-breakpoint
CREATE TABLE `rooms` (
	`code` text PRIMARY KEY NOT NULL,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `room_expiry` ON `rooms` (`expires`);--> statement-breakpoint
CREATE TABLE `seats` (
	`code` text NOT NULL,
	`id` text NOT NULL,
	`auth` text NOT NULL,
	`name` text NOT NULL,
	`seen` integer NOT NULL,
	`direct` integer DEFAULT 0 NOT NULL,
	`offer` text,
	`answer` text,
	`up` text,
	`down` text,
	`up_seq` integer DEFAULT 0 NOT NULL,
	`down_seq` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`code`, `id`),
	FOREIGN KEY (`code`) REFERENCES `rooms`(`code`) ON UPDATE no action ON DELETE cascade
);
