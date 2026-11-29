CREATE TABLE "program_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kode" text NOT NULL,
	"batch_code" text DEFAULT '' NOT NULL,
	"program" text DEFAULT '' NOT NULL,
	"skema" text DEFAULT '' NOT NULL,
	"kota" text DEFAULT '' NOT NULL,
	"manual_status" text NOT NULL,
	"cutoff_at" timestamp with time zone,
	"training_dates" text,
	"duration_text" text,
	"exam_date" text,
	"exam_location" text,
	"method" text,
	"price_text" text,
	"dp_text" text,
	"quota_text" text,
	"registration_url" text,
	"flyer_ref" text,
	"internal_note" text,
	"publish_status" text DEFAULT 'draft' NOT NULL,
	"published_by" uuid,
	"published_at" timestamp with time zone,
	"is_sample" boolean DEFAULT false NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "program_batches_kode_fmt" CHECK ("program_batches"."kode" ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{1,39}$'),
	CONSTRAINT "program_batches_text_len" CHECK (length("program_batches"."batch_code") <= 80 AND length("program_batches"."program") <= 200 AND length("program_batches"."skema") <= 120 AND length("program_batches"."kota") <= 80),
	CONSTRAINT "program_batches_manual_status" CHECK ("program_batches"."manual_status" IN ('buka','tutup','penuh','belum_ada_jadwal')),
	CONSTRAINT "program_batches_publish_status" CHECK ("program_batches"."publish_status" IN ('draft','terbit','diarsipkan')),
	CONSTRAINT "program_batches_published_meta" CHECK (("program_batches"."publish_status" = 'draft' AND "program_batches"."published_at" IS NULL) OR ("program_batches"."publish_status" <> 'draft' AND "program_batches"."published_at" IS NOT NULL AND "program_batches"."published_by" IS NOT NULL)),
	CONSTRAINT "program_batches_version" CHECK ("program_batches"."version" >= 1),
	CONSTRAINT "program_batches_url" CHECK ("program_batches"."registration_url" IS NULL OR ("program_batches"."registration_url" ~ '^https://[^[:space:]]+$' AND length("program_batches"."registration_url") <= 2000 AND "program_batches"."registration_url" !~ '^https://[^/?#]*[@]' AND "program_batches"."registration_url" !~ '^https://[^/?#]+/?$')),
	CONSTRAINT "program_batches_cells_len" CHECK (coalesce(length("program_batches"."training_dates"),0) <= 300 AND coalesce(length("program_batches"."duration_text"),0) <= 300 AND coalesce(length("program_batches"."exam_date"),0) <= 300 AND coalesce(length("program_batches"."exam_location"),0) <= 300 AND coalesce(length("program_batches"."method"),0) <= 300 AND coalesce(length("program_batches"."price_text"),0) <= 300 AND coalesce(length("program_batches"."dp_text"),0) <= 300 AND coalesce(length("program_batches"."quota_text"),0) <= 100 AND coalesce(length("program_batches"."flyer_ref"),0) <= 300 AND coalesce(length("program_batches"."internal_note"),0) <= 1000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "program_batches_key_unique" ON "program_batches" USING btree (lower("kode"),lower("batch_code"),lower("skema"),lower("kota"));--> statement-breakpoint
CREATE INDEX "program_batches_kode_idx" ON "program_batches" USING btree (lower("kode"));
--> statement-breakpoint
-- Bagian SQL manual (tidak dihasilkan drizzle-kit): penjaga integritas JADWAL AKTIF (Tahap 4, ADR-0014). Maju saja; hanya menyentuh tabel baru.
-- TE020: versi baris wajib naik tepat 1 · TE021: KODE program tidak dapat diubah (identitas baris) · TE022: hanya baris draft yang dapat dihapus (baris terbit/diarsipkan adalah riwayat; arsipkan, jangan hapus).
CREATE FUNCTION te_batch_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF lower(NEW.kode) <> lower(OLD.kode) THEN
      RAISE EXCEPTION 'KODE program pada baris jadwal tidak dapat diubah; buat baris baru' USING ERRCODE = 'TE021';
    END IF;
    IF NEW.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'Versi baris jadwal harus naik tepat 1 pada setiap perubahan' USING ERRCODE = 'TE020';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.publish_status <> 'draft' THEN
    RAISE EXCEPTION 'Hanya baris jadwal berstatus draft yang dapat dihapus; baris terbit/diarsipkan adalah riwayat' USING ERRCODE = 'TE022';
  END IF;
  RETURN OLD;
END $$;
--> statement-breakpoint
CREATE TRIGGER program_batches_update_guard BEFORE UPDATE ON program_batches FOR EACH ROW EXECUTE FUNCTION te_batch_guard();
--> statement-breakpoint
CREATE TRIGGER program_batches_delete_guard BEFORE DELETE ON program_batches FOR EACH ROW EXECUTE FUNCTION te_batch_guard();
