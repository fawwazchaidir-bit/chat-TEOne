# Keputusan pemilik — 28 November 2026 (WIB)

> Pernyataan tertulis pemilik di sesi audit, menjawab daftar keputusan di `gate-3.md`/`gate-4.md` (27 Nov). Teks pemilik dikutip apa adanya. Catatan auditor ditulis terpisah dan tidak mengubah keputusan. Bukan keputusan gate dan tidak membuat tag.

## 1. Ringkasan
| # | Butir | Pernyataan pemilik (verbatim) | Dicatat sebagai |
|---|---|---|---|
| 1 | Mode go-live AI | "JALANKAN Opsi B: tetap dengan AI mode B" | **D-28 Diputuskan.** Risiko jadwal Gate 4 diterima tertulis |
| 2 | Uji nyata Gate 3 | "UJI S1-S8 SUDAH SELESAI, AUDIT ULANG" | Bukti: `reports/bukti/gate-3-uji-nyata-2026-11-28.md` (branch `claude/wizardly-brahmagupta-8huu48`). Audit ulang: `audit-ulang-gate-3-2026-11-28.md` |
| 3 | D-09 | "PROVIDER MELALUI OPENROUTER, MODEL MENYESUAIKAN, BIAYA MAKSIMAL $20 PER BULAN" | **D-09 Diputuskan sebagian** (lihat §2) |
| 4 | D-21 | "OK LANJUTKAN" | **Diputuskan** (default) |
| 5 | D-20, D-23 | "OKE SETUJUI" | **Diputuskan** (default) |
| 6 | D-10 (dan D-15) | "JANGAN sapaan 'Asisten Virtual Trilogika', kaidah tetap menggunakan Nama Agent (Cth, Chelsea) dan bisa diubah nama agent nya" | **D-10 Diputuskan** (default ditolak). **D-15 tidak dijawab → tetap Terbuka**, ASUMSI: tanpa janji waktu respons |
| 7 | T3-F04 | "OK LANJUTKAN" | **D-26 Diputuskan:** ditandai "perlu ditinjau" |
| 8 | Jadwal belum lewat | "OK SETUJUI" | **D-27 Diputuskan:** memakai cut-off D-25 |
| 9 | J0-08 data Kartu Program & JADWAL AKTIF | "BELUM DIMASUKKAN, SAYA YANG MEMASUKKAN NANTI" | PIC = pemilik; **tanggal belum ditetapkan** (jalur kritis Gate 4) |
| 10 | Merge setelah audit | "OK" | Aturan kerja: PR di-merge hanya setelah audit independen |

## 2. D-09 — rincian dan catatan auditor
**Yang diputuskan:** provider OpenRouter; batas biaya maksimal **USD 20/bulan**; model dipilih lewat uji.

**Yang dipakai sebagai ASUMSI (D-09) sampai dikonfirmasi:**
- Model awal **Claude Haiku 5.5** (`claude-haiku-5-5`) lewat OpenRouter. Dasar: satu-satunya model yang memenuhi 4 ambang D-21 pada uji buta 26 Nov (indikatif).
- Batas per percakapan **USD 0,05**. Bila tercapai: AI Off pada percakapan itu, eskalasi ke admin.
- Batas bulanan USD 20 berlaku **gabungan staging + production**, kecuali pemilik memisahkannya.

**Perkiraan biaya** (harga daftar Anthropic per 1 juta token, data 3 Nov 2026; harga OpenRouter wajib dicek ulang saat konfigurasi):
| Model | Input / output | Perkiraan per balasan* | Balasan per USD 20 |
|---|---|---|---|
| Claude Haiku 5.5 | $0,10 / $0,50 | ±$0,001 | ±20.000 |
| Claude Sonnet 5.5 | $2 / $10 | ±$0,02 | ±1.000 |

\*Asumsi ±6.000 token input (instruksi + Kartu Program + riwayat singkat) dan ±650 token output termasuk thinking. Kesimpulan: **USD 20/bulan hanya realistis dengan model kelas Haiku.** Model yang lebih mahal (Sonnet) akan menghabiskan batas dalam beberapa hari pada volume Admisi.

**Catatan PDP & keamanan untuk OpenRouter** (wajib diterapkan developer, AGENTS.md §8–9):
1. OpenRouter adalah **perantara**. Data melewati OpenRouter **dan** penyedia model di belakangnya, jadi keduanya dicatat sebagai pihak ketiga (D-18).
2. Kunci routing ke penyedia tertentu (provider pinning, tanpa fallback otomatis ke penyedia lain) dan matikan opsi pemakaian data untuk pelatihan/logging di pengaturan akun OpenRouter.
3. Batas USD 20 **ditegakkan oleh aplikasi** (penjaga biaya), dan juga dipasang sebagai batas kredit di akun OpenRouter sebagai lapisan kedua.
4. API key OpenRouter hanya lewat secret store per lingkungan, tidak boleh di repo, log, atau chat.
5. Host `openrouter.ai` perlu diizinkan di jaringan staging.

## 3. D-10 — catatan auditor
Sapaan memakai nama agent yang dapat diubah. Saran yang dicatat sebagai ASUMSI dan menunggu konfirmasi: bila pelanggan **bertanya langsung** apakah ia bicara dengan bot/AI, agent menjawab jujur dan menawarkan admin. Tujuannya menjaga kredibilitas merek dan menghindari keluhan "tertipu bot".

## 4. Dampak ke jadwal (Opsi B)
- Kemitraan go-live paling lambat **±6 Jan 2027** dengan AI mode B. Gate 4 harus lulus sebelum itu (target audit Gate 4: **≤ 31 Des 2026**).
- Jalur kritis: **J0-08** (data Kartu Program + JADWAL AKTIF dari pemilik) → harness set uji lewat API (D-21) → uji nyata AI di staging.
- Pemilik perlu menetapkan **tanggal J0-08**. Usulan auditor: ≤ 8 Des 2026.
