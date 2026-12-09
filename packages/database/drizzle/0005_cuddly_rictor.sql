CREATE TABLE "ticket_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"name" varchar(100) NOT NULL,
	"description" text,
	"price_in_paise" integer DEFAULT 0 NOT NULL,
	"quantity" integer NOT NULL,
	"min_per_order" integer DEFAULT 1 NOT NULL,
	"max_per_order" integer DEFAULT 4 NOT NULL,
	"sales_start_at" timestamp with time zone,
	"sales_end_at" timestamp with time zone,
	"status" varchar(20) DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ticket_types_valid_price" CHECK ("ticket_types"."price_in_paise" >= 0),
	CONSTRAINT "ticket_types_valid_quantity" CHECK ("ticket_types"."quantity" >= 0),
	CONSTRAINT "ticket_types_valid_order_limits" CHECK ("ticket_types"."min_per_order" >= 1 AND "ticket_types"."max_per_order" >= "ticket_types"."min_per_order"),
	CONSTRAINT "ticket_types_valid_sales_period" CHECK ("ticket_types"."sales_start_at" IS NULL OR "ticket_types"."sales_end_at" IS NULL OR "ticket_types"."sales_end_at" > "ticket_types"."sales_start_at"),
	CONSTRAINT "ticket_types_valid_status" CHECK ("ticket_types"."status" IN ('active', 'paused', 'sold_out'))
);
--> statement-breakpoint
ALTER TABLE "ticket_types" ADD CONSTRAINT "ticket_types_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ticket_types_event_name_unique" ON "ticket_types" USING btree ("event_id","name");