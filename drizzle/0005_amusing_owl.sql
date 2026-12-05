CREATE TABLE "manager_expenses" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_by_id" integer,
	"category" text NOT NULL,
	"description" text NOT NULL,
	"amount" double precision NOT NULL,
	"currency" text DEFAULT 'RWF' NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "repair_requests" ADD COLUMN "expected_completion_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "repair_updates" ADD COLUMN "assigned_technician_id" integer;--> statement-breakpoint
ALTER TABLE "manager_expenses" ADD CONSTRAINT "manager_expenses_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "manager_expenses_occurred_at_idx" ON "manager_expenses" USING btree ("occurred_at");--> statement-breakpoint
ALTER TABLE "repair_updates" ADD CONSTRAINT "repair_updates_assigned_technician_id_users_id_fk" FOREIGN KEY ("assigned_technician_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;