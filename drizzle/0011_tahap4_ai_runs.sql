CREATE TABLE "ai_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"purpose" text NOT NULL,
	"environment" text NOT NULL,
	"provider" text NOT NULL,
	"requested_model" text NOT NULL,
	"served_model" text,
	"served_provider" text,
	"agent_id" uuid,
	"agent_version_id" uuid,
	"source_versions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'berjalan' NOT NULL,
	"error_category" text,
	"http_status" integer,
	"prompt_tokens" integer,
	"completion_tokens" integer,
	"total_tokens" integer,
	"cost_usd" numeric(12, 6),
	"latency_ms" integer,
	"request_ref" text,
	"prompt_chars" integer DEFAULT 0 NOT NULL,
	"response_chars" integer,
	"created_by" uuid,
	CONSTRAINT "ai_runs_purpose" CHECK ("ai_runs"."purpose" IN ('jawab','simulasi','set_uji','probe')),
	CONSTRAINT "ai_runs_environment" CHECK ("ai_runs"."environment" IN ('development','test','staging','production')),
	CONSTRAINT "ai_runs_provider" CHECK ("ai_runs"."provider" IN ('openrouter','mock')),
	CONSTRAINT "ai_runs_model_len" CHECK (length("ai_runs"."requested_model") BETWEEN 1 AND 160),
	CONSTRAINT "ai_runs_status" CHECK ("ai_runs"."status" IN ('berjalan','ok','gagal')),
	CONSTRAINT "ai_runs_error_category" CHECK ("ai_runs"."error_category" IS NULL OR "ai_runs"."error_category" IN ('konfigurasi','pencatatan','autentikasi','kredit_habis','rate_limit','timeout','jaringan','server','permintaan_ditolak','respons_tidak_valid','tanpa_isi','anggaran','galat_internal')),
	CONSTRAINT "ai_runs_status_consistency" CHECK (("ai_runs"."status" = 'berjalan' AND "ai_runs"."finished_at" IS NULL AND "ai_runs"."error_category" IS NULL) OR ("ai_runs"."status" = 'ok' AND "ai_runs"."finished_at" IS NOT NULL AND "ai_runs"."error_category" IS NULL) OR ("ai_runs"."status" = 'gagal' AND "ai_runs"."finished_at" IS NOT NULL AND "ai_runs"."error_category" IS NOT NULL)),
	CONSTRAINT "ai_runs_numbers" CHECK (coalesce("ai_runs"."prompt_tokens",0) >= 0 AND coalesce("ai_runs"."completion_tokens",0) >= 0 AND coalesce("ai_runs"."total_tokens",0) >= 0 AND coalesce("ai_runs"."cost_usd",0) >= 0 AND coalesce("ai_runs"."latency_ms",0) >= 0 AND "ai_runs"."prompt_chars" >= 0 AND coalesce("ai_runs"."response_chars",0) >= 0),
	CONSTRAINT "ai_runs_ref_len" CHECK ("ai_runs"."request_ref" IS NULL OR length("ai_runs"."request_ref") <= 200)
);
--> statement-breakpoint
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_agent_id_ai_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."ai_agents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_agent_version_id_ai_agent_versions_id_fk" FOREIGN KEY ("agent_version_id") REFERENCES "public"."ai_agent_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_runs_created_idx" ON "ai_runs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "ai_runs_env_created_idx" ON "ai_runs" USING btree ("environment","created_at");--> statement-breakpoint
CREATE INDEX "ai_runs_running_idx" ON "ai_runs" USING btree ("created_at") WHERE "ai_runs"."status" = 'berjalan';
--> statement-breakpoint

-- Migrasi kustom Tahap 4 butir 7 (maju saja): catatan pemakaian AI hanya bertambah. Kode galat TE030 (src/db/client.ts PG_ERR).
-- Satu-satunya perubahan sah: baris `berjalan` diselesaikan SEKALI menjadi `ok`/`gagal`; kolom identitas panggilan tidak pernah berubah; tidak ada DELETE.
CREATE FUNCTION te_ai_run_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ai_runs: catatan pemakaian AI tidak boleh dihapus' USING ERRCODE = 'TE030';
  END IF;
  IF OLD.status <> 'berjalan' THEN
    RAISE EXCEPTION 'ai_runs: catatan yang sudah selesai tidak boleh diubah' USING ERRCODE = 'TE030';
  END IF;
  IF NEW.status = 'berjalan' THEN
    RAISE EXCEPTION 'ai_runs: catatan berjalan hanya dapat diselesaikan menjadi ok atau gagal' USING ERRCODE = 'TE030';
  END IF;
  IF NEW.id <> OLD.id OR NEW.created_at <> OLD.created_at OR NEW.purpose <> OLD.purpose OR NEW.environment <> OLD.environment
     OR NEW.provider <> OLD.provider OR NEW.requested_model <> OLD.requested_model OR NEW.agent_id IS DISTINCT FROM OLD.agent_id
     OR NEW.agent_version_id IS DISTINCT FROM OLD.agent_version_id OR NEW.source_versions <> OLD.source_versions
     OR NEW.prompt_chars <> OLD.prompt_chars OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'ai_runs: kolom identitas panggilan tidak boleh diubah' USING ERRCODE = 'TE030';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER ai_runs_guard BEFORE UPDATE OR DELETE ON ai_runs FOR EACH ROW EXECUTE FUNCTION te_ai_run_guard();
