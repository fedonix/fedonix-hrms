CREATE TABLE `company_incomes` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`source_name` varchar(120) NOT NULL,
	`amount_paise` bigint unsigned NOT NULL,
	`income_date` date NOT NULL,
	`description` varchar(500) NOT NULL,
	`notes` text,
	`idempotency_key` varchar(64),
	`created_by_user_id` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `company_incomes_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_ci_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_ci_idempotency` UNIQUE(`idempotency_key`)
);
--> statement-breakpoint
ALTER TABLE `company_incomes` ADD CONSTRAINT `company_incomes_created_by_user_id_users_id_fk` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_ci_date` ON `company_incomes` (`income_date`);