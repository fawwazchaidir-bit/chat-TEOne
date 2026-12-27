CREATE TABLE "follow_up_chat_controls" (
	"conversation_id" uuid PRIMARY KEY NOT NULL,
	"paused_at" timestamp with time zone,
	"paused_by" uuid,
	"opted_out_at" timestamp with time zone,
	"opt_out_source" text,
	"opt_out_message_id" uuid,
	"opt_out_phrase" text,
	"opt_out_by" uuid,
	"opt_out_revoked_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "follow_up_chat_controls_optout" CHECK (("follow_up_chat_controls"."opted_out_at" IS NULL) = ("follow_up_chat_controls"."opt_out_source" IS NULL) AND ("follow_up_chat_controls"."opt_out_source" IS NULL OR "follow_up_chat_controls"."opt_out_source" IN ('pelanggan','admin')))
);
--> statement-breakpoint
CREATE TABLE "follow_up_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"team_id" uuid NOT NULL,
	"trigger_message_id" uuid NOT NULL,
	"trigger_at" timestamp with time zone NOT NULL,
	"reply_message_id" uuid,
	"ai_version" integer NOT NULL,
	"plan_snapshot" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'aktif' NOT NULL,
	"cancel_reason" text,
	"canceled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "follow_up_schedules_status" CHECK ("follow_up_schedules"."status" IN ('aktif','selesai','batal')),
	CONSTRAINT "follow_up_schedules_cancel" CHECK (("follow_up_schedules"."status" = 'batal') = ("follow_up_schedules"."cancel_reason" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "follow_up_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"send_start_minute" integer DEFAULT 480 NOT NULL,
	"send_end_minute" integer DEFAULT 1290 NOT NULL,
	"fu1_offset_minutes" integer DEFAULT 120 NOT NULL,
	"optout_phrases" text[] DEFAULT ARRAY['stop','berhenti','jangan kirim lagi']::text[] NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	CONSTRAINT "follow_up_settings_singleton" CHECK ("follow_up_settings"."id" = 1),
	CONSTRAINT "follow_up_settings_hours" CHECK ("follow_up_settings"."send_start_minute" BETWEEN 0 AND 1439 AND "follow_up_settings"."send_end_minute" BETWEEN 1 AND 1440 AND "follow_up_settings"."send_start_minute" < "follow_up_settings"."send_end_minute"),
	CONSTRAINT "follow_up_settings_offset" CHECK ("follow_up_settings"."fu1_offset_minutes" BETWEEN 15 AND 1320)
);
--> statement-breakpoint
CREATE TABLE "follow_up_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"schedule_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"step" smallint NOT NULL,
	"due_at" timestamp with time zone,
	"status" text DEFAULT 'terjadwal' NOT NULL,
	"reason" text,
	"lease_id" uuid,
	"locked_until" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"message_id" uuid,
	"text_version_id" uuid,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "follow_up_steps_step" CHECK ("follow_up_steps"."step" IN (1,2)),
	CONSTRAINT "follow_up_steps_status" CHECK ("follow_up_steps"."status" IN ('terjadwal','diproses','dikirim','selesai','dilewati','batal','gagal','belum_pasti')),
	CONSTRAINT "follow_up_steps_reason" CHECK ("follow_up_steps"."status" NOT IN ('dilewati','batal') OR "follow_up_steps"."reason" IS NOT NULL),
	CONSTRAINT "follow_up_steps_due" CHECK ("follow_up_steps"."status" IN ('dilewati','batal') OR "follow_up_steps"."due_at" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "follow_up_team_settings" (
	"team_id" uuid PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid
);
--> statement-breakpoint
CREATE TABLE "follow_up_text_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"step" smallint NOT NULL,
	"version_no" integer NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid,
	CONSTRAINT "follow_up_text_versions_step" CHECK ("follow_up_text_versions"."step" IN (1,2)),
	CONSTRAINT "follow_up_text_versions_body" CHECK (length(btrim("follow_up_text_versions"."body")) BETWEEN 1 AND 600)
);
--> statement-breakpoint
ALTER TABLE "messages" DROP CONSTRAINT "messages_source";--> statement-breakpoint
ALTER TABLE "messages" DROP CONSTRAINT "messages_direction_source";--> statement-breakpoint
ALTER TABLE "follow_up_chat_controls" ADD CONSTRAINT "follow_up_chat_controls_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_up_chat_controls" ADD CONSTRAINT "follow_up_chat_controls_opt_out_message_id_messages_id_fk" FOREIGN KEY ("opt_out_message_id") REFERENCES "public"."messages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_up_schedules" ADD CONSTRAINT "follow_up_schedules_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_up_schedules" ADD CONSTRAINT "follow_up_schedules_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_up_schedules" ADD CONSTRAINT "follow_up_schedules_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_up_schedules" ADD CONSTRAINT "follow_up_schedules_trigger_message_id_messages_id_fk" FOREIGN KEY ("trigger_message_id") REFERENCES "public"."messages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_up_schedules" ADD CONSTRAINT "follow_up_schedules_reply_message_id_messages_id_fk" FOREIGN KEY ("reply_message_id") REFERENCES "public"."messages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_up_steps" ADD CONSTRAINT "follow_up_steps_schedule_id_follow_up_schedules_id_fk" FOREIGN KEY ("schedule_id") REFERENCES "public"."follow_up_schedules"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_up_steps" ADD CONSTRAINT "follow_up_steps_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_up_steps" ADD CONSTRAINT "follow_up_steps_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."messages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_up_steps" ADD CONSTRAINT "follow_up_steps_text_version_id_follow_up_text_versions_id_fk" FOREIGN KEY ("text_version_id") REFERENCES "public"."follow_up_text_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_up_team_settings" ADD CONSTRAINT "follow_up_team_settings_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "follow_up_text_versions" ADD CONSTRAINT "follow_up_text_versions_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "follow_up_schedules_trigger_unique" ON "follow_up_schedules" USING btree ("trigger_message_id");--> statement-breakpoint
CREATE UNIQUE INDEX "follow_up_schedules_one_active" ON "follow_up_schedules" USING btree ("conversation_id") WHERE "follow_up_schedules"."status" = 'aktif';--> statement-breakpoint
CREATE INDEX "follow_up_schedules_conversation_idx" ON "follow_up_schedules" USING btree ("conversation_id","created_at");--> statement-breakpoint
CREATE INDEX "follow_up_schedules_team_idx" ON "follow_up_schedules" USING btree ("team_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "follow_up_steps_unique" ON "follow_up_steps" USING btree ("schedule_id","step");--> statement-breakpoint
CREATE INDEX "follow_up_steps_queue_idx" ON "follow_up_steps" USING btree ("status","due_at");--> statement-breakpoint
CREATE INDEX "follow_up_steps_conversation_idx" ON "follow_up_steps" USING btree ("conversation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "follow_up_text_versions_unique" ON "follow_up_text_versions" USING btree ("team_id","step","version_no");--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_source" CHECK ("messages"."source" IN ('pelanggan','te_one','whatsapp_business_app','history','ai','follow_up'));--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_direction_source" CHECK (("messages"."direction" = 'masuk' AND "messages"."source" IN ('pelanggan','history')) OR ("messages"."direction" = 'keluar' AND "messages"."source" IN ('te_one','whatsapp_business_app','history','ai','follow_up')));--> statement-breakpoint

-- Teks follow-up berversi bersifat append-only di DATABASE (bukan hanya aplikasi): versi lama tidak dapat diubah/dihapus (ADR-0047).
CREATE FUNCTION follow_up_text_versions_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'follow_up_text_versions bersifat append-only: % ditolak', TG_OP USING ERRCODE = '42501';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER follow_up_text_versions_no_update_delete BEFORE UPDATE OR DELETE ON follow_up_text_versions
  FOR EACH ROW EXECUTE FUNCTION follow_up_text_versions_immutable();
