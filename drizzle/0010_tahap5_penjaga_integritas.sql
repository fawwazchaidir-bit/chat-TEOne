-- Migrasi kustom Tahap 5 (maju saja): penjaga integritas di DATABASE (bukan hanya aplikasi). Kode galat TE015–TE018 (src/db/client.ts PG_ERR).
-- Prinsip: hal yang TIDAK BOLEH pernah salah (label tertukar channel, riwayat diubah, data pipeline dengan rujukan silang, penimpaan diam-diam) ditegakkan PostgreSQL.

-- 1) Label pada percakapan: channel label HARUS sama dengan channel percakapan (TE015) — label tidak mungkin tercatat pada channel yang salah. Kunci pasangan tidak dapat dipindah.
CREATE FUNCTION te_conv_label_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ch uuid;
BEGIN
  SELECT channel_id INTO ch FROM conversations WHERE id = NEW.conversation_id;
  IF ch IS DISTINCT FROM NEW.channel_id THEN
    RAISE EXCEPTION '%: channel (%) tidak sama dengan channel percakapan (%)', TG_TABLE_NAME, NEW.channel_id, ch USING ERRCODE = 'TE015';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.conversation_id <> OLD.conversation_id OR NEW.label_id <> OLD.label_id OR NEW.channel_id <> OLD.channel_id) THEN
    RAISE EXCEPTION '%: percakapan/label/channel tidak boleh dipindah', TG_TABLE_NAME USING ERRCODE = 'TE015';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER conversation_labels_guard BEFORE INSERT OR UPDATE ON conversation_labels
  FOR EACH ROW EXECUTE FUNCTION te_conv_label_guard();
--> statement-breakpoint
CREATE TRIGGER conversation_label_events_guard BEFORE INSERT ON conversation_label_events
  FOR EACH ROW EXECUTE FUNCTION te_conv_label_guard();
--> statement-breakpoint

-- 2) Riwayat APPEND-ONLY (berlaku bahkan untuk pemilik tabel; hak aplikasi juga dicabut di db/grants.sql). Kode 42501 sama dengan log AI/catatan Tahap 3.
CREATE FUNCTION te_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% bersifat append-only: % ditolak', TG_TABLE_NAME, TG_OP USING ERRCODE = '42501';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER conversation_label_events_immutable BEFORE UPDATE OR DELETE ON conversation_label_events
  FOR EACH ROW EXECUTE FUNCTION te_append_only();
--> statement-breakpoint
CREATE TRIGGER label_rule_versions_immutable BEFORE UPDATE OR DELETE ON label_rule_versions
  FOR EACH ROW EXECUTE FUNCTION te_append_only();
--> statement-breakpoint
CREATE TRIGGER pipeline_item_events_immutable BEFORE UPDATE OR DELETE ON pipeline_item_events
  FOR EACH ROW EXECUTE FUNCTION te_append_only();
--> statement-breakpoint

-- 3) Versi harus naik tepat 1 pada setiap perubahan (TE018): tidak ada UPDATE yang dapat menimpa diam-diam tanpa mengubah nomor versi.
--    (Aplikasi memakai UPDATE ... WHERE version = <yang dibaca> sehingga pembaruan bersamaan terdeteksi; trigger ini lapis kedua.)
CREATE FUNCTION te_version_bump_required() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION '%: versi harus naik tepat 1 (dari % menjadi %)', TG_TABLE_NAME, OLD.version, NEW.version USING ERRCODE = 'TE018';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER pipeline_items_version BEFORE UPDATE ON pipeline_items
  FOR EACH ROW EXECUTE FUNCTION te_version_bump_required();
--> statement-breakpoint
CREATE TRIGGER label_rules_version BEFORE UPDATE ON label_rules
  FOR EACH ROW EXECUTE FUNCTION te_version_bump_required();
--> statement-breakpoint

-- 4) Data pipeline: status/alasan gagal/kategori keluhan harus milik pipeline yang sama (TE016); alasan gagal WAJIB saat status berkategori Gagal (TE017);
--    chat terkait harus berada di channel yang sama dengan data (TE016); `closed_at` dan `status_changed_at` dihitung di sini dari kategori status.
CREATE FUNCTION te_pipeline_item_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st record; old_cat text; ro record; pk text; ch uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.pipeline_id <> OLD.pipeline_id THEN
    RAISE EXCEPTION 'pipeline_items: data tidak boleh dipindah antar pipeline' USING ERRCODE = 'TE016';
  END IF;
  SELECT pipeline_id, category INTO st FROM pipeline_statuses WHERE id = NEW.status_id;
  IF st.pipeline_id IS DISTINCT FROM NEW.pipeline_id THEN
    RAISE EXCEPTION 'pipeline_items: status bukan milik pipeline ini' USING ERRCODE = 'TE016';
  END IF;
  IF st.category = 'gagal' AND NEW.fail_reason_id IS NULL THEN
    RAISE EXCEPTION 'pipeline_items: alasan gagal wajib diisi untuk status berkategori Gagal' USING ERRCODE = 'TE017';
  END IF;
  IF NEW.fail_reason_id IS NOT NULL THEN
    SELECT pipeline_id, kind INTO ro FROM pipeline_options WHERE id = NEW.fail_reason_id;
    IF ro.pipeline_id IS DISTINCT FROM NEW.pipeline_id OR ro.kind IS DISTINCT FROM 'alasan_gagal' THEN
      RAISE EXCEPTION 'pipeline_items: alasan gagal tidak sah untuk pipeline ini' USING ERRCODE = 'TE017';
    END IF;
  END IF;
  IF NEW.complaint_category_id IS NOT NULL THEN
    SELECT pipeline_id, kind INTO ro FROM pipeline_options WHERE id = NEW.complaint_category_id;
    SELECT kind INTO pk FROM pipelines WHERE id = NEW.pipeline_id;
    IF ro.pipeline_id IS DISTINCT FROM NEW.pipeline_id OR ro.kind IS DISTINCT FROM 'kategori_keluhan' OR pk IS DISTINCT FROM 'komplain' THEN
      RAISE EXCEPTION 'pipeline_items: kategori keluhan hanya untuk pipeline komplain dan harus milik pipeline ini' USING ERRCODE = 'TE016';
    END IF;
  END IF;
  IF NEW.conversation_id IS NOT NULL THEN
    SELECT channel_id INTO ch FROM conversations WHERE id = NEW.conversation_id;
    IF ch IS DISTINCT FROM NEW.channel_id THEN
      RAISE EXCEPTION 'pipeline_items: channel data tidak sama dengan channel percakapan' USING ERRCODE = 'TE016';
    END IF;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.status_changed_at := now();
    NEW.closed_at := CASE WHEN st.category = 'terbuka' THEN NULL ELSE now() END;
  ELSIF NEW.status_id IS DISTINCT FROM OLD.status_id THEN
    SELECT category INTO old_cat FROM pipeline_statuses WHERE id = OLD.status_id;
    NEW.status_changed_at := now();
    NEW.closed_at := CASE WHEN st.category = 'terbuka' THEN NULL WHEN old_cat <> 'terbuka' THEN OLD.closed_at ELSE now() END;
  ELSE
    NEW.closed_at := OLD.closed_at;
    NEW.status_changed_at := OLD.status_changed_at;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER pipeline_items_guard BEFORE INSERT OR UPDATE ON pipeline_items
  FOR EACH ROW EXECUTE FUNCTION te_pipeline_item_guard();
--> statement-breakpoint

-- 5) Definisi pipeline: jenis pipeline tidak berubah; status/opsi tidak berpindah pipeline; kategori keluhan hanya pada pipeline komplain (TE016).
CREATE FUNCTION te_pipeline_def_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pk text;
BEGIN
  IF TG_TABLE_NAME = 'pipelines' THEN
    IF TG_OP = 'UPDATE' AND NEW.kind <> OLD.kind THEN
      RAISE EXCEPTION 'pipelines: jenis pipeline tidak boleh diubah' USING ERRCODE = 'TE016';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.pipeline_id <> OLD.pipeline_id THEN
    RAISE EXCEPTION '%: tidak boleh dipindah antar pipeline', TG_TABLE_NAME USING ERRCODE = 'TE016';
  END IF;
  -- IF bersarang (bukan `AND`): PL/pgSQL tidak menjamin urutan evaluasi, dan `NEW.kind` TIDAK ada pada pipeline_statuses.
  IF TG_TABLE_NAME = 'pipeline_options' THEN
    IF NEW.kind = 'kategori_keluhan' THEN
      SELECT kind INTO pk FROM pipelines WHERE id = NEW.pipeline_id;
      IF pk IS DISTINCT FROM 'komplain' THEN
        RAISE EXCEPTION 'pipeline_options: kategori keluhan hanya untuk pipeline komplain' USING ERRCODE = 'TE016';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER pipelines_guard BEFORE UPDATE ON pipelines FOR EACH ROW EXECUTE FUNCTION te_pipeline_def_guard();
--> statement-breakpoint
CREATE TRIGGER pipeline_statuses_guard BEFORE INSERT OR UPDATE ON pipeline_statuses FOR EACH ROW EXECUTE FUNCTION te_pipeline_def_guard();
--> statement-breakpoint
CREATE TRIGGER pipeline_options_guard BEFORE INSERT OR UPDATE ON pipeline_options FOR EACH ROW EXECUTE FUNCTION te_pipeline_def_guard();
--> statement-breakpoint

-- 6) Indeks untuk laporan (percakapan baru per hari/channel). Tabel lama; hanya menambah indeks (expand).
CREATE INDEX IF NOT EXISTS conversations_created_idx ON conversations (created_at);
--> statement-breakpoint

-- 7) Perubahan label menaikkan `change_at` percakapan (memakai fungsi Tahap 3) sehingga chip label di inbox ikut diperbarui lewat umpan perubahan.
--    Hanya penanda waktu tampilan; TIDAK mengubah status AI, penugasan, atau pesan.
CREATE TRIGGER conversation_labels_bump_conversation AFTER INSERT OR UPDATE ON conversation_labels
  FOR EACH ROW EXECUTE FUNCTION te_conversation_bump();
