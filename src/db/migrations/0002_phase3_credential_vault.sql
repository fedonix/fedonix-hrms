CREATE TABLE `credential_fields` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`credential_id` bigint unsigned NOT NULL,
	`field_scope` enum('STANDARD_PASSWORD','RECOVERY','INTERNAL_NOTE','CUSTOM') NOT NULL DEFAULT 'CUSTOM',
	`field_key` varchar(64),
	`label` varchar(120) NOT NULL,
	`field_type` enum('TEXT','SECRET','URL','EMAIL','NUMBER') NOT NULL DEFAULT 'TEXT',
	`is_encrypted` boolean NOT NULL DEFAULT true,
	`plain_value` text,
	`encrypted_value` text,
	`iv` varchar(32),
	`auth_tag` varchar(32),
	`include_in_handover` boolean NOT NULL DEFAULT false,
	`sort_order` int unsigned NOT NULL DEFAULT 0,
	`updated_by_user_id` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `credential_fields_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_credential_fields_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_credential_fields_standard_slot` UNIQUE(`credential_id`,`field_key`)
);
--> statement-breakpoint
CREATE TABLE `credentials` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`credential_code` varchar(24) NOT NULL,
	`client_id` bigint unsigned NOT NULL,
	`project_id` bigint unsigned,
	`name` varchar(160) NOT NULL,
	`platform` varchar(120) NOT NULL,
	`category` varchar(80),
	`login_url` varchar(512),
	`username` varchar(191),
	`email` varchar(191),
	`account_id` varchar(160),
	`envelope_version` smallint unsigned NOT NULL DEFAULT 1,
	`kek_key_version` smallint unsigned NOT NULL,
	`dek_version` int unsigned NOT NULL DEFAULT 1,
	`encrypted_dek` varchar(128) NOT NULL,
	`dek_iv` varchar(32) NOT NULL,
	`dek_auth_tag` varchar(32) NOT NULL,
	`handover_eligible` boolean NOT NULL DEFAULT false,
	`record_version` int unsigned NOT NULL DEFAULT 1,
	`status` enum('ACTIVE','ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
	`archived_at` timestamp,
	`archived_by_user_id` bigint unsigned,
	`created_by_user_id` bigint unsigned,
	`updated_by_user_id` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `credentials_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_credentials_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_credentials_code` UNIQUE(`credential_code`)
);
--> statement-breakpoint
ALTER TABLE `audit_logs` ADD `credential_public_id` char(26);--> statement-breakpoint
ALTER TABLE `credential_fields` ADD CONSTRAINT `credential_fields_credential_id_credentials_id_fk` FOREIGN KEY (`credential_id`) REFERENCES `credentials`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `credential_fields` ADD CONSTRAINT `credential_fields_updated_by_user_id_users_id_fk` FOREIGN KEY (`updated_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `credentials` ADD CONSTRAINT `credentials_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `credentials` ADD CONSTRAINT `credentials_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `credentials` ADD CONSTRAINT `credentials_archived_by_user_id_users_id_fk` FOREIGN KEY (`archived_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `credentials` ADD CONSTRAINT `credentials_created_by_user_id_users_id_fk` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `credentials` ADD CONSTRAINT `credentials_updated_by_user_id_users_id_fk` FOREIGN KEY (`updated_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_credential_fields_cred_order` ON `credential_fields` (`credential_id`,`sort_order`);--> statement-breakpoint
CREATE INDEX `idx_credentials_status_updated` ON `credentials` (`status`,`updated_at`);--> statement-breakpoint
CREATE INDEX `idx_credentials_client_status` ON `credentials` (`client_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_credentials_project_status` ON `credentials` (`project_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_credentials_platform` ON `credentials` (`platform`);--> statement-breakpoint
CREATE INDEX `idx_credentials_kek_version` ON `credentials` (`kek_key_version`);--> statement-breakpoint
CREATE INDEX `idx_audit_logs_credential_created` ON `audit_logs` (`credential_public_id`,`created_at`);