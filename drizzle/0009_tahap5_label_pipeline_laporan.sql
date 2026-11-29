CREATE TABLE "conversation_label_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"conversation_id" uuid NOT NULL,
	"label_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"action" text NOT NULL,
	"origin" text NOT NULL,
	"actor_id" uuid,
	"actor_label" text,
	"rule_id" uuid,
	"rule_version" integer,
	"trigger_message_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversation_label_events_action" CHECK ("conversation_label_events"."action" IN ('tambah','hapus')),
	CONSTRAINT "conversation_label_events_origin" CHECK ("conversation_label_events"."origin" IN ('manual','otomatis'))
);
--> statement-breakpoint
CREATE TABLE "conversation_labels" (
	"conversation_id" uuid NOT NULL,
	"label_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"state" text DEFAULT 'aktif' NOT NULL,
	"origin" text NOT NULL,
	"applied_by" uuid,
	"applied_at" timestamp with time zone DEFAULT now() NOT NULL,
	"rule_id" uuid,
	"rule_version" integer,
	"trigger_message_id" uuid,
	"removed_by" uuid,
	"removed_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversation_labels_conversation_id_label_id_pk" PRIMARY KEY("conversation_id","label_id"),
	CONSTRAINT "conversation_labels_state" CHECK ("conversation_labels"."state" IN ('aktif','dihapus')),
	CONSTRAINT "conversation_labels_origin" CHECK ("conversation_labels"."origin" IN ('manual','otomatis')),
	CONSTRAINT "conversation_labels_removed_meta" CHECK (("conversation_labels"."state" = 'aktif' AND "conversation_labels"."removed_at" IS NULL) OR ("conversation_labels"."state" = 'dihapus' AND "conversation_labels"."removed_at" IS NOT NULL)),
	CONSTRAINT "conversation_labels_auto_has_rule" CHECK ("conversation_labels"."origin" = 'manual' OR "conversation_labels"."rule_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "label_auto_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"message_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"status" text DEFAULT 'menunggu' NOT NULL,
	"reason" text,
	"outcome" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "label_auto_runs_status" CHECK ("label_auto_runs"."status" IN ('menunggu','diterapkan','tidak_cocok','perlu_ditinjau','dilewati_ai_off','gagal'))
);
--> statement-breakpoint
CREATE TABLE "label_rule_versions" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"rule_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"action" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"actor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "label_rule_versions_action" CHECK ("label_rule_versions"."action" IN ('dibuat','diubah','diaktifkan','dinonaktifkan'))
);
--> statement-breakpoint
CREATE TABLE "label_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"label_id" uuid NOT NULL,
	"channel_id" uuid,
	"agent_id" uuid,
	"phrases" text[] NOT NULL,
	"match_mode" text DEFAULT 'any' NOT NULL,
	"run_when_ai_off" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'nonaktif' NOT NULL,
	"activated_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "label_rules_name_len" CHECK (length("label_rules"."name") BETWEEN 1 AND 80 AND "label_rules"."name" = btrim("label_rules"."name") AND "label_rules"."name" !~ '[[:space:]]{2,}' AND "label_rules"."name" !~ '[[:cntrl:]]'),
	CONSTRAINT "label_rules_phrases" CHECK (cardinality("label_rules"."phrases") BETWEEN 1 AND 20),
	CONSTRAINT "label_rules_mode" CHECK ("label_rules"."match_mode" IN ('any','all')),
	CONSTRAINT "label_rules_status" CHECK ("label_rules"."status" IN ('aktif','nonaktif')),
	CONSTRAINT "label_rules_active_meta" CHECK ("label_rules"."status" = 'nonaktif' OR "label_rules"."activated_at" IS NOT NULL),
	CONSTRAINT "label_rules_version" CHECK ("label_rules"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "labels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"color" text DEFAULT '#64748b' NOT NULL,
	"description" text,
	"status" text DEFAULT 'aktif' NOT NULL,
	"is_sample" boolean DEFAULT false NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "labels_name_len" CHECK (length("labels"."name") BETWEEN 1 AND 60 AND "labels"."name" = btrim("labels"."name") AND "labels"."name" !~ '[[:space:]]{2,}' AND "labels"."name" !~ '[[:cntrl:]]'),
	CONSTRAINT "labels_color" CHECK ("labels"."color" ~ '^#[0-9a-fA-F]{6}$'),
	CONSTRAINT "labels_description_len" CHECK ("labels"."description" IS NULL OR length("labels"."description") <= 200),
	CONSTRAINT "labels_status" CHECK ("labels"."status" IN ('aktif','arsip'))
);
--> statement-breakpoint
CREATE TABLE "pipeline_item_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"item_id" uuid NOT NULL,
	"action" text NOT NULL,
	"changes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"item_version" integer NOT NULL,
	"actor_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pipeline_item_events_action" CHECK ("pipeline_item_events"."action" IN ('dibuat','diubah','arsip','buka_arsip','relasi_chat'))
);
--> statement-breakpoint
CREATE TABLE "pipeline_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pipeline_id" uuid NOT NULL,
	"status_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"priority" text DEFAULT 'tidak_ada' NOT NULL,
	"due_date" date,
	"due_time" time,
	"assignee_id" uuid,
	"conversation_id" uuid,
	"channel_id" uuid,
	"value_idr" bigint,
	"fail_reason_id" uuid,
	"complaint_category_id" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"status_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"archived_by" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pipeline_items_title_len" CHECK (length(btrim("pipeline_items"."title")) BETWEEN 1 AND 200),
	CONSTRAINT "pipeline_items_description_len" CHECK ("pipeline_items"."description" IS NULL OR length("pipeline_items"."description") <= 4000),
	CONSTRAINT "pipeline_items_priority" CHECK ("pipeline_items"."priority" IN ('tidak_ada','rendah','sedang','tinggi')),
	CONSTRAINT "pipeline_items_due_time_needs_date" CHECK ("pipeline_items"."due_time" IS NULL OR "pipeline_items"."due_date" IS NOT NULL),
	CONSTRAINT "pipeline_items_value" CHECK ("pipeline_items"."value_idr" IS NULL OR "pipeline_items"."value_idr" >= 0),
	CONSTRAINT "pipeline_items_version" CHECK ("pipeline_items"."version" >= 1),
	CONSTRAINT "pipeline_items_chat_has_channel" CHECK ("pipeline_items"."conversation_id" IS NULL OR "pipeline_items"."channel_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "pipeline_options" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pipeline_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'aktif' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pipeline_options_kind" CHECK ("pipeline_options"."kind" IN ('alasan_gagal','kategori_keluhan')),
	CONSTRAINT "pipeline_options_name_len" CHECK (length("pipeline_options"."name") BETWEEN 1 AND 80 AND "pipeline_options"."name" = btrim("pipeline_options"."name") AND "pipeline_options"."name" !~ '[[:space:]]{2,}' AND "pipeline_options"."name" !~ '[[:cntrl:]]'),
	CONSTRAINT "pipeline_options_status" CHECK ("pipeline_options"."status" IN ('aktif','arsip'))
);
--> statement-breakpoint
CREATE TABLE "pipeline_statuses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pipeline_id" uuid NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'aktif' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pipeline_statuses_name_len" CHECK (length("pipeline_statuses"."name") BETWEEN 1 AND 60 AND "pipeline_statuses"."name" = btrim("pipeline_statuses"."name") AND "pipeline_statuses"."name" !~ '[[:space:]]{2,}' AND "pipeline_statuses"."name" !~ '[[:cntrl:]]'),
	CONSTRAINT "pipeline_statuses_category" CHECK ("pipeline_statuses"."category" IN ('terbuka','menang','gagal')),
	CONSTRAINT "pipeline_statuses_status" CHECK ("pipeline_statuses"."status" IN ('aktif','arsip'))
);
--> statement-breakpoint
CREATE TABLE "pipelines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"kind" text DEFAULT 'umum' NOT NULL,
	"status" text DEFAULT 'aktif' NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pipelines_name_len" CHECK (length("pipelines"."name") BETWEEN 1 AND 80 AND "pipelines"."name" = btrim("pipelines"."name") AND "pipelines"."name" !~ '[[:space:]]{2,}' AND "pipelines"."name" !~ '[[:cntrl:]]'),
	CONSTRAINT "pipelines_kind" CHECK ("pipelines"."kind" IN ('umum','komplain')),
	CONSTRAINT "pipelines_status" CHECK ("pipelines"."status" IN ('aktif','arsip'))
);
--> statement-breakpoint
ALTER TABLE "conversation_label_events" ADD CONSTRAINT "conversation_label_events_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_label_events" ADD CONSTRAINT "conversation_label_events_label_id_labels_id_fk" FOREIGN KEY ("label_id") REFERENCES "public"."labels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_label_events" ADD CONSTRAINT "conversation_label_events_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_label_events" ADD CONSTRAINT "conversation_label_events_rule_id_label_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."label_rules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_labels" ADD CONSTRAINT "conversation_labels_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_labels" ADD CONSTRAINT "conversation_labels_label_id_labels_id_fk" FOREIGN KEY ("label_id") REFERENCES "public"."labels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_labels" ADD CONSTRAINT "conversation_labels_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_labels" ADD CONSTRAINT "conversation_labels_rule_id_label_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."label_rules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_labels" ADD CONSTRAINT "conversation_labels_trigger_message_id_messages_id_fk" FOREIGN KEY ("trigger_message_id") REFERENCES "public"."messages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "label_auto_runs" ADD CONSTRAINT "label_auto_runs_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."messages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "label_auto_runs" ADD CONSTRAINT "label_auto_runs_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "label_auto_runs" ADD CONSTRAINT "label_auto_runs_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "label_rule_versions" ADD CONSTRAINT "label_rule_versions_rule_id_label_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."label_rules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "label_rules" ADD CONSTRAINT "label_rules_label_id_labels_id_fk" FOREIGN KEY ("label_id") REFERENCES "public"."labels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "label_rules" ADD CONSTRAINT "label_rules_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "label_rules" ADD CONSTRAINT "label_rules_agent_id_ai_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."ai_agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_item_events" ADD CONSTRAINT "pipeline_item_events_item_id_pipeline_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."pipeline_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_items" ADD CONSTRAINT "pipeline_items_pipeline_id_pipelines_id_fk" FOREIGN KEY ("pipeline_id") REFERENCES "public"."pipelines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_items" ADD CONSTRAINT "pipeline_items_status_id_pipeline_statuses_id_fk" FOREIGN KEY ("status_id") REFERENCES "public"."pipeline_statuses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_items" ADD CONSTRAINT "pipeline_items_assignee_id_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_items" ADD CONSTRAINT "pipeline_items_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_items" ADD CONSTRAINT "pipeline_items_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_items" ADD CONSTRAINT "pipeline_items_fail_reason_id_pipeline_options_id_fk" FOREIGN KEY ("fail_reason_id") REFERENCES "public"."pipeline_options"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_items" ADD CONSTRAINT "pipeline_items_complaint_category_id_pipeline_options_id_fk" FOREIGN KEY ("complaint_category_id") REFERENCES "public"."pipeline_options"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_options" ADD CONSTRAINT "pipeline_options_pipeline_id_pipelines_id_fk" FOREIGN KEY ("pipeline_id") REFERENCES "public"."pipelines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pipeline_statuses" ADD CONSTRAINT "pipeline_statuses_pipeline_id_pipelines_id_fk" FOREIGN KEY ("pipeline_id") REFERENCES "public"."pipelines"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conversation_label_events_conv_idx" ON "conversation_label_events" USING btree ("conversation_id","created_at");--> statement-breakpoint
CREATE INDEX "conversation_label_events_label_idx" ON "conversation_label_events" USING btree ("label_id");--> statement-breakpoint
CREATE INDEX "conversation_labels_label_idx" ON "conversation_labels" USING btree ("label_id","state");--> statement-breakpoint
CREATE INDEX "conversation_labels_channel_idx" ON "conversation_labels" USING btree ("channel_id","state");--> statement-breakpoint
CREATE UNIQUE INDEX "label_auto_runs_message_unique" ON "label_auto_runs" USING btree ("message_id");--> statement-breakpoint
CREATE INDEX "label_auto_runs_status_idx" ON "label_auto_runs" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "label_auto_runs_conversation_idx" ON "label_auto_runs" USING btree ("conversation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "label_rule_versions_unique" ON "label_rule_versions" USING btree ("rule_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "label_rules_name_unique" ON "label_rules" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "label_rules_label_idx" ON "label_rules" USING btree ("label_id");--> statement-breakpoint
CREATE INDEX "label_rules_active_idx" ON "label_rules" USING btree ("status","channel_id");--> statement-breakpoint
CREATE UNIQUE INDEX "labels_name_unique" ON "labels" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "pipeline_item_events_item_idx" ON "pipeline_item_events" USING btree ("item_id","id");--> statement-breakpoint
CREATE INDEX "pipeline_items_list_idx" ON "pipeline_items" USING btree ("pipeline_id","status_id");--> statement-breakpoint
CREATE INDEX "pipeline_items_channel_idx" ON "pipeline_items" USING btree ("channel_id");--> statement-breakpoint
CREATE INDEX "pipeline_items_conversation_idx" ON "pipeline_items" USING btree ("conversation_id");--> statement-breakpoint
CREATE INDEX "pipeline_items_assignee_idx" ON "pipeline_items" USING btree ("assignee_id");--> statement-breakpoint
CREATE INDEX "pipeline_items_due_idx" ON "pipeline_items" USING btree ("due_date");--> statement-breakpoint
CREATE INDEX "pipeline_items_created_idx" ON "pipeline_items" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "pipeline_options_name_unique" ON "pipeline_options" USING btree ("pipeline_id","kind",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "pipeline_statuses_name_unique" ON "pipeline_statuses" USING btree ("pipeline_id",lower("name"));--> statement-breakpoint
CREATE INDEX "pipeline_statuses_pipeline_idx" ON "pipeline_statuses" USING btree ("pipeline_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "pipelines_name_unique" ON "pipelines" USING btree (lower("name"));