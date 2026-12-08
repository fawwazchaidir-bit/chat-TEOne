# Temuan U17-09 — Eskalasi oleh AI tidak menandai percakapan sebagai "Eskalasi" di inbox

| Bidang | Isi |
|---|---|
| ID | U17-09 |
| Ditemukan | 8 Des 2026, 13:01 WIB, staging, U17 langkah (b), percakapan pelanggan B (…2419) di Kemitraan Uji |
| Dilaporkan oleh | Sesi pemeriksa (Claude Code), dari data staging + pembacaan kode |
| Prioritas (usulan) | **Tinggi**: percakapan yang minta manusia bisa terlewat admin bila mengandalkan filter/penanda Eskalasi; menyentuh kriteria U4 "tampil di inbox filter Eskalasi" (CCP 4.5) |
| Status | **Terbuka — terkonfirmasi di UI** (8 Des ±13:05 WIB) |
| Penanggung jawab | Developer |

## Bukti
- Eskalasi AI tercatat: `ai_escalations` reason `minta_manusia`, Tim Admisi, routed=true, 12:59:31 WIB; AI off alasan `eskalasi` v1.
- Kolom `conversations.escalated_at` percakapan tersebut **NULL** (dibaca 13:01 WIB).
- q4 `percakapan eskalasi_tercatat` (dihitung dari `escalated_at`) = 0 pada q4-u17-sebelum, padahal sudah ada 8 eskalasi AI di percakapan …4062 sejak pagi (U2, U4–U7, dst.). Ini menunjukkan pola yang sama sejak awal uji.

## Penyebab (dari membaca kode, belum diuji)
- Filter dan penanda inbox memakai `conversations.escalated_at`: `src/modules/inbox/list.ts:43` (filter), `:83` (penanda `escalated`), `:122` (jumlah).
- `escalated_at` hanya diisi oleh tombol eskalasi manual di inbox: `src/modules/inbox/actions.ts:115`.
- Jalur eskalasi AI (`src/modules/automation/escalation.ts`) tidak mengisi `escalated_at` (tidak ada rujukan `escalatedAt` di berkas itu).

## Yang perlu dicek di UI (pemilik/staf)
Login sebagai Admin Admisi dan Admin Kemitraan → Inbox → filter **Eskalasi**: apakah percakapan …2419 (dan …4062) muncul? Apakah jumlah Eskalasi = 0?

## Usulan tindakan (untuk developer)
Samakan sumber kebenaran status eskalasi antara jalur AI dan jalur manual, tambahkan test regresi, lalu ulangi kriteria inbox U4/U17.

## Konfirmasi UI (8 Des, ±13:05 WIB, pemilik; login Super Admin dan Admin Admisi)
- …2419 muncul di inbox Admin Admisi, AI Off, tetapi **tidak muncul di filter Eskalasi; angka filter = 0**.
- Status temuan: **Terbuka — terkonfirmasi di UI** (data staging + kode + tampilan).
