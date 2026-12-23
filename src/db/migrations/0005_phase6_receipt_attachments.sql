CREATE TABLE `financial_attachments` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`transaction_type` enum('PROJECT_PAYMENT','PROJECT_EXPENSE','COMPANY_EXPENSE','OTHER_INCOME','SALARY_PAYMENT') NOT NULL,
	`transaction_id` bigint unsigned NOT NULL,
	`transaction_public_id` char(26) NOT NULL,
	`project_public_id` char(26),
	`original_filename` varchar(255) NOT NULL,
	`cloudinary_public_id` varchar(255) NOT NULL,
	`secure_url` varchar(512) NOT NULL,
	`resource_type` enum('image','raw') NOT NULL,
	`file_format` varchar(16) NOT NULL,
	`mime_type` varchar(64) NOT NULL,
	`file_size_bytes` int unsigned NOT NULL,
	`uploaded_by_user_id` bigint unsigned,
	`uploaded_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`status` enum('ACTIVE','DELETING','DELETE_FAILED','DELETED') NOT NULL DEFAULT 'ACTIVE',
	`deleted_at` timestamp,
	`deleted_by_user_id` bigint unsigned,
	`delete_reason` varchar(500),
	`delete_error` varchar(500),
	`delete_attempts` smallint unsigned NOT NULL DEFAULT 0,
	`last_delete_attempt_at` timestamp,
	CONSTRAINT `financial_attachments_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_fin_attachments_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_fin_attachments_cloud_pid` UNIQUE(`cloudinary_public_id`)
);
--> statement-breakpoint
ALTER TABLE `financial_attachments` ADD CONSTRAINT `financial_attachments_uploaded_by_user_id_users_id_fk` FOREIGN KEY (`uploaded_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `financial_attachments` ADD CONSTRAINT `financial_attachments_deleted_by_user_id_users_id_fk` FOREIGN KEY (`deleted_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_fin_attachments_tx_status` ON `financial_attachments` (`transaction_type`,`transaction_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_fin_attachments_tx_pub_status` ON `financial_attachments` (`transaction_type`,`transaction_public_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_fin_attachments_status_uploaded` ON `financial_attachments` (`status`,`uploaded_at`);