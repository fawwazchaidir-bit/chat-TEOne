# Bukti visual: banner AI mengikuti flag `ai_answers` (ADR-0052)

Terbukti simulasi: server produksi sungguhan + Chromium + PostgreSQL nyata; tanpa Meta, tanpa provider AI, tanpa data pelanggan. Gambar = potongan wilayah banner pada keempat halaman (AI Agents, Knowledge, Kartu Program, Jadwal Aktif) pada dua keadaan flag (`mati`, `menyala`) dan dua lebar (komputer 1280, HP 390), `deviceScaleFactor` 1. Dihasilkan `tests/e2e/g4z-banner-ai-flag.spec.ts` dengan `E2E_SHOT_DIR` dan `E2E_SHOT_VIEWPORT` (opsional; tidak memengaruhi asersi).

Banner menjelaskan SYARAT pemakaian sumber oleh AI; ia **bukan** bukti bahwa AI sedang menjawab di sebuah chat (AGENTS.md §3.7): kill switch, penempatan agent di channel, dan status AI tiap chat tetap menentukan.

Nama berkas: `<lebar>-banner-<halaman>-<keadaan>.png`.
