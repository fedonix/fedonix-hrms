CREATE TABLE `audit_logs` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`actor_user_id` bigint unsigned,
	`actor_username` varchar(64),
	`action` varchar(64) NOT NULL,
	`entity_type` varchar(64) NOT NULL,
	`entity_id` varchar(64),
	`metadata_json` json,
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `audit_logs_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_audit_logs_public_id` UNIQUE(`public_id`)
);
--> statement-breakpoint
CREATE TABLE `company_expense_categories` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`name` varchar(80) NOT NULL,
	`is_system` boolean NOT NULL DEFAULT false,
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `company_expense_categories_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_cec_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_cec_name` UNIQUE(`name`)
);
--> statement-breakpoint
CREATE TABLE `company_expenses` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`category_id` bigint unsigned NOT NULL,
	`amount_paise` bigint unsigned NOT NULL,
	`expense_date` date NOT NULL,
	`description` varchar(500) NOT NULL,
	`employee_name` varchar(120),
	`salary_month` char(7),
	`custom_fields_json` json,
	`created_by_user_id` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `company_expenses_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_ce_public_id` UNIQUE(`public_id`)
);
--> statement-breakpoint
CREATE TABLE `credential_fields` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`credential_id` bigint unsigned NOT NULL,
	`field_name` varchar(120) NOT NULL,
	`is_sensitive` boolean NOT NULL DEFAULT false,
	`plain_value` text,
	`encrypted_value` text,
	`iv` varchar(32),
	`auth_tag` varchar(32),
	`key_version` smallint unsigned NOT NULL DEFAULT 1,
	`sort_order` int NOT NULL DEFAULT 0,
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `credential_fields_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_cf_public_id` UNIQUE(`public_id`)
);
--> statement-breakpoint
CREATE TABLE `credentials` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`project_id` bigint unsigned NOT NULL,
	`name` varchar(160) NOT NULL,
	`login_url` varchar(500),
	`created_by_user_id` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `credentials_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_credentials_public_id` UNIQUE(`public_id`)
);
--> statement-breakpoint
CREATE TABLE `project_custom_fields` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`project_id` bigint unsigned NOT NULL,
	`field_name` varchar(120) NOT NULL,
	`field_value` text NOT NULL,
	`sort_order` int NOT NULL DEFAULT 0,
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `project_custom_fields_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_pcf_public_id` UNIQUE(`public_id`)
);
--> statement-breakpoint
CREATE TABLE `project_expenses` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`project_id` bigint unsigned NOT NULL,
	`category` varchar(80) NOT NULL,
	`amount_paise` bigint unsigned NOT NULL,
	`expense_date` date NOT NULL,
	`description` varchar(500) NOT NULL,
	`recipient` varchar(160),
	`created_by_user_id` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `project_expenses_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_pe_public_id` UNIQUE(`public_id`)
);
--> statement-breakpoint
CREATE TABLE `project_payments` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`project_id` bigint unsigned NOT NULL,
	`amount_paise` bigint unsigned NOT NULL,
	`payment_date` date NOT NULL,
	`description` varchar(500),
	`payment_method` varchar(40),
	`reference_number` varchar(120),
	`created_by_user_id` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `project_payments_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_pp_public_id` UNIQUE(`public_id`)
);
--> statement-breakpoint
CREATE TABLE `projects` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`name` varchar(160) NOT NULL,
	`status` enum('PLANNING','ACTIVE','ON_HOLD','COMPLETED','ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
	`start_date` date NOT NULL,
	`completion_date` date,
	`description` text,
	`website_url` varchar(500),
	`contract_amount_paise` bigint unsigned NOT NULL DEFAULT 0,
	`created_by_user_id` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `projects_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_projects_public_id` UNIQUE(`public_id`)
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`user_id` bigint unsigned NOT NULL,
	`token_hash` char(64) NOT NULL,
	`expires_at` timestamp NOT NULL,
	`ip_address` varchar(45),
	`user_agent` varchar(255),
	`revoked_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `sessions_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_sessions_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_sessions_token_hash` UNIQUE(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `system_settings` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`setting_key` varchar(120) NOT NULL,
	`setting_value_json` json NOT NULL,
	`updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `system_settings_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_system_settings_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_system_settings_key` UNIQUE(`setting_key`)
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`username` varchar(64) NOT NULL,
	`display_name` varchar(120) NOT NULL,
	`password_hash` varchar(255) NOT NULL,
	`role` enum('SUPER_ADMIN','MEMBER') NOT NULL DEFAULT 'MEMBER',
	`is_active` boolean NOT NULL DEFAULT true,
	`last_login_at` timestamp,
	`deactivated_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `users_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_users_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_users_username` UNIQUE(`username`)
);
--> statement-breakpoint
ALTER TABLE `audit_logs` ADD CONSTRAINT `audit_logs_actor_user_id_users_id_fk` FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `company_expenses` ADD CONSTRAINT `company_expenses_category_id_company_expense_categories_id_fk` FOREIGN KEY (`category_id`) REFERENCES `company_expense_categories`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `company_expenses` ADD CONSTRAINT `company_expenses_created_by_user_id_users_id_fk` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `credential_fields` ADD CONSTRAINT `credential_fields_credential_id_credentials_id_fk` FOREIGN KEY (`credential_id`) REFERENCES `credentials`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `credentials` ADD CONSTRAINT `credentials_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `credentials` ADD CONSTRAINT `credentials_created_by_user_id_users_id_fk` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_custom_fields` ADD CONSTRAINT `project_custom_fields_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_expenses` ADD CONSTRAINT `project_expenses_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_expenses` ADD CONSTRAINT `project_expenses_created_by_user_id_users_id_fk` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_payments` ADD CONSTRAINT `project_payments_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_payments` ADD CONSTRAINT `project_payments_created_by_user_id_users_id_fk` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `projects` ADD CONSTRAINT `projects_created_by_user_id_users_id_fk` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sessions` ADD CONSTRAINT `sessions_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_audit_created` ON `audit_logs` (`created_at`);--> statement-breakpoint
CREATE INDEX `idx_audit_entity` ON `audit_logs` (`entity_type`,`entity_id`);--> statement-breakpoint
CREATE INDEX `idx_ce_date_cat` ON `company_expenses` (`expense_date`,`category_id`);--> statement-breakpoint
CREATE INDEX `idx_cf_credential_sort` ON `credential_fields` (`credential_id`,`sort_order`);--> statement-breakpoint
CREATE INDEX `idx_credentials_project` ON `credentials` (`project_id`);--> statement-breakpoint
CREATE INDEX `idx_pcf_project_sort` ON `project_custom_fields` (`project_id`,`sort_order`);--> statement-breakpoint
CREATE INDEX `idx_pe_project_date` ON `project_expenses` (`project_id`,`expense_date`);--> statement-breakpoint
CREATE INDEX `idx_pe_date_category` ON `project_expenses` (`expense_date`,`category`);--> statement-breakpoint
CREATE INDEX `idx_pp_project_date` ON `project_payments` (`project_id`,`payment_date`);--> statement-breakpoint
CREATE INDEX `idx_pp_date` ON `project_payments` (`payment_date`);--> statement-breakpoint
CREATE INDEX `idx_projects_status_created` ON `projects` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_sessions_user_revoked` ON `sessions` (`user_id`,`revoked_at`);--> statement-breakpoint
CREATE INDEX `idx_sessions_expires` ON `sessions` (`expires_at`);--> statement-breakpoint
CREATE INDEX `idx_users_role_active` ON `users` (`role`,`is_active`);