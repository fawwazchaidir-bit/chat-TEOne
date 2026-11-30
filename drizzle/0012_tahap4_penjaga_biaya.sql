CREATE TABLE "ai_budget_trips" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"environment" text NOT NULL,
	"reason" text NOT NULL,
	"spent_usd" numeric(12, 6) NOT NULL,
	"limit_usd" numeric(12, 2) NOT NULL,
	"unknown_runs" integer DEFAULT 0 NOT NULL,
	"escalated_conversations" integer DEFAULT 0 NOT NULL,
	"acknowledged_at" timestamp with time zone,
	"acknowledged_by" uuid,
	"resolved_at" timestamp with time zone,
	"resolved_by" uuid,
	"resolve_note" text,
	CONSTRAINT "ai_budget_trips_environment" CHECK ("ai_budget_trips"."environment" IN ('development','test','staging','production')),
	CONSTRAINT "ai_budget_trips_reason" CHECK ("ai_budget_trips"."reason" IN ('batas_bulanan','kredit_provider_habis')),
	CONSTRAINT "ai_budget_trips_numbers" CHECK ("ai_budget_trips"."spent_usd" >= 0 AND "ai_budget_trips"."limit_usd" > 0 AND "ai_budget_trips"."unknown_runs" >= 0 AND "ai_budget_trips"."escalated_conversations" >= 0),
	CONSTRAINT "ai_budget_trips_resolve_consistency" CHECK (("ai_budget_trips"."resolved_at" IS NULL AND "ai_budget_trips"."resolved_by" IS NULL AND "ai_budget_trips"."resolve_note" IS NULL) OR ("ai_budget_trips"."resolved_at" IS NOT NULL AND "ai_budget_trips"."resolved_by" IS NOT NULL AND length(btrim(coalesce("ai_budget_trips"."resolve_note", ''))) > 0))
);
--> statement-breakpoint
ALTER TABLE "org_settings" ADD COLUMN "ai_reply_limit_per_hour" integer DEFAULT 20 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_budget_trips_open_idx" ON "ai_budget_trips" USING btree ("environment") WHERE "ai_budget_trips"."resolved_at" IS NULL;--> statement-breakpoint
CREATE INDEX "ai_budget_trips_created_idx" ON "ai_budget_trips" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "org_settings" ADD CONSTRAINT "org_settings_ai_reply_limit" CHECK ("org_settings"."ai_reply_limit_per_hour" >= 1 AND "org_settings"."ai_reply_limit_per_hour" <= 1000);--> statement-breakpoint

-- Migrasi kustom Tahap 4 butir 8 (maju saja): catatan batas biaya tidak boleh dihapus; kolom identitas tidak berubah; "diketahui" dan "diselesaikan"
-- hanya diisi SEKALI (tidak dapat dikosongkan atau diganti). Kode galat TE031 (src/db/client.ts PG_ERR).
CREATE FUNCTION te_ai_budget_trip_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ai_budget_trips: catatan batas biaya tidak boleh dihapus' USING ERRCODE = 'TE031';
  END IF;
  IF NEW.id <> OLD.id OR NEW.created_at <> OLD.created_at OR NEW.environment <> OLD.environment OR NEW.reason <> OLD.reason
     OR NEW.spent_usd <> OLD.spent_usd OR NEW.limit_usd <> OLD.limit_usd OR NEW.unknown_runs <> OLD.unknown_runs
     OR NEW.escalated_conversations < OLD.escalated_conversations THEN
    RAISE EXCEPTION 'ai_budget_trips: kolom identitas catatan tidak boleh diubah' USING ERRCODE = 'TE031';
  END IF;
  IF (OLD.acknowledged_at IS NOT NULL AND (NEW.acknowledged_at IS DISTINCT FROM OLD.acknowledged_at OR NEW.acknowledged_by IS DISTINCT FROM OLD.acknowledged_by))
     OR (OLD.resolved_at IS NOT NULL AND (NEW.resolved_at IS DISTINCT FROM OLD.resolved_at OR NEW.resolved_by IS DISTINCT FROM OLD.resolved_by OR NEW.resolve_note IS DISTINCT FROM OLD.resolve_note)) THEN
    RAISE EXCEPTION 'ai_budget_trips: status diketahui/diselesaikan hanya diisi sekali' USING ERRCODE = 'TE031';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER ai_budget_trips_guard BEFORE UPDATE OR DELETE ON ai_budget_trips FOR EACH ROW EXECUTE FUNCTION te_ai_budget_trip_guard();
