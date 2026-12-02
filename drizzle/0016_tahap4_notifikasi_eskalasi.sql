CREATE TABLE "ai_escalation_notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"escalation_id" uuid NOT NULL,
	"contact_id" uuid,
	"status" text DEFAULT 'belum' NOT NULL,
	"skip_reason" text,
	"provider_message_id" text,
	"error_category" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_escalation_notifications_status" CHECK ("ai_escalation_notifications"."status" IN ('belum','diproses','terkirim','gagal','belum_pasti','dilewati')),
	CONSTRAINT "ai_escalation_notifications_warning_shape" CHECK ("ai_escalation_notifications"."contact_id" IS NOT NULL OR ("ai_escalation_notifications"."status" = 'dilewati' AND "ai_escalation_notifications"."skip_reason" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "team_notify_contacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"label" text NOT NULL,
	"identity_value" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "team_notify_contacts_digits" CHECK ("team_notify_contacts"."identity_value" ~ '^[0-9]{7,16}$'),
	CONSTRAINT "team_notify_contacts_label" CHECK (length(btrim("team_notify_contacts"."label")) BETWEEN 1 AND 80)
);
--> statement-breakpoint
ALTER TABLE "org_settings" ADD COLUMN "escalation_notify_channel_id" uuid;--> statement-breakpoint
ALTER TABLE "org_settings" ADD COLUMN "escalation_notify_template" text;--> statement-breakpoint
ALTER TABLE "org_settings" ADD COLUMN "escalation_notify_language" text DEFAULT 'id' NOT NULL;--> statement-breakpoint
ALTER TABLE "org_settings" ADD COLUMN "escalation_notify_reasons" text[] DEFAULT ARRAY['lead_b2b','keluhan']::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_escalation_notifications" ADD CONSTRAINT "ai_escalation_notifications_escalation_id_ai_escalations_id_fk" FOREIGN KEY ("escalation_id") REFERENCES "public"."ai_escalations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_escalation_notifications" ADD CONSTRAINT "ai_escalation_notifications_contact_id_team_notify_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."team_notify_contacts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_notify_contacts" ADD CONSTRAINT "team_notify_contacts_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_escalation_notifications_contact_idx" ON "ai_escalation_notifications" USING btree ("escalation_id","contact_id") WHERE "ai_escalation_notifications"."contact_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_escalation_notifications_warning_idx" ON "ai_escalation_notifications" USING btree ("escalation_id") WHERE "ai_escalation_notifications"."contact_id" IS NULL;--> statement-breakpoint
CREATE INDEX "ai_escalation_notifications_status_idx" ON "ai_escalation_notifications" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "team_notify_contacts_unique" ON "team_notify_contacts" USING btree ("team_id","identity_value");--> statement-breakpoint
CREATE INDEX "team_notify_contacts_team_idx" ON "team_notify_contacts" USING btree ("team_id");--> statement-breakpoint
ALTER TABLE "org_settings" ADD CONSTRAINT "org_settings_escalation_notify_channel_id_channels_id_fk" FOREIGN KEY ("escalation_notify_channel_id") REFERENCES "public"."channels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "org_settings" ADD CONSTRAINT "org_settings_escalation_notify_template" CHECK ("org_settings"."escalation_notify_template" IS NULL OR "org_settings"."escalation_notify_template" ~ '^[a-z0-9_]{1,100}$');--> statement-breakpoint
ALTER TABLE "org_settings" ADD CONSTRAINT "org_settings_escalation_notify_language" CHECK ("org_settings"."escalation_notify_language" ~ '^[a-z]{2}(_[A-Z]{2})?$');--> statement-breakpoint
ALTER TABLE "org_settings" ADD CONSTRAINT "org_settings_escalation_notify_reasons" CHECK ("org_settings"."escalation_notify_reasons" @> ARRAY['lead_b2b','keluhan']::text[] AND "org_settings"."escalation_notify_reasons" <@ ARRAY['default','tanya_identitas','batas_balasan_ai','minta_manusia','keluhan','di_luar_knowledge','bantuan_pendaftaran','komersial','waitlist','lead_b2b','haccp_akhir']::text[]);--> statement-breakpoint
-- Migrasi kustom Tahap 4 (D-42; ADR-0025, maju saja): catatan notifikasi tidak boleh dihapus; identitas (eskalasi, penerima) tidak berubah; status hanya maju
-- (belum → diproses → terkirim/gagal/belum_pasti/dilewati; tidak kembali ke 'belum'; final tidak berubah; belum_pasti hanya menjadi terkirim/gagal). Kode galat TE033.
CREATE FUNCTION te_ai_escalation_notification_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ai_escalation_notifications: catatan notifikasi tidak boleh dihapus' USING ERRCODE = 'TE033';
  END IF;
  IF NEW.id <> OLD.id OR NEW.escalation_id <> OLD.escalation_id OR NEW.contact_id IS DISTINCT FROM OLD.contact_id OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'ai_escalation_notifications: kolom identitas tidak boleh diubah' USING ERRCODE = 'TE033';
  END IF;
  IF OLD.status <> 'belum' AND NEW.status = 'belum' THEN
    RAISE EXCEPTION 'ai_escalation_notifications: status tidak boleh kembali ke belum' USING ERRCODE = 'TE033';
  END IF;
  IF OLD.status IN ('terkirim','gagal','dilewati') AND NEW.status <> OLD.status THEN
    RAISE EXCEPTION 'ai_escalation_notifications: status sudah final' USING ERRCODE = 'TE033';
  END IF;
  IF OLD.status = 'belum_pasti' AND NEW.status NOT IN ('belum_pasti','terkirim','gagal') THEN
    RAISE EXCEPTION 'ai_escalation_notifications: belum_pasti hanya dapat menjadi terkirim/gagal' USING ERRCODE = 'TE033';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER ai_escalation_notifications_guard BEFORE UPDATE OR DELETE ON ai_escalation_notifications FOR EACH ROW EXECUTE FUNCTION te_ai_escalation_notification_guard();
