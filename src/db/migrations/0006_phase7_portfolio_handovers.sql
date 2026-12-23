CREATE TABLE `handover_items` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`handover_id` bigint unsigned NOT NULL,
	`item_type` enum('CHECKLIST','DELIVERABLE','CREDENTIAL_REFERENCE','PENDING_TASK') NOT NULL,
	`title` varchar(200) NOT NULL,
	`description` varchar(1000),
	`link_url` varchar(512),
	`credential_id` bigint unsigned,
	`assigned_user_id` bigint unsigned,
	`due_date` date,
	`is_required` boolean NOT NULL DEFAULT true,
	`is_done` boolean NOT NULL DEFAULT false,
	`done_at` timestamp,
	`done_by_user_id` bigint unsigned,
	`delivered_to_client` boolean NOT NULL DEFAULT false,
	`delivered_on` date,
	`sort_order` int NOT NULL DEFAULT 0,
	`created_by_user_id` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `handover_items_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_handover_items_public_id` UNIQUE(`public_id`)
);
--> statement-breakpoint
CREATE TABLE `portfolio_images` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`portfolio_project_id` bigint unsigned NOT NULL,
	`cloudinary_public_id` varchar(255) NOT NULL,
	`secure_url` varchar(512) NOT NULL,
	`width` int unsigned,
	`height` int unsigned,
	`file_format` varchar(16) NOT NULL,
	`file_size_bytes` int unsigned NOT NULL,
	`alt_text` varchar(200),
	`caption` varchar(200),
	`sort_order` int NOT NULL DEFAULT 0,
	`status` enum('ACTIVE','DELETING','DELETE_FAILED','DELETED') NOT NULL DEFAULT 'ACTIVE',
	`delete_error` varchar(500),
	`delete_attempts` smallint unsigned NOT NULL DEFAULT 0,
	`last_delete_attempt_at` timestamp,
	`uploaded_by_user_id` bigint unsigned,
	`uploaded_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`deleted_at` timestamp,
	CONSTRAINT `portfolio_images_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_pimg_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_pimg_cloud_pid` UNIQUE(`cloudinary_public_id`)
);
--> statement-breakpoint
CREATE TABLE `portfolio_projects` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`project_id` bigint unsigned,
	`slug` varchar(120) NOT NULL,
	`title` varchar(120) NOT NULL,
	`tagline` varchar(160),
	`summary` text NOT NULL,
	`industry` varchar(100),
	`public_client_label` varchar(160),
	`services` json NOT NULL,
	`technologies` json NOT NULL,
	`project_url` varchar(512),
	`completed_on` date,
	`cover_image_id` bigint unsigned,
	`is_featured` boolean NOT NULL DEFAULT false,
	`display_order` int NOT NULL DEFAULT 0,
	`status` enum('DRAFT','PUBLISHED','ARCHIVED') NOT NULL DEFAULT 'DRAFT',
	`client_approval_confirmed` boolean NOT NULL DEFAULT false,
	`approval_confirmed_by_user_id` bigint unsigned,
	`approval_confirmed_at` timestamp,
	`published_at` timestamp,
	`archived_at` timestamp,
	`created_by_user_id` bigint unsigned,
	`updated_by_user_id` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `portfolio_projects_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_portfolio_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_portfolio_slug` UNIQUE(`slug`),
	CONSTRAINT `uq_portfolio_project_link` UNIQUE(`project_id`)
);
--> statement-breakpoint
CREATE TABLE `portfolio_share_items` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`share_id` bigint unsigned NOT NULL,
	`portfolio_project_id` bigint unsigned NOT NULL,
	`sort_order` int NOT NULL DEFAULT 0,
	CONSTRAINT `portfolio_share_items_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_pshare_items_pair` UNIQUE(`share_id`,`portfolio_project_id`)
);
--> statement-breakpoint
CREATE TABLE `portfolio_shares` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`token_hash` char(64) NOT NULL,
	`label` varchar(120),
	`message_template` enum('SHORT','DETAILED') NOT NULL DEFAULT 'SHORT',
	`expires_at` timestamp,
	`revoked_at` timestamp,
	`revoked_by_user_id` bigint unsigned,
	`regenerated_count` smallint unsigned NOT NULL DEFAULT 0,
	`token_rotated_at` timestamp,
	`created_by_user_id` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `portfolio_shares_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_pshare_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_pshare_token_hash` UNIQUE(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `project_handovers` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`project_id` bigint unsigned NOT NULL,
	`status` enum('NOT_STARTED','IN_PROGRESS','READY_FOR_HANDOVER','COMPLETED') NOT NULL DEFAULT 'NOT_STARTED',
	`hosting_provider` varchar(120),
	`hosting_notes` text,
	`domain_name` varchar(190),
	`domain_registrar` varchar(120),
	`domain_expires_on` date,
	`dns_notes` text,
	`training_status` enum('NOT_REQUIRED','PENDING','SCHEDULED','COMPLETED') NOT NULL DEFAULT 'PENDING',
	`training_date` date,
	`trainer_name` varchar(120),
	`training_notes` text,
	`handover_notes` text,
	`client_acceptance_note` varchar(500),
	`client_accepted_on` date,
	`completed_at` timestamp,
	`completed_by_user_id` bigint unsigned,
	`reopened_count` smallint unsigned NOT NULL DEFAULT 0,
	`created_by_user_id` bigint unsigned,
	`updated_by_user_id` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `project_handovers_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_handover_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_handover_project` UNIQUE(`project_id`)
);
--> statement-breakpoint
ALTER TABLE `handover_items` ADD CONSTRAINT `fk_handover_items_handover` FOREIGN KEY (`handover_id`) REFERENCES `project_handovers`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `handover_items` ADD CONSTRAINT `fk_handover_items_credential` FOREIGN KEY (`credential_id`) REFERENCES `credentials`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `handover_items` ADD CONSTRAINT `fk_handover_items_assignee` FOREIGN KEY (`assigned_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `handover_items` ADD CONSTRAINT `fk_handover_items_done_by` FOREIGN KEY (`done_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `handover_items` ADD CONSTRAINT `fk_handover_items_created_by` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `portfolio_images` ADD CONSTRAINT `fk_pimg_portfolio` FOREIGN KEY (`portfolio_project_id`) REFERENCES `portfolio_projects`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `portfolio_images` ADD CONSTRAINT `fk_pimg_uploaded_by` FOREIGN KEY (`uploaded_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `portfolio_projects` ADD CONSTRAINT `fk_portfolio_project` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `portfolio_projects` ADD CONSTRAINT `fk_portfolio_approval_user` FOREIGN KEY (`approval_confirmed_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `portfolio_projects` ADD CONSTRAINT `fk_portfolio_created_by` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `portfolio_projects` ADD CONSTRAINT `fk_portfolio_updated_by` FOREIGN KEY (`updated_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `portfolio_share_items` ADD CONSTRAINT `fk_pshare_items_share` FOREIGN KEY (`share_id`) REFERENCES `portfolio_shares`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `portfolio_share_items` ADD CONSTRAINT `fk_pshare_items_portfolio` FOREIGN KEY (`portfolio_project_id`) REFERENCES `portfolio_projects`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `portfolio_shares` ADD CONSTRAINT `fk_pshare_revoked_by` FOREIGN KEY (`revoked_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `portfolio_shares` ADD CONSTRAINT `fk_pshare_created_by` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_handovers` ADD CONSTRAINT `fk_handover_project` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_handovers` ADD CONSTRAINT `fk_handover_completed_by` FOREIGN KEY (`completed_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_handovers` ADD CONSTRAINT `fk_handover_created_by` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_handovers` ADD CONSTRAINT `fk_handover_updated_by` FOREIGN KEY (`updated_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_handover_items_list` ON `handover_items` (`handover_id`,`item_type`,`sort_order`);--> statement-breakpoint
CREATE INDEX `idx_handover_items_credential` ON `handover_items` (`credential_id`);--> statement-breakpoint
CREATE INDEX `idx_pimg_entry_status_sort` ON `portfolio_images` (`portfolio_project_id`,`status`,`sort_order`);--> statement-breakpoint
CREATE INDEX `idx_portfolio_status_order` ON `portfolio_projects` (`status`,`is_featured`,`display_order`);--> statement-breakpoint
CREATE INDEX `idx_portfolio_completed_on` ON `portfolio_projects` (`completed_on`);--> statement-breakpoint
CREATE INDEX `idx_pshare_items_portfolio` ON `portfolio_share_items` (`portfolio_project_id`);--> statement-breakpoint
CREATE INDEX `idx_pshare_created` ON `portfolio_shares` (`created_at`);--> statement-breakpoint
CREATE INDEX `idx_handover_status_updated` ON `project_handovers` (`status`,`updated_at`);