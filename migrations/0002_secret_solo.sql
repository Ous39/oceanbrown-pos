ALTER TYPE "public"."order_status" ADD VALUE 'converted';--> statement-breakpoint
ALTER TABLE "maintenance_logs" ADD COLUMN "created_at" timestamp DEFAULT now() NOT NULL;