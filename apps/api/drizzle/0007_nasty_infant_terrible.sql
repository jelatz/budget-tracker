ALTER TABLE "recurring_commitments" ADD COLUMN "advance_credit_minor" text;--> statement-breakpoint
ALTER TABLE "recurring_commitments" ADD COLUMN "previous_advance_credit_minor" text;--> statement-breakpoint
ALTER TABLE "recurring_commitments" ADD COLUMN "last_advance_transaction_id" text;--> statement-breakpoint
ALTER TABLE "recurring_commitments" ADD COLUMN "last_advance_amount_minor" text;