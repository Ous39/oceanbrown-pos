ALTER TYPE "public"."notification_type" ADD VALUE 'product';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE 'supplier';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE 'user';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE 'inventory';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE 'expense';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE 'currency_rate';--> statement-breakpoint
DROP TABLE "settlement_payments" CASCADE;--> statement-breakpoint
DROP TABLE "settlement_transactions" CASCADE;--> statement-breakpoint
DROP TABLE "user_settlements" CASCADE;--> statement-breakpoint
DROP TYPE "public"."settlement_status";--> statement-breakpoint
DROP TYPE "public"."settlement_type";