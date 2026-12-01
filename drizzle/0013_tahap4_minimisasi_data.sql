ALTER TABLE "ai_runs" ADD COLUMN "redactions" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint

-- Migrasi kustom Tahap 4 butir 9 (maju saja): hitungan minimisasi data (`redactions`) ikut menjadi kolom identitas panggilan yang tidak boleh diubah
-- setelah dicatat. Fungsi penjaga TE030 (0011) diganti, bukan ditambah; perilaku lainnya tidak berubah.
CREATE OR REPLACE FUNCTION te_ai_run_guard() RETURNS trigger LANGUAGE plpgsql AS $$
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
     OR NEW.prompt_chars <> OLD.prompt_chars OR NEW.created_by IS DISTINCT FROM OLD.created_by OR NEW.redactions <> OLD.redactions THEN
    RAISE EXCEPTION 'ai_runs: kolom identitas panggilan tidak boleh diubah' USING ERRCODE = 'TE030';
  END IF;
  RETURN NEW;
END;
$$;
