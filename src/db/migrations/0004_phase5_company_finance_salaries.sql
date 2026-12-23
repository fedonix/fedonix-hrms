CREATE TABLE `account_transfers` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`transfer_code` varchar(24) NOT NULL,
	`from_account_id` bigint unsigned NOT NULL,
	`to_account_id` bigint unsigned NOT NULL,
	`amount_paise` bigint NOT NULL,
	`transfer_date` date NOT NULL,
	`reference_number` varchar(120),
	`description` varchar(500) NOT NULL,
	`notes` text,
	`recorded_by_user_id` bigint unsigned,
	`voided_at` timestamp,
	`voided_by_user_id` bigint unsigned,
	`void_reason` varchar(500),
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `account_transfers_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_account_transfers_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_account_transfers_code` UNIQUE(`transfer_code`)
);
--> statement-breakpoint
CREATE TABLE `company_expenses` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`expense_code` varchar(24) NOT NULL,
	`category` varchar(80) NOT NULL,
	`amount_paise` bigint NOT NULL,
	`expense_date` date NOT NULL,
	`description` varchar(500) NOT NULL,
	`vendor_name` varchar(160),
	`payment_method` enum('UPI','BANK_TRANSFER','CASH','CARD','CHEQUE','OTHER') NOT NULL,
	`account_id` bigint unsigned NOT NULL,
	`reference_number` varchar(120),
	`notes` text,
	`receipt_url` varchar(512),
	`receipt_public_id` varchar(255),
	`recorded_by_user_id` bigint unsigned,
	`voided_at` timestamp,
	`voided_by_user_id` bigint unsigned,
	`void_reason` varchar(500),
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `company_expenses_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_company_expenses_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_company_expenses_code` UNIQUE(`expense_code`)
);
--> statement-breakpoint
CREATE TABLE `company_ledger_entries` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`entry_code` varchar(24) NOT NULL,
	`account_id` bigint unsigned,
	`entry_date` date NOT NULL,
	`direction` enum('INFLOW','OUTFLOW') NOT NULL,
	`amount_paise` bigint NOT NULL,
	`signed_amount_paise` bigint NOT NULL,
	`source_type` enum('OPENING_BALANCE','OPENING_BALANCE_ADJUSTMENT','PROJECT_PAYMENT','PROJECT_EXPENSE','COMPANY_EXPENSE','OTHER_INCOME','SALARY_PAYMENT','ACCOUNT_TRANSFER','CLIENT_REFUND','LEDGER_ADJUSTMENT') NOT NULL,
	`source_id` bigint unsigned,
	`source_public_id` char(26),
	`source_code` varchar(24),
	`entry_role` enum('PRIMARY','REVERSAL','TRANSFER_OUT','TRANSFER_IN','TRANSFER_REVERSAL_IN','TRANSFER_REVERSAL_OUT') NOT NULL DEFAULT 'PRIMARY',
	`reverses_entry_id` bigint unsigned,
	`project_id` bigint unsigned,
	`category` varchar(80),
	`description` varchar(500) NOT NULL,
	`counterparty_name` varchar(160),
	`payment_method` enum('UPI','BANK_TRANSFER','CASH','CARD','CHEQUE','OTHER'),
	`reference_number` varchar(120),
	`reason` varchar(500),
	`recorded_by_user_id` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `company_ledger_entries_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_company_ledger_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_company_ledger_code` UNIQUE(`entry_code`),
	CONSTRAINT `uq_company_ledger_source_entry` UNIQUE(`source_type`,`source_id`,`entry_role`)
);
--> statement-breakpoint
CREATE TABLE `company_other_incomes` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`income_code` varchar(24) NOT NULL,
	`income_type` enum('SERVICE_INCOME','VENDOR_REFUND','COMMISSION','INTEREST','OTHER_RECEIPT') NOT NULL,
	`category` varchar(80) NOT NULL,
	`amount_paise` bigint NOT NULL,
	`receipt_date` date NOT NULL,
	`description` varchar(500) NOT NULL,
	`payer_name` varchar(160),
	`payment_method` enum('UPI','BANK_TRANSFER','CASH','CARD','CHEQUE','OTHER') NOT NULL,
	`account_id` bigint unsigned NOT NULL,
	`reference_number` varchar(120),
	`notes` text,
	`receipt_url` varchar(512),
	`receipt_public_id` varchar(255),
	`recorded_by_user_id` bigint unsigned,
	`voided_at` timestamp,
	`voided_by_user_id` bigint unsigned,
	`void_reason` varchar(500),
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `company_other_incomes_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_company_other_incomes_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_company_other_incomes_code` UNIQUE(`income_code`)
);
--> statement-breakpoint
CREATE TABLE `employee_salary_revisions` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`employee_id` bigint unsigned NOT NULL,
	`monthly_salary_paise` bigint NOT NULL,
	`effective_from` date NOT NULL,
	`effective_to` date,
	`revision_reason` varchar(300) NOT NULL,
	`recorded_by_user_id` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `employee_salary_revisions_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_emp_sal_rev_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_emp_sal_rev_emp_from` UNIQUE(`employee_id`,`effective_from`)
);
--> statement-breakpoint
CREATE TABLE `employees` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`employee_code` varchar(24) NOT NULL,
	`linked_user_id` bigint unsigned,
	`full_name` varchar(120) NOT NULL,
	`designation` varchar(100) NOT NULL,
	`department` varchar(80),
	`email` varchar(191),
	`phone` varchar(32),
	`whatsapp_number` varchar(32),
	`address` text,
	`employment_status` enum('ACTIVE','ON_LEAVE','INACTIVE','EXITED') NOT NULL DEFAULT 'ACTIVE',
	`joining_date` date NOT NULL,
	`exit_date` date,
	`notes` text,
	`created_by_user_id` bigint unsigned,
	`updated_by_user_id` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `employees_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_employees_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_employees_code` UNIQUE(`employee_code`),
	CONSTRAINT `uq_employees_linked_user` UNIQUE(`linked_user_id`)
);
--> statement-breakpoint
CREATE TABLE `financial_accounts` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`account_code` varchar(24) NOT NULL,
	`name` varchar(120) NOT NULL,
	`account_type` enum('BANK','CASH','UPI') NOT NULL,
	`institution_name` varchar(120),
	`account_mask` varchar(32),
	`is_default_cash` boolean NOT NULL DEFAULT false,
	`is_default_bank` boolean NOT NULL DEFAULT false,
	`status` enum('ACTIVE','ARCHIVED') NOT NULL DEFAULT 'ACTIVE',
	`notes` text,
	`created_by_user_id` bigint unsigned,
	`updated_by_user_id` bigint unsigned,
	`archived_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `financial_accounts_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_financial_accounts_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_financial_accounts_code` UNIQUE(`account_code`)
);
--> statement-breakpoint
CREATE TABLE `project_payment_refunds` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`refund_code` varchar(24) NOT NULL,
	`project_id` bigint unsigned NOT NULL,
	`project_payment_id` bigint unsigned NOT NULL,
	`account_id` bigint unsigned NOT NULL,
	`amount_paise` bigint NOT NULL,
	`refund_date` date NOT NULL,
	`payment_method` enum('UPI','BANK_TRANSFER','CASH','CARD','CHEQUE','OTHER') NOT NULL,
	`reference_number` varchar(120),
	`reason` varchar(500) NOT NULL,
	`notes` text,
	`recorded_by_user_id` bigint unsigned,
	`voided_at` timestamp,
	`voided_by_user_id` bigint unsigned,
	`void_reason` varchar(500),
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `project_payment_refunds_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_proj_pay_refunds_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_proj_pay_refunds_code` UNIQUE(`refund_code`)
);
--> statement-breakpoint
CREATE TABLE `salary_payments` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`payment_code` varchar(24) NOT NULL,
	`employee_id` bigint unsigned NOT NULL,
	`salary_period_id` bigint unsigned,
	`salary_year` smallint unsigned NOT NULL,
	`salary_month` tinyint unsigned NOT NULL,
	`period_key` char(7) NOT NULL,
	`payment_kind` enum('REGULAR','PARTIAL','ADVANCE','BONUS','ADJUSTMENT') NOT NULL,
	`amount_paise` bigint NOT NULL,
	`payment_date` date NOT NULL,
	`payment_method` enum('UPI','BANK_TRANSFER','CASH','CARD','CHEQUE','OTHER') NOT NULL,
	`account_id` bigint unsigned NOT NULL,
	`reference_number` varchar(120),
	`notes` text,
	`recorded_by_user_id` bigint unsigned,
	`voided_at` timestamp,
	`voided_by_user_id` bigint unsigned,
	`void_reason` varchar(500),
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `salary_payments_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_salary_payments_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_salary_payments_code` UNIQUE(`payment_code`)
);
--> statement-breakpoint
CREATE TABLE `salary_periods` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`public_id` char(26) NOT NULL,
	`period_code` varchar(24) NOT NULL,
	`employee_id` bigint unsigned NOT NULL,
	`salary_year` smallint unsigned NOT NULL,
	`salary_month` tinyint unsigned NOT NULL,
	`period_key` char(7) NOT NULL,
	`salary_revision_id` bigint unsigned,
	`base_revision_salary_paise` bigint NOT NULL,
	`gross_salary_paise` bigint NOT NULL,
	`gross_adjustment_reason` varchar(300),
	`deductions_paise` bigint NOT NULL DEFAULT 0,
	`deduction_reason` varchar(300),
	`net_payable_paise` bigint NOT NULL,
	`notes` text,
	`recorded_by_user_id` bigint unsigned,
	`updated_by_user_id` bigint unsigned,
	`created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `salary_periods_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_salary_periods_public_id` UNIQUE(`public_id`),
	CONSTRAINT `uq_salary_periods_code` UNIQUE(`period_code`),
	CONSTRAINT `uq_salary_periods_emp_period` UNIQUE(`employee_id`,`period_key`)
);
--> statement-breakpoint
ALTER TABLE `project_expenses` ADD `account_id` bigint unsigned;--> statement-breakpoint
ALTER TABLE `project_payments` ADD `account_id` bigint unsigned;--> statement-breakpoint
ALTER TABLE `account_transfers` ADD CONSTRAINT `account_transfers_from_account_id_financial_accounts_id_fk` FOREIGN KEY (`from_account_id`) REFERENCES `financial_accounts`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `account_transfers` ADD CONSTRAINT `account_transfers_to_account_id_financial_accounts_id_fk` FOREIGN KEY (`to_account_id`) REFERENCES `financial_accounts`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `account_transfers` ADD CONSTRAINT `account_transfers_recorded_by_user_id_users_id_fk` FOREIGN KEY (`recorded_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `account_transfers` ADD CONSTRAINT `account_transfers_voided_by_user_id_users_id_fk` FOREIGN KEY (`voided_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `company_expenses` ADD CONSTRAINT `company_expenses_account_id_financial_accounts_id_fk` FOREIGN KEY (`account_id`) REFERENCES `financial_accounts`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `company_expenses` ADD CONSTRAINT `company_expenses_recorded_by_user_id_users_id_fk` FOREIGN KEY (`recorded_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `company_expenses` ADD CONSTRAINT `company_expenses_voided_by_user_id_users_id_fk` FOREIGN KEY (`voided_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `company_ledger_entries` ADD CONSTRAINT `company_ledger_entries_account_id_financial_accounts_id_fk` FOREIGN KEY (`account_id`) REFERENCES `financial_accounts`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `company_ledger_entries` ADD CONSTRAINT `company_ledger_entries_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `company_ledger_entries` ADD CONSTRAINT `company_ledger_entries_recorded_by_user_id_users_id_fk` FOREIGN KEY (`recorded_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `company_ledger_entries` ADD CONSTRAINT `fk_ledger_reverses_entry` FOREIGN KEY (`reverses_entry_id`) REFERENCES `company_ledger_entries`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `company_other_incomes` ADD CONSTRAINT `company_other_incomes_account_id_financial_accounts_id_fk` FOREIGN KEY (`account_id`) REFERENCES `financial_accounts`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `company_other_incomes` ADD CONSTRAINT `company_other_incomes_recorded_by_user_id_users_id_fk` FOREIGN KEY (`recorded_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `company_other_incomes` ADD CONSTRAINT `company_other_incomes_voided_by_user_id_users_id_fk` FOREIGN KEY (`voided_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `employee_salary_revisions` ADD CONSTRAINT `employee_salary_revisions_employee_id_employees_id_fk` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `employee_salary_revisions` ADD CONSTRAINT `employee_salary_revisions_recorded_by_user_id_users_id_fk` FOREIGN KEY (`recorded_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `employees` ADD CONSTRAINT `employees_linked_user_id_users_id_fk` FOREIGN KEY (`linked_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `employees` ADD CONSTRAINT `employees_created_by_user_id_users_id_fk` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `employees` ADD CONSTRAINT `employees_updated_by_user_id_users_id_fk` FOREIGN KEY (`updated_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `financial_accounts` ADD CONSTRAINT `financial_accounts_created_by_user_id_users_id_fk` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `financial_accounts` ADD CONSTRAINT `financial_accounts_updated_by_user_id_users_id_fk` FOREIGN KEY (`updated_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_payment_refunds` ADD CONSTRAINT `project_payment_refunds_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_payment_refunds` ADD CONSTRAINT `project_payment_refunds_account_id_financial_accounts_id_fk` FOREIGN KEY (`account_id`) REFERENCES `financial_accounts`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_payment_refunds` ADD CONSTRAINT `project_payment_refunds_recorded_by_user_id_users_id_fk` FOREIGN KEY (`recorded_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_payment_refunds` ADD CONSTRAINT `project_payment_refunds_voided_by_user_id_users_id_fk` FOREIGN KEY (`voided_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_payment_refunds` ADD CONSTRAINT `fk_proj_refund_payment` FOREIGN KEY (`project_payment_id`) REFERENCES `project_payments`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `salary_payments` ADD CONSTRAINT `salary_payments_employee_id_employees_id_fk` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `salary_payments` ADD CONSTRAINT `salary_payments_salary_period_id_salary_periods_id_fk` FOREIGN KEY (`salary_period_id`) REFERENCES `salary_periods`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `salary_payments` ADD CONSTRAINT `salary_payments_account_id_financial_accounts_id_fk` FOREIGN KEY (`account_id`) REFERENCES `financial_accounts`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `salary_payments` ADD CONSTRAINT `salary_payments_recorded_by_user_id_users_id_fk` FOREIGN KEY (`recorded_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `salary_payments` ADD CONSTRAINT `salary_payments_voided_by_user_id_users_id_fk` FOREIGN KEY (`voided_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `salary_periods` ADD CONSTRAINT `salary_periods_employee_id_employees_id_fk` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `salary_periods` ADD CONSTRAINT `salary_periods_recorded_by_user_id_users_id_fk` FOREIGN KEY (`recorded_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `salary_periods` ADD CONSTRAINT `salary_periods_updated_by_user_id_users_id_fk` FOREIGN KEY (`updated_by_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `salary_periods` ADD CONSTRAINT `fk_salary_period_revision` FOREIGN KEY (`salary_revision_id`) REFERENCES `employee_salary_revisions`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_account_transfers_date_void` ON `account_transfers` (`transfer_date`,`voided_at`);--> statement-breakpoint
CREATE INDEX `idx_account_transfers_from` ON `account_transfers` (`from_account_id`,`transfer_date`);--> statement-breakpoint
CREATE INDEX `idx_account_transfers_to` ON `account_transfers` (`to_account_id`,`transfer_date`);--> statement-breakpoint
CREATE INDEX `idx_company_expenses_date_void` ON `company_expenses` (`expense_date`,`voided_at`);--> statement-breakpoint
CREATE INDEX `idx_company_expenses_cat_date` ON `company_expenses` (`category`,`expense_date`,`voided_at`);--> statement-breakpoint
CREATE INDEX `idx_company_expenses_account_date` ON `company_expenses` (`account_id`,`expense_date`);--> statement-breakpoint
CREATE INDEX `idx_company_ledger_account_date` ON `company_ledger_entries` (`account_id`,`entry_date`,`id`);--> statement-breakpoint
CREATE INDEX `idx_company_ledger_date_source` ON `company_ledger_entries` (`entry_date`,`source_type`,`entry_role`);--> statement-breakpoint
CREATE INDEX `idx_company_ledger_reverses` ON `company_ledger_entries` (`reverses_entry_id`);--> statement-breakpoint
CREATE INDEX `idx_company_ledger_project` ON `company_ledger_entries` (`project_id`,`entry_date`);--> statement-breakpoint
CREATE INDEX `idx_company_other_incomes_date_void` ON `company_other_incomes` (`receipt_date`,`voided_at`);--> statement-breakpoint
CREATE INDEX `idx_company_other_incomes_type_date` ON `company_other_incomes` (`income_type`,`receipt_date`,`voided_at`);--> statement-breakpoint
CREATE INDEX `idx_company_other_incomes_account_date` ON `company_other_incomes` (`account_id`,`receipt_date`);--> statement-breakpoint
CREATE INDEX `idx_emp_sal_rev_emp_range` ON `employee_salary_revisions` (`employee_id`,`effective_from`,`effective_to`);--> statement-breakpoint
CREATE INDEX `idx_employees_status_name` ON `employees` (`employment_status`,`full_name`);--> statement-breakpoint
CREATE INDEX `idx_financial_accounts_type_status` ON `financial_accounts` (`account_type`,`status`);--> statement-breakpoint
CREATE INDEX `idx_proj_pay_refunds_project_void_date` ON `project_payment_refunds` (`project_id`,`voided_at`,`refund_date`);--> statement-breakpoint
CREATE INDEX `idx_proj_pay_refunds_payment_void` ON `project_payment_refunds` (`project_payment_id`,`voided_at`);--> statement-breakpoint
CREATE INDEX `idx_proj_pay_refunds_date_void` ON `project_payment_refunds` (`refund_date`,`voided_at`);--> statement-breakpoint
CREATE INDEX `idx_salary_payments_period_void` ON `salary_payments` (`salary_period_id`,`voided_at`,`payment_kind`);--> statement-breakpoint
CREATE INDEX `idx_salary_payments_emp_period_void` ON `salary_payments` (`employee_id`,`period_key`,`voided_at`);--> statement-breakpoint
CREATE INDEX `idx_salary_payments_date_void` ON `salary_payments` (`payment_date`,`voided_at`);--> statement-breakpoint
CREATE INDEX `idx_salary_payments_account_date` ON `salary_payments` (`account_id`,`payment_date`);--> statement-breakpoint
CREATE INDEX `idx_salary_periods_period_key` ON `salary_periods` (`period_key`,`employee_id`);--> statement-breakpoint
ALTER TABLE `project_expenses` ADD CONSTRAINT `project_expenses_account_id_financial_accounts_id_fk` FOREIGN KEY (`account_id`) REFERENCES `financial_accounts`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `project_payments` ADD CONSTRAINT `project_payments_account_id_financial_accounts_id_fk` FOREIGN KEY (`account_id`) REFERENCES `financial_accounts`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `idx_proj_expenses_account_date` ON `project_expenses` (`account_id`,`expense_date`);--> statement-breakpoint
CREATE INDEX `idx_proj_payments_account_date` ON `project_payments` (`account_id`,`payment_date`);