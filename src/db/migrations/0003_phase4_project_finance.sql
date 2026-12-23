CREATE TABLE `project_expenses` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`expense_code` varchar(24) NOT NULL,
	`project_id` bigint unsigned NOT NULL,
	`category` varchar(80) NOT NULL,
	`amount_paise` bigint NOT NULL,
	`expense_date` date NOT NULL,
	`description` varchar(500) NOT NULL,
	`vendor_name` varchar(160),
	`payment_method` enum('UPI','BANK_TRANSFER','CASH','CARD','CHEQUE','OTHER') NOT NULL DEFAULT 'UPI',
	`reference_number` varchar(120),
	`notes` text,
	`receipt_url` varchar(512),
	`receipt_public_id` varchar(255),
	`recorded_by_user_id` bigint unsigned,
	`voided_at` timestamp,
	`voided_by_user_id` bigint unsigned,
	`void_reason` varchar(500),
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `project_expenses_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_project_expenses_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_project_expenses_code` UNIQUE(`expense_code`)
);
--> statement-breakpoint
CREATE TABLE `project_payments` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`payment_code` varchar(24) NOT NULL,
	`project_id` bigint unsigned NOT NULL,
	`payment_type` enum('ADVANCE','MILESTONE','PARTIAL','FINAL','OTHER') NOT NULL,
	`amount_paise` bigint NOT NULL,
	`payment_date` date NOT NULL,
	`payment_method` enum('UPI','BANK_TRANSFER','CASH','CARD','CHEQUE','OTHER') NOT NULL,
	`reference_number` varchar(120),
	`description` varchar(500),
	`notes` text,
	`receipt_url` varchar(512),
	`receipt_public_id` varchar(255),
	`recorded_by_user_id` bigint unsigned,
	`voided_at` timestamp,
	`voided_by_user_id` bigint unsigned,
	`void_reason` varchar(500),
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `project_payments_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_project_payments_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_project_payments_code` UNIQUE(`payment_code`)
);
--> statement-breakpoint
ALTER TABLE `projects` ADD `contract_amount_paise` bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `project_expenses` ADD CONSTRAINT `project_expenses_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_expenses` ADD CONSTRAINT `project_expenses_recorded_by_user_id_users_id_fk` FOREIGN KEY (`recorded_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_expenses` ADD CONSTRAINT `project_expenses_voided_by_user_id_users_id_fk` FOREIGN KEY (`voided_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_payments` ADD CONSTRAINT `project_payments_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_payments` ADD CONSTRAINT `project_payments_recorded_by_user_id_users_id_fk` FOREIGN KEY (`recorded_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_payments` ADD CONSTRAINT `project_payments_voided_by_user_id_users_id_fk` FOREIGN KEY (`voided_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_proj_expenses_project_void_date` ON `project_expenses` (`project_id`,`voided_at`,`expense_date`);--> statement-breakpoint
CREATE INDEX `idx_proj_expenses_date_void` ON `project_expenses` (`expense_date`,`voided_at`);--> statement-breakpoint
CREATE INDEX `idx_proj_expenses_project_category` ON `project_expenses` (`project_id`,`category`,`voided_at`);--> statement-breakpoint
CREATE INDEX `idx_proj_expenses_project_created` ON `project_expenses` (`project_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_proj_payments_project_void_date` ON `project_payments` (`project_id`,`voided_at`,`payment_date`);--> statement-breakpoint
CREATE INDEX `idx_proj_payments_date_void` ON `project_payments` (`payment_date`,`voided_at`);--> statement-breakpoint
CREATE INDEX `idx_proj_payments_project_created` ON `project_payments` (`project_id`,`created_at`);