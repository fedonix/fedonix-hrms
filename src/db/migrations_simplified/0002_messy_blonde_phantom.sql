ALTER TABLE `company_expense_categories` ADD `is_active` boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `company_expenses` ADD `notes` text;--> statement-breakpoint
ALTER TABLE `company_expenses` ADD `idempotency_key` varchar(64);--> statement-breakpoint
ALTER TABLE `company_expenses` ADD CONSTRAINT `uq_ce_idempotency` UNIQUE(`idempotency_key`);