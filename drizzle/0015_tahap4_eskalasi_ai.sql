CREATE TABLE "ai_escalations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"kind" text DEFAULT 'eskalasi' NOT NULL,
	"reason" text NOT NULL,
	"job_id" uuid,
	"trigger_message_id" uuid,
	"team_id" uuid,
	"routed" boolean DEFAULT false NOT NULL,
	"failure_reason" text,
	"summary" jsonb NOT NULL,
	"ai_version_after" integer,
	"intro_status" text DEFAULT 'belum' NOT NULL,
	"intro_skip_reason" text,
	"intro_message_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_escalations_kind" CHECK ("ai_escalations"."kind" IN ('eskalasi','tidak_ada_respon')),
	CONSTRAINT "ai_escalations_reason" CHECK ("ai_escalations"."reason" IN ('default','tanya_identitas','batas_balasan_ai','minta_manusia','keluhan','di_luar_knowledge','bantuan_pendaftaran','komersial','waitlist','lead_b2b','haccp_akhir','tidak_ada_respon')),
	CONSTRAINT "ai_escalations_intro_status" CHECK ("ai_escalations"."intro_status" IN ('belum','diproses','terkirim','gagal','belum_pasti','dilewati')),
	CONSTRAINT "ai_escalations_silent_no_message" CHECK ("ai_escalations"."kind" = 'eskalasi' OR ("ai_escalations"."intro_status" = 'dilewati' AND "ai_escalations"."intro_message_id" IS NULL)),
	CONSTRAINT "ai_escalations_failed_no_message" CHECK ("ai_escalations"."routed" OR "ai_escalations"."intro_message_id" IS NULL)
);
--> statement-breakpoint
ALTER TABLE "ai_escalations" ADD CONSTRAINT "ai_escalations_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_escalations" ADD CONSTRAINT "ai_escalations_channel_id_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."channels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_escalations" ADD CONSTRAINT "ai_escalations_job_id_automation_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."automation_jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_escalations" ADD CONSTRAINT "ai_escalations_trigger_message_id_messages_id_fk" FOREIGN KEY ("trigger_message_id") REFERENCES "public"."messages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_escalations" ADD CONSTRAINT "ai_escalations_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_escalations" ADD CONSTRAINT "ai_escalations_intro_message_id_messages_id_fk" FOREIGN KEY ("intro_message_id") REFERENCES "public"."messages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_escalations_job_idx" ON "ai_escalations" USING btree ("job_id") WHERE "ai_escalations"."job_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_escalations_trigger_idx" ON "ai_escalations" USING btree ("kind","trigger_message_id") WHERE "ai_escalations"."trigger_message_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "ai_escalations_conversation_idx" ON "ai_escalations" USING btree ("conversation_id","created_at");--> statement-breakpoint
CREATE INDEX "ai_escalations_failed_idx" ON "ai_escalations" USING btree ("created_at") WHERE "ai_escalations"."routed" = false AND "ai_escalations"."kind" = 'eskalasi';--> statement-breakpoint
-- Migrasi kustom Tahap 4 butir 12 (maju saja): catatan eskalasi tidak boleh dihapus; kolom identitas/ringkasan tidak berubah; status pesan pengantar hanya
-- bergerak maju (belum → diproses → terkirim/gagal/belum_pasti/dilewati; tidak kembali ke 'belum'; final tidak berubah); pesan pengantar tidak diganti. Kode galat TE032.
CREATE FUNCTION te_ai_escalation_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ai_escalations: catatan eskalasi tidak boleh dihapus' USING ERRCODE = 'TE032';
  END IF;
  IF NEW.id <> OLD.id OR NEW.conversation_id <> OLD.conversation_id OR NEW.channel_id <> OLD.channel_id OR NEW.kind <> OLD.kind OR NEW.reason <> OLD.reason
     OR NEW.job_id IS DISTINCT FROM OLD.job_id OR NEW.trigger_message_id IS DISTINCT FROM OLD.trigger_message_id OR NEW.team_id IS DISTINCT FROM OLD.team_id
     OR NEW.routed <> OLD.routed OR NEW.summary <> OLD.summary OR NEW.created_at <> OLD.created_at OR NEW.ai_version_after IS DISTINCT FROM OLD.ai_version_after THEN
    RAISE EXCEPTION 'ai_escalations: kolom identitas/ringkasan tidak boleh diubah' USING ERRCODE = 'TE032';
  END IF;
  IF OLD.intro_status <> 'belum' AND NEW.intro_status = 'belum' THEN
    RAISE EXCEPTION 'ai_escalations: status pesan pengantar tidak boleh kembali ke belum' USING ERRCODE = 'TE032';
  END IF;
  IF OLD.intro_status IN ('terkirim','gagal','dilewati') AND NEW.intro_status <> OLD.intro_status THEN
    RAISE EXCEPTION 'ai_escalations: status pesan pengantar sudah final' USING ERRCODE = 'TE032';
  END IF;
  IF OLD.intro_message_id IS NOT NULL AND NEW.intro_message_id IS DISTINCT FROM OLD.intro_message_id THEN
    RAISE EXCEPTION 'ai_escalations: pesan pengantar tidak boleh diganti' USING ERRCODE = 'TE032';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER ai_escalations_guard BEFORE UPDATE OR DELETE ON ai_escalations FOR EACH ROW EXECUTE FUNCTION te_ai_escalation_guard();
