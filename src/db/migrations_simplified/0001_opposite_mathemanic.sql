ALTER TABLE `projects` MODIFY COLUMN `start_date` date;--> statement-breakpoint
ALTER TABLE `project_expenses` ADD `notes` text;--> statement-breakpoint
ALTER TABLE `project_expenses` ADD `idempotency_key` varchar(64);--> statement-breakpoint
ALTER TABLE `project_payments` ADD `idempotency_key` varchar(64);--> statement-breakpoint
ALTER TABLE `project_expenses` ADD CONSTRAINT `uq_pe_idempotency` UNIQUE(`project_id`,`idempotency_key`);--> statement-breakpoint
ALTER TABLE `project_payments` ADD CONSTRAINT `uq_pp_idempotency` UNIQUE(`project_id`,`idempotency_key`);