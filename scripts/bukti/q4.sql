-- ════════════════════════════════════════════════════════════════════════════
-- q4.sql — Kueri bukti uji nyata Gate 4 + sisa Gate 3 (D1.3, menjawab G3I-02)
--
-- BACA-SAJA, hanya hitungan dan label teknis. Tidak mencetak isi chat, nama, nomor, token,
-- maupun isi catatan. Nama channel/agent/tim dan kode program boleh muncul (bukan data pelanggan).
--
-- Cara pakai (operator cukup menjalankan berkas ini; jangan mengetik ulang kueri):
--   sudo docker exec -i deploy-db-1 psql -U postgres -d teone_staging < scripts/bukti/q4.sql > q4-<label>.txt
--   (atau: bash scripts/bukti/jalankan-q4.sh <label>  — membungkus perintah di atas + hash berkas)
-- Jendela audit bawaan 3 jam; ubah dengan:  psql ... -v jendela='6 hours' -f scripts/bukti/q4.sql
--
-- Keluaran: satu baris per fakta "kunci|nilai". Baris PERTAMA = stempel waktu server (UTC dan WIB).
-- Baris TERAKHIR = `sha256_keluaran|<hex>` = SHA-256 dari SEMUA baris sebelumnya (tiap baris diakhiri
-- satu LF). Pemeriksa dapat menghitung ulang dari berkas keluaran:
--   head -n -1 q4-<label>.txt | sha256sum        → harus sama dengan nilai pada baris terakhir
-- Hash ini bukti bahwa berkas tidak diubah sejak dicetak oleh server; ia bukan tanda tangan
-- (siapa pun yang menjalankan kueri dapat mencetak ulang). Ambil kueri SEBELUM dan SESUDAH uji.
-- ════════════════════════════════════════════════════════════════════════════
\set QUIET on
\set ON_ERROR_STOP on
\pset tuples_only on
\pset format unaligned
\pset fieldsep '|'
\if :{?jendela}
\else
  \set jendela '3 hours'
\endif

begin read only;
set local statement_timeout = '20s';

with q(ord, line) as (
  -- 000 identitas sesi kueri (waktu dari jam server database)
  select 1, 'jam_utc|' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
  union all select 2, 'jam_wib|' || to_char(now() at time zone 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS "WIB"')
  union all select 3, 'database|' || current_database()
  union all select 4, 'migrasi_terapan|' || (select count(*) from drizzle.__drizzle_migrations)
  union all select 5, 'jendela_audit|' || :'jendela'

  -- 100 feature flag (tanpa baris override = MATI, fail-closed)
  union all select 100, 'flag ' || key || '|' || enabled::text from feature_flag_overrides

  -- 150 kill switch: yang MENYALA sekarang + riwayat total
  union all select 150, 'kill_switch_menyala ' || scope_type || ' ' || coalesce(left(scope_ref, 8), '-') || '|' || to_char(engaged_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    from kill_switches where engaged
  union all select 151, 'kill_switch_menyala_total|' || count(*) filter (where engaged) from kill_switches
  union all select 152, 'kill_switch_baris_total|' || count(*) from kill_switches

  -- 200 channel dan koneksi (tanpa nomor/ID Meta)
  union all select 200, 'channel ' || c.name || '|operasional=' || c.is_operational || ' arsip=' || (c.archived_at is not null)
    || ' koneksi=' || (cc.channel_id is not null) || ' test_mode=' || coalesce(cc.test_mode::text, '-')
    || ' verifikasi=' || coalesce(cc.verification_status, '-')
    from channels c left join channel_connections cc on cc.channel_id = c.id
  union all select 201, 'penerima_uji_aktif|' || count(*) from test_recipients where active
  union all select 202, 'penerima_notifikasi_tim_aktif|' || count(*) from team_notify_contacts where active

  -- 250 pengaturan organisasi terkait AI (tanpa isi template selain nama)
  union all select 250, 'org ai_reply_limit_per_hour|' || coalesce(ai_reply_limit_per_hour::text, '-') from org_settings
  union all select 251, 'org notifikasi_channel_terisi|' || (escalation_notify_channel_id is not null) from org_settings
  union all select 252, 'org notifikasi_template|' || coalesce(escalation_notify_template, '-') from org_settings
  union all select 253, 'org notifikasi_alasan|' || coalesce(array_to_string(escalation_notify_reasons, ','), '-') from org_settings

  -- 300 agent, versi terbit, penempatan
  union all select 300, 'agent ' || a.name || '|status=' || a.status || ' contoh=' || a.is_sample
    || ' versi_terbit=' || coalesce((select max(v.version_no)::text from ai_agent_versions v where v.agent_id = a.id and v.status = 'terbit'), '-')
    || ' draft=' || exists (select 1 from ai_agent_versions v where v.agent_id = a.id and v.status = 'draft')
    from ai_agents a
  -- 302: pemetaan alasan eskalasi -> tim pada versi TERBIT (nama tim saja; tanpa teks pesan)
  union all select 302, 'agent_eskalasi ' || a.name || ' v' || v.version_no || ' ' || (e.item->>'alasan') || '|' || coalesce((select t.name from teams t where t.id::text = e.item->>'timId'), 'TANPA_TIM')
    from ai_agent_versions v join ai_agents a on a.id = v.agent_id
    cross join lateral jsonb_array_elements(case when jsonb_typeof(v.config->'eskalasi') = 'array' then v.config->'eskalasi' else '[]'::jsonb end) as e(item)
    where v.status = 'terbit'
  union all select 301, 'penempatan ' || c.name || '|' || a.name
    from ai_channel_agents p join channels c on c.id = p.channel_id join ai_agents a on a.id = p.agent_id where p.ended_at is null

  -- 350 Kartu Program dan Jadwal Aktif (status efektif SEBENARNYA dihitung kode; di sini hanya pendekatan: Buka + cut-off belum lewat)
  union all select 350, 'kartu_program ' || status || '|' || count(*) from program_cards group by status
  union all select 351, 'jadwal ' || publish_status || ' ' || manual_status || '|' || count(*) from program_batches group by publish_status, manual_status
  union all select 352, 'jadwal_terbuka_pendekatan|' || count(*) from program_batches
    where publish_status = 'terbit' and manual_status = 'buka' and cutoff_at is not null and cutoff_at > now()
  union all select 353, 'jadwal_cutoff_terdekat_utc|' || coalesce(to_char(min(cutoff_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI"Z"'), '-') from program_batches
    where publish_status = 'terbit' and manual_status = 'buka' and cutoff_at > now()
  union all select 354, 'jadwal_buka_cutoff_sudah_lewat|' || count(*) from program_batches
    where publish_status = 'terbit' and manual_status = 'buka' and (cutoff_at is null or cutoff_at <= now())
  union all select 355, 'jadwal_terbuka_pendekatan_per_kode ' || kode || '|' || count(*) from program_batches
    where publish_status = 'terbit' and manual_status = 'buka' and cutoff_at > now() group by kode
  union all select 356, 'jadwal_contoh_terbit|' || count(*) from program_batches where is_sample and publish_status = 'terbit'
  -- Sidik jadwal terbit: SHA-256 atas kolom yang menentukan jawaban (kode, batch, kota, skema, status, cut-off, tanggal, harga, DP, link, versi), urut tetap.
  -- Dicatat sebagai BUKTI keadaan jadwal saat S3 dan sebelum/sesudah kelompok U* (rencana §8; auditor 4 Des: bukan prasyarat kunci — beda sidik cukup dicatat). Tidak memuat catatan internal.
  union all select 357, 'jadwal_sidik_sha256|' || coalesce(encode(sha256(convert_to(string_agg(
      concat_ws('~', kode, batch_code, kota, skema, manual_status, coalesce(to_char(cutoff_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), ''), coalesce(training_dates, ''),
        coalesce(price_text, ''), coalesce(dp_text, ''), coalesce(registration_url, ''), version::text), E'\n' order by kode, batch_code, kota, skema, id), 'UTF8')), 'hex'), 'kosong')
    from program_batches where publish_status = 'terbit'

  -- 400 percakapan dan pesan
  union all select 400, 'percakapan|' || count(*) from conversations
  union all select 401, 'percakapan ai_status=' || ai_status || ' alasan=' || coalesce(ai_off_reason, '-') || '|' || count(*) from conversations group by ai_status, ai_off_reason
  union all select 402, 'percakapan perlu_ditinjau ' || review_flag || '|' || count(*) from conversations where review_flag is not null group by review_flag
  union all select 403, 'percakapan eskalasi_tercatat|' || count(*) from conversations where escalated_at is not null
  union all select 404, 'percakapan lead_nyasar|' || count(*) from conversations where stray_lead
  union all select 410, 'pesan ' || direction || ' ' || source || ' status=' || coalesce(status, '-') || '|' || count(*) from messages group by direction, source, status
  union all select 411, 'pesan_unread_eligible|' || count(*) from messages where unread_eligible
  union all select 412, 'pesan_history|' || count(*) from messages where is_history
  union all select 413, 'ai_event ' || from_status || '>' || to_status || ' ' || coalesce(reason, '-') || '|' || count(*) from conversation_ai_events group by 1, from_status, to_status, reason

  -- 450 event masuk (idempotensi webhook, S7)
  union all select 450, 'event_masuk ' || kind || ' ' || status || ' ' || coalesce(quarantine_reason, '-') || '|' || count(*) from inbound_events group by kind, status, quarantine_reason

  -- 500 otomatisasi dan outbox
  union all select 500, 'job ' || kind || ' ' || status || ' ' || coalesce(status_reason, '-') || '|' || count(*) from automation_jobs group by kind, status, status_reason
  union all select 501, 'job_dengan_pesan_keluar|' || count(*) from automation_jobs where outbound_message_id is not null
  union all select 510, 'outbox ' || status || '|' || count(*) from domain_outbox group by status
  union all select 511, 'outbox_pending_tertua_detik|' || coalesce(floor(extract(epoch from now() - min(created_at)))::text, '-') from domain_outbox where status = 'pending'

  -- 550 eskalasi dan notifikasi tim
  union all select 550, 'eskalasi ' || kind || ' ' || reason || ' routed=' || routed || ' pengantar=' || intro_status || ' ' || coalesce(intro_skip_reason, '-') || '|' || count(*) from ai_escalations group by kind, reason, routed, intro_status, intro_skip_reason
  union all select 551, 'eskalasi_gagal_rute|' || count(*) from ai_escalations where failure_reason is not null
  union all select 552, 'notifikasi_tim ' || status || ' ' || coalesce(skip_reason, '-') || ' ' || coalesce(error_category, '-') || '|' || count(*) from ai_escalation_notifications group by status, skip_reason, error_category

  -- 600 pemakaian AI (biaya kosong = BELUM DIKETAHUI, bukan nol)
  union all select 600, 'ai_run ' || purpose || ' ' || environment || ' ' || provider || ' ' || status || ' ' || coalesce(error_category, '-')
    || '|n=' || count(*) || ' biaya_usd=' || coalesce(sum(cost_usd)::text, '0') || ' biaya_kosong=' || count(*) filter (where cost_usd is null)
    || ' token=' || coalesce(sum(total_tokens)::text, '0')
    from ai_runs group by purpose, environment, provider, status, error_category
  union all select 601, 'ai_run_model_dilayani ' || coalesce(served_model, '-') || ' via ' || coalesce(served_provider, '-') || ' (diminta ' || requested_model || ')|' || count(*)
    from ai_runs where provider <> 'mock' group by served_model, served_provider, requested_model
  union all select 602, 'ai_run_latensi_ms_p50_p95_jawab|' || coalesce(percentile_disc(0.5) within group (order by latency_ms)::text, '-')
    || ' ' || coalesce(percentile_disc(0.95) within group (order by latency_ms)::text, '-')
    from ai_runs where purpose = 'jawab' and status = 'ok'
  union all select 610, 'ai_biaya_bulan_ini_usd_bukan_mock|' || coalesce(sum(r.cost_usd)::text, '0') || ' (zona ' || o.timezone || ')'
    from org_settings o left join ai_runs r on r.provider <> 'mock'
      and r.created_at >= date_trunc('month', now() at time zone o.timezone) at time zone o.timezone group by o.timezone
  union all select 611, 'ai_biaya_tidak_diketahui_bulan_ini|' || count(*)
    from org_settings o join ai_runs r on r.provider <> 'mock' and r.cost_usd is null and r.status in ('berjalan', 'ok')
      and r.created_at >= date_trunc('month', now() at time zone o.timezone) at time zone o.timezone
  union all select 620, 'batas_biaya_tercapai total=' || count(*) || ' belum_selesai=' || count(*) filter (where resolved_at is null) || '|' || coalesce(max(to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')), '-') from ai_budget_trips

  -- 640 memori data pelanggan + hitungan gerbang nama+kota D-48 (HANYA boolean/hitungan; nilai nama/kota/kualifikasi TIDAK dicetak). Butuh image yang memuat migrasi 0019 (PR #70).
  union all select 640, 'memori_pelanggan percakapan=' || left(conversation_id::text, 8) || '|nama_terisi=' || (nama is not null) || ' kota_terisi=' || (kota is not null) || ' kualifikasi_terisi=' || (kualifikasi is not null) || ' gate_requests=' || gate_requests
    from conversation_customer_facts
  union all select 641, 'gerbang_terkirim_jendela ' || (metadata->'gerbang'->>'kind') || ' ke-' || (metadata->'gerbang'->>'request') || '|' || count(*)
    from audit_log where action = 'ai_reply.committed' and metadata->'gerbang' is not null and occurred_at > now() - :'jendela'::interval group by metadata->'gerbang'->>'kind', metadata->'gerbang'->>'request'

  -- 700 audit dalam jendela (aksi + hasil saja)
  union all select 700, 'audit ' || action || ' ' || result || '|' || count(*) from audit_log where occurred_at > now() - :'jendela'::interval group by action, result
  union all select 701, 'audit_total_seumur|' || count(*) from audit_log
)
select line from (
  select ord, line from q
  union all
  select 999999, 'sha256_keluaran|' || encode(sha256(convert_to((select string_agg(line || E'\n', '' order by ord, line) from q), 'UTF8')), 'hex')
) z
order by ord, line;

rollback;
