CREATE TABLE `news_briefing_uploads` (
	`user_id` text NOT NULL,
	`day` text NOT NULL,
	`document` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`user_id`, `day`)
);
