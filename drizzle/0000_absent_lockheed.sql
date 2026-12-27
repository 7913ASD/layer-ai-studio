CREATE TABLE `projects` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`title` text NOT NULL,
	`current` text,
	`revision` integer DEFAULT 0 NOT NULL,
	`updated` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `projects_owner` ON `projects` (`owner`,`updated`);--> statement-breakpoint
CREATE TABLE `quota` (
	`scope` text PRIMARY KEY NOT NULL,
	`used` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `runs` (
	`id` text PRIMARY KEY NOT NULL,
	`project` text NOT NULL,
	`requestId` text NOT NULL,
	`prompt` text NOT NULL,
	`base` text,
	`revision` integer NOT NULL,
	`scenario` text NOT NULL,
	`state` text NOT NULL,
	`attempt` integer NOT NULL,
	`candidate` text,
	`artifact` text,
	`summary` text,
	`checks` text DEFAULT '[]' NOT NULL,
	`problem` text,
	`tokens` integer DEFAULT 0 NOT NULL,
	`created` integer NOT NULL,
	`updated` integer NOT NULL,
	FOREIGN KEY (`project`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `run_request` ON `runs` (`project`,`requestId`);--> statement-breakpoint
CREATE INDEX `run_history` ON `runs` (`project`,`created`);--> statement-breakpoint
CREATE TABLE `versions` (
	`id` text PRIMARY KEY NOT NULL,
	`project` text NOT NULL,
	`runId` text NOT NULL,
	`parent` text,
	`seq` integer NOT NULL,
	`code` text NOT NULL,
	`scenario` text NOT NULL,
	`summary` text NOT NULL,
	`created` integer NOT NULL,
	FOREIGN KEY (`project`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `versions_runId_unique` ON `versions` (`runId`);--> statement-breakpoint
CREATE UNIQUE INDEX `version_sequence` ON `versions` (`project`,`seq`);