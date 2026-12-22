CREATE TABLE `clients` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`client_code` varchar(24) NOT NULL,
	`client_type` enum('INDIVIDUAL','BUSINESS') NOT NULL DEFAULT 'BUSINESS',
	`display_name` varchar(160) NOT NULL,
	`contact_person` varchar(120),
	`business_name` varchar(160),
	`business_type` varchar(100),
	`email` varchar(191),
	`phone` varchar(32),
	`whatsapp_number` varchar(32),
	`address` text,
	`notes` text,
	`status` enum('ACTIVE','ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
	`archived_at` timestamp,
	`archived_by_user_id` bigint unsigned,
	`created_by_user_id` bigint unsigned,
	`updated_by_user_id` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `clients_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_clients_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_clients_client_code` UNIQUE(`client_code`)
);
--> statement-breakpoint
CREATE TABLE `code_sequences` (
	`sequence_key` varchar(32) NOT NULL,
	`last_value` int unsigned NOT NULL DEFAULT 0,
	`updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `code_sequences_sequence_key` PRIMARY KEY(`sequence_key`)
);
--> statement-breakpoint
CREATE TABLE `project_assignments` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`project_id` bigint unsigned NOT NULL,
	`user_id` bigint unsigned NOT NULL,
	`assignment_role` varchar(80),
	`assigned_by_user_id` bigint unsigned,
	`assigned_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `project_assignments_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_project_assignments_project_user` UNIQUE(`project_id`,`user_id`)
);
--> statement-breakpoint
CREATE TABLE `projects` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`project_code` varchar(24) NOT NULL,
	`client_id` bigint unsigned NOT NULL,
	`name` varchar(160) NOT NULL,
	`project_type` varchar(100),
	`description` text,
	`website_url` varchar(512),
	`status` enum('INQUIRY','PLANNING','IN_PROGRESS','ON_HOLD','REVIEW','COMPLETED','CANCELLED') NOT NULL DEFAULT 'INQUIRY',
	`start_date` date,
	`expected_delivery_date` date,
	`actual_completion_date` date,
	`internal_notes` text,
	`is_archived` boolean NOT NULL DEFAULT false,
	`archived_at` timestamp,
	`archived_by_user_id` bigint unsigned,
	`created_by_user_id` bigint unsigned,
	`updated_by_user_id` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `projects_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_projects_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_projects_project_code` UNIQUE(`project_code`)
);
--> statement-breakpoint
ALTER TABLE `audit_logs` ADD `project_public_id` char(26);--> statement-breakpoint
ALTER TABLE `clients` ADD CONSTRAINT `clients_archived_by_user_id_users_id_fk` FOREIGN KEY (`archived_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clients` ADD CONSTRAINT `clients_created_by_user_id_users_id_fk` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `clients` ADD CONSTRAINT `clients_updated_by_user_id_users_id_fk` FOREIGN KEY (`updated_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_assignments` ADD CONSTRAINT `project_assignments_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_assignments` ADD CONSTRAINT `project_assignments_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_assignments` ADD CONSTRAINT `project_assignments_assigned_by_user_id_users_id_fk` FOREIGN KEY (`assigned_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `projects` ADD CONSTRAINT `projects_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `projects` ADD CONSTRAINT `projects_archived_by_user_id_users_id_fk` FOREIGN KEY (`archived_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `projects` ADD CONSTRAINT `projects_created_by_user_id_users_id_fk` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `projects` ADD CONSTRAINT `projects_updated_by_user_id_users_id_fk` FOREIGN KEY (`updated_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_clients_status_updated` ON `clients` (`status`,`updated_at`);--> statement-breakpoint
CREATE INDEX `idx_clients_status_name` ON `clients` (`status`,`display_name`);--> statement-breakpoint
CREATE INDEX `idx_clients_type_status` ON `clients` (`client_type`,`status`);--> statement-breakpoint
CREATE INDEX `idx_clients_business_type` ON `clients` (`business_type`);--> statement-breakpoint
CREATE INDEX `idx_project_assignments_user` ON `project_assignments` (`user_id`,`project_id`);--> statement-breakpoint
CREATE INDEX `idx_projects_client_archived` ON `projects` (`client_id`,`is_archived`);--> statement-breakpoint
CREATE INDEX `idx_projects_archived_status_updated` ON `projects` (`is_archived`,`status`,`updated_at`);--> statement-breakpoint
CREATE INDEX `idx_projects_expected_delivery` ON `projects` (`is_archived`,`expected_delivery_date`);--> statement-breakpoint
CREATE INDEX `idx_projects_type` ON `projects` (`project_type`);--> statement-breakpoint
CREATE INDEX `idx_audit_logs_project_created` ON `audit_logs` (`project_public_id`,`created_at`);