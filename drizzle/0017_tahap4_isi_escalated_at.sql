-- U17-09 (Tahap 4): isi ulang `conversations.escalated_at` untuk percakapan yang SUDAH dieskalasi sebelum perbaikan.
-- Sebelum perbaikan hanya tombol eskalasi manual yang mengisi kolom ini; eskalasi oleh AI (pipeline jawab, batas balasan D-29, batas biaya) tidak,
-- sehingga filter/penanda "Eskalasi" inbox tidak menampilkannya. Sumber tunggal: jejak perubahan status AI (`conversation_ai_events`) berpindah ke Off
-- dengan alasan 'eskalasi' — jalur yang sama dengan yang kini mengisi kolom (setAiState). Waktu = eskalasi PERTAMA.
-- Hanya DML, hanya baris yang masih kosong (idempoten; nilai yang sudah ada tidak diubah). Tanpa perubahan skema; tanpa DROP/DELETE.
UPDATE "conversations" c
SET "escalated_at" = e.first_at
FROM (
  SELECT "conversation_id", min("created_at") AS first_at
  FROM "conversation_ai_events"
  WHERE "to_status" = 'off' AND "reason" = 'eskalasi'
  GROUP BY "conversation_id"
) e
WHERE c."id" = e."conversation_id" AND c."escalated_at" IS NULL;
