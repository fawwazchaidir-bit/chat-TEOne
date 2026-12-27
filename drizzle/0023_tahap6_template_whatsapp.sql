CREATE TABLE "whatsapp_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"waba_id" text NOT NULL,
	"name" text NOT NULL,
	"language" text NOT NULL,
	"meta_template_id" text,
	"category" text NOT NULL,
	"status" text NOT NULL,
	"parameter_format" text DEFAULT 'POSITIONAL' NOT NULL,
	"components" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"param_spec" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"supported" boolean DEFAULT false NOT NULL,
	"unsupported_reason" text,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "whatsapp_templates_name" CHECK (length("whatsapp_templates"."name") BETWEEN 1 AND 512 AND "whatsapp_templates"."name" ~ '^[a-z0-9_]+$'),
	CONSTRAINT "whatsapp_templates_language" CHECK (length("whatsapp_templates"."language") BETWEEN 2 AND 16),
	CONSTRAINT "whatsapp_templates_format" CHECK ("whatsapp_templates"."parameter_format" IN ('POSITIONAL','NAMED'))
);
--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "template_name" text;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "template_language" text;--> statement-breakpoint
CREATE UNIQUE INDEX "whatsapp_templates_unique" ON "whatsapp_templates" USING btree ("waba_id","name","language");--> statement-breakpoint
CREATE INDEX "whatsapp_templates_waba_idx" ON "whatsapp_templates" USING btree ("waba_id","status");--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_template_shape" CHECK (("messages"."template_name" IS NULL) = ("messages"."template_language" IS NULL) AND ("messages"."template_name" IS NULL OR ("messages"."direction" = 'keluar' AND "messages"."source" = 'te_one' AND "messages"."type" = 'text')));