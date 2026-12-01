# Uji sambung OpenRouter di staging — 1 Desember 2026

**Penguji:** operator staging (laporan disampaikan pemilik). **Penilai:** auditor independen (sesi AI terpisah).
**Commit aplikasi di staging:** `cbade3d` (image `teone-app` / `teone-tools` tag `staging-cbade3d`, dari commit yang sama).
**Status (AGENTS §4):** sambungan OpenRouter **Terbukti nyata**, khusus uji sambung (`npm run ai:probe`). Hasil ini **tidak** membuktikan kinerja agent dalam percakapan, pemakaian knowledge, screening, eskalasi, atau pengiriman WhatsApp.

## Persiapan (dilaporkan operator)
- Migrasi selesai ("Migrasi selesai dan hak runtime diterapkan."); app dan database *healthy*.
- Container `tools` → OpenRouter: HTTP 200.
- `AI_PROVIDER=openrouter`, API key terisi (nilainya tidak dicantumkan di mana pun).

## Hasil `ai:probe`
| | Claude Haiku 5.5 | GPT-6 Luna |
|---|---|---|
| Endpoint | OpenRouter asli | OpenRouter asli |
| Model diminta | `anthropic/claude-haiku-5-5` | `openai/gpt-6-luna` |
| Model yang menjawab | `anthropic/claude-haiku-5.5` | `openai/gpt-6-luna` |
| Penyedia dilaporkan | Claude Platform on AWS | OpenAI |
| Latensi | 1.721 ms | 1.856 ms |
| Token input / output | 24 / 4 | 14 / 5 |
| Biaya dilaporkan | USD 0,000004 | USD 0,000004 |
| `ai_runs.id` | `038e4505-506d-4e70-8b51-e6fb03e356ce` | `307358d5-447a-4210-9604-33b53d75035e` |
| Hasil | Berhasil | Berhasil |

Setelah uji, model bawaan staging (`AI_DEFAULT_MODEL`) diatur ke `openai/gpt-6-luna` dan terbaca oleh container app.

## Dampak ke temuan terbuka
| ID | Sebelum | Sesudah |
|---|---|---|
| E-3 (bentuk respons OpenRouter belum terverifikasi) | Rendah, terbuka | **Tertutup.** `usage.cost`, penyedia, dan model yang menjawab terisi untuk dua model |
| F-5 (estimasi USD 0,05 bila biaya tidak dilaporkan) | Sedang | **Rendah.** Estimasi hanya dipakai bila biaya kosong; probe menunjukkan biaya dilaporkan. Tetap dipantau pada percakapan nyata |

## Temuan baru
| ID | Prioritas | Temuan | Tindakan | PIC | Status |
|---|---|---|---|---|---|
| OR-1 | Sedang | Biaya kedua model persis sama (USD 0,000004) walau jumlah token berbeda. Perkiraan kasar auditor untuk Haiku ±USD 0,00004 (tarif belum diverifikasi auditor). Penjaga biaya D-39 bergantung pada angka ini | Cocokkan biaya kedua panggilan di halaman Activity akun OpenRouter dengan angka probe | Operator | Terbuka |
| OR-2 | Rendah | Tanpa penguncian penyedia (D-09), data dapat dilayani penyedia berbeda (mis. Claude Platform on AWS) | Catat di dokumentasi data ke pihak ketiga (AGENTS §9, UU PDP) | Developer | Terbuka |
| OR-3 | Rendah | Model bawaan staging GPT-6 Luna; pada uji indikatif sebelumnya Luna gagal 2 ambang (G4-A03) | Sah untuk perbandingan UAT (D-09). Model production dipilih dari harness set uji via API, 3× ulang | Pemilik + auditor | Terbuka |
| OR-4 | ~~Kritis~~ → **Tertutup (dikonfirmasi pemilik 1 Des 2026)** | Screenshot konfigurasi staging yang sempat dibagikan memperlihatkan rahasia staging (AGENTS §3.4) | Pemilik mengonfirmasi: token Meta, app secret Meta, kredensial database, dan kunci enkripsi aplikasi sudah diganti. Auditor tidak memverifikasi langsung (tidak punya akses server). Lihat syarat lanjutan di bawah | Operator | Tertutup (konfirmasi pemilik) |
| OR-5 | Sedang | `APP_ENCRYPTION_KEY` hanya mendukung satu kunci (format `v1`, `src/modules/shared/crypto.ts`); belum ada prosedur/skrip rotasi. Rotasi saat ini memaksa daftar ulang 2FA dan input ulang kredensial terenkripsi | Skrip rotasi kunci (dekripsi kunci lama → enkripsi kunci baru dalam satu transaksi) + uji di drill restore, sebelum production | Developer | Terbuka |

### Syarat lanjutan OR-4
1. **Production wajib memakai rahasia baru seluruhnya**, tidak disalin dari staging (AGENTS §9). Dengan ini dampak kebocoran terbatas ke staging.
2. Pemeriksaan pasca-rotasi oleh operator — **dikonfirmasi pemilik 1 Des 2026:**
   - login + 2FA akun uji: 2FA di-set ulang setelah kunci enkripsi diganti, diuji coba, **berfungsi**;
   - webhook uji dari aplikasi Meta **milik TE One** dengan app secret baru: **berhasil**;
   - API key OpenRouter: **diganti** dan disambungkan ulang, **berhasil**.
3. Screenshot asli dihapus dari tempat dibagikan (tanggung jawab operator).

## Larangan yang diperiksa
Laporan tidak memuat kunci, nomor telepon, atau data pelanggan. Tidak ada akses ke nomor Admisi/Hotline atau Halo AI. Probe memakai kalimat tetap tanpa data pelanggan.
