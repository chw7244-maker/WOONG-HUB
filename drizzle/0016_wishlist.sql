CREATE TABLE `wish_items` (
	`user_id` text NOT NULL,
	`id` text NOT NULL,
	`title` text NOT NULL,
	`url` text NOT NULL,
	`shop` text NOT NULL,
	`category` text NOT NULL,
	`status` text NOT NULL,
	`favorite` integer DEFAULT 0 NOT NULL,
	`target_price` integer,
	`memo` text NOT NULL,
	`price` integer,
	`price_source` text DEFAULT '' NOT NULL,
	`image_url` text NOT NULL,
	`has_image` integer DEFAULT 0 NOT NULL,
	`checked_at` text DEFAULT '' NOT NULL,
	`check_error` text DEFAULT '' NOT NULL,
	`bought_at` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`user_id`, `id`)
);
--> statement-breakpoint
CREATE TABLE `wish_prices` (
	`user_id` text NOT NULL,
	`item_id` text NOT NULL,
	`day` text NOT NULL,
	`price` integer NOT NULL,
	`source` text NOT NULL,
	`recorded_at` text NOT NULL,
	PRIMARY KEY(`user_id`, `item_id`, `day`)
);
--> statement-breakpoint
CREATE TABLE `wish_sync` (
	`user_id` text PRIMARY KEY NOT NULL,
	`lease_until` integer DEFAULT 0 NOT NULL,
	`last_run_at` text DEFAULT '' NOT NULL
);
