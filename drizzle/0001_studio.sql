CREATE TABLE `shares` (
	`id` text PRIMARY KEY NOT NULL,
	`project` text NOT NULL,
	`version` text NOT NULL,
	`created` integer NOT NULL,
	FOREIGN KEY (`project`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`version`) REFERENCES `versions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shares_project_unique` ON `shares` (`project`);--> statement-breakpoint
ALTER TABLE `projects` ADD `recipes` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `mode` text DEFAULT 'model' NOT NULL;--> statement-breakpoint
ALTER TABLE `runs` ADD `timeline` text DEFAULT '[]' NOT NULL;