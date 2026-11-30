CREATE TABLE "program_card_codes" (
	"program_card_id" uuid NOT NULL,
	"kode" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "program_card_codes_program_card_id_kode_pk" PRIMARY KEY("program_card_id","kode"),
	CONSTRAINT "program_card_codes_fmt" CHECK ("program_card_codes"."kode" ~ '^[A-Za-z0-9][A-Za-z0-9_.-]{1,39}$')
);
--> statement-breakpoint
ALTER TABLE "program_card_versions" ADD COLUMN "program_type" text;--> statement-breakpoint
ALTER TABLE "program_card_versions" ADD COLUMN "price_rule" text;--> statement-breakpoint
ALTER TABLE "program_card_versions" ADD COLUMN "source_version" text;--> statement-breakpoint
ALTER TABLE "program_card_versions" ADD COLUMN "source_updated_on" date;--> statement-breakpoint
ALTER TABLE "program_card_versions" ADD COLUMN "review_due_on" date;--> statement-breakpoint
ALTER TABLE "program_card_versions" ADD COLUMN "source_text" text;--> statement-breakpoint
ALTER TABLE "program_card_versions" ADD COLUMN "source_name" text;--> statement-breakpoint
ALTER TABLE "program_card_codes" ADD CONSTRAINT "program_card_codes_program_card_id_program_cards_id_fk" FOREIGN KEY ("program_card_id") REFERENCES "public"."program_cards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "program_card_codes_kode_unique" ON "program_card_codes" USING btree (lower("kode"));--> statement-breakpoint
ALTER TABLE "program_card_versions" ADD CONSTRAINT "program_card_versions_type" CHECK ("program_card_versions"."program_type" IS NULL OR "program_card_versions"."program_type" IN ('TERJADWAL','SESUAI_PERMINTAAN','JOB_B2B'));--> statement-breakpoint
ALTER TABLE "program_card_versions" ADD CONSTRAINT "program_card_versions_price_rule" CHECK ("program_card_versions"."price_rule" IS NULL OR "program_card_versions"."price_rule" IN ('LANGSUNG','GERBANG_SYARAT','TANPA_HARGA'));--> statement-breakpoint
ALTER TABLE "program_card_versions" ADD CONSTRAINT "program_card_versions_source_len" CHECK (coalesce(length("program_card_versions"."source_version"),0) <= 60 AND coalesce(length("program_card_versions"."source_name"),0) <= 200 AND coalesce(length("program_card_versions"."source_text"),0) <= 300000);
--> statement-breakpoint
-- Bagian SQL manual (tidak dihasilkan drizzle-kit): perluasan penjaga JADWAL AKTIF (Tahap 4 butir 3, ADR-0015). Maju saja; mengganti isi fungsi te_batch_guard() dari 0009.
-- TE023: data penawaran pada baris TERBIT tidak boleh berubah selagi tetap terbit (harus kembali ke draft dan diterbitkan ulang), dan baris terbit yang ditutup
-- tidak boleh dibuka kembali tanpa terbit ulang. Menutup (Tutup/Penuh/Belum ada jadwal), mengubah catatan internal/referensi flyer, dan mengarsipkan TIDAK dibatasi.
CREATE OR REPLACE FUNCTION te_batch_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF lower(NEW.kode) <> lower(OLD.kode) THEN
      RAISE EXCEPTION 'KODE program pada baris jadwal tidak dapat diubah; buat baris baru' USING ERRCODE = 'TE021';
    END IF;
    IF NEW.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'Versi baris jadwal harus naik tepat 1 pada setiap perubahan' USING ERRCODE = 'TE020';
    END IF;
    IF OLD.publish_status = 'terbit' THEN
      IF NEW.publish_status = 'terbit' THEN
        IF ROW(NEW.batch_code, NEW.program, NEW.skema, NEW.kota, NEW.cutoff_at, NEW.training_dates, NEW.duration_text, NEW.exam_date, NEW.exam_location, NEW.method, NEW.price_text, NEW.dp_text, NEW.quota_text, NEW.registration_url, NEW.is_sample)
           IS DISTINCT FROM
           ROW(OLD.batch_code, OLD.program, OLD.skema, OLD.kota, OLD.cutoff_at, OLD.training_dates, OLD.duration_text, OLD.exam_date, OLD.exam_location, OLD.method, OLD.price_text, OLD.dp_text, OLD.quota_text, OLD.registration_url, OLD.is_sample) THEN
          RAISE EXCEPTION 'Data penawaran pada baris jadwal yang terbit tidak dapat diubah; kembalikan ke draft lalu terbitkan ulang' USING ERRCODE = 'TE023';
        END IF;
        IF NEW.manual_status = 'buka' THEN
          IF OLD.manual_status <> 'buka' THEN
            RAISE EXCEPTION 'Baris jadwal terbit yang ditutup tidak dapat dibuka kembali tanpa diterbitkan ulang' USING ERRCODE = 'TE023';
          END IF;
        END IF;
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.publish_status <> 'draft' THEN
    RAISE EXCEPTION 'Hanya baris jadwal berstatus draft yang dapat dihapus; baris terbit/diarsipkan adalah riwayat' USING ERRCODE = 'TE022';
  END IF;
  RETURN OLD;
END $$;
