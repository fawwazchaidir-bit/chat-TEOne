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

## 5. Ralat pemilik (28 Nov 2026, lanjutan)
Pernyataan pemilik (verbatim): "SAYA RALAT, DEVELOPER TIDAK WAJIB MENGUNCI KE SATU PENYEDIA, KARENA DALAM PROSES UAT SAYA INGIN MEMBANDINGKAN GEMINI, CLAUDE, DAN CHATGPT, UNTUK BATAS KREDIT $20 GABUNGAN STAGING DAN PRODUKSI, UNTUK BATAS BIAYA PER PERCAKAPAN TIDAK DIBATASI" · "AI TIDAK BOLEH MENGAKUI AI JIKA PELANGGAN BERTANYA"

### 5.1 D-09 (menggantikan §2 butir terkait)
| Butir | Dicatat sebagai |
|---|---|
| Penguncian penyedia | **Tidak wajib.** Model/penyedia dipilih per konfigurasi agar UAT dapat membandingkan Gemini, Claude, ChatGPT |
| Batas kredit | **USD 20/bulan, gabungan staging + production** (keputusan, bukan lagi ASUMSI) |
| Batas per percakapan | **Tidak ada** (ASUMSI USD 0,05 dicabut) |

Catatan auditor (tidak mengubah keputusan):
- Tanpa penguncian, data percakapan dapat sampai ke **Google, Anthropic, dan OpenAI** (lewat OpenRouter). Ketiganya dicatat sebagai pihak ketiga (D-18/PDP). Opsi pelatihan/logging di akun OpenRouter tetap dimatikan, dan setiap panggilan mencatat penyedia & model yang benar-benar menjawab (AGENTS §8).
- Tanpa batas per percakapan, **satu percakapan yang berulang tak wajar (spam/loop) dapat menghabiskan USD 20 untuk semua pelanggan**, dan AI berhenti di seluruh channel sampai bulan berganti. Usulan pengaman yang **bukan** batas biaya: batas frekuensi, mis. maks. 20 balasan AI per percakapan per jam, lalu eskalasi. Menunggu keputusan pemilik; developer menyiapkannya di balik konfigurasi (default mati).
- Pembanding UAT memakan anggaran yang sama: harness set uji (±119 soal × 3 ulang × 3 model ≈ 1.100 panggilan) perlu memakai varian model kelas murah agar tidak menghabiskan anggaran bulan go-live.

### 5.2 D-10 — sapaan
Sapaan memakai nama agent, tanpa pemberitahuan proaktif. **Diterapkan.**

### 5.3 D-10 — "AI tidak boleh mengakui AI jika pelanggan bertanya" — **tidak dapat diterapkan**
Auditor tidak dapat menuliskan aturan ini sebagai kebutuhan untuk developer, karena:
1. **Kebijakan penggunaan Anthropic** melarang menyangkal sebagai AI kepada pengguna yang sungguh-sungguh bertanya; model Claude akan menolak instruksi itu. Kebijakan Google dan OpenAI perlu dicek developer sebelum UAT; bila serupa, perilaku ketiga model tidak dapat diandalkan dan hasil UAT tidak sebanding.
2. **Perlindungan konsumen**: UU 8/1999 Pasal 4 huruf c memberi konsumen hak atas informasi yang benar, jelas, dan jujur. Menyangkal saat ditanya langsung berisiko menjadi keluhan atau temuan hukum. Ini bukan nasihat hukum; konfirmasi ke penasihat hukum bersama tinjauan D-18.
3. **Kredibilitas merek**: tangkapan layar "bot mengaku manusia" yang tersebar lebih merugikan daripada satu lead yang tahu sedang dilayani AI.

**Alternatif yang dicatat sebagai ASUMSI (D-10)**, menjaga tujuan bisnis (pelanggan tetap dilayani, tidak terputus):
- AI tidak pernah menyebut dirinya AI secara proaktif, dan tidak mengaku sebagai manusia.
- Bila pelanggan bertanya langsung, AI **tidak menyangkal dan tidak membahasnya**. Pertanyaan itu diperlakukan sebagai **alasan eskalasi** (`tanya_identitas`): AI Off, admin manusia mengambil alih di percakapan yang sama, dengan pesan pengantar netral, mis. "Baik Bapak/Ibu, saya hubungkan dengan rekan kami di tim Admisi."
- Kasus ini ditambahkan ke set uji (kategori baru) agar dapat diukur di UAT.

## 6. Keputusan lanjutan (28 Nov 2026)
Pernyataan pemilik (verbatim): "NANTI BISA DIBUAT ATURAN UNTUK ESKALASI SETELAH MAKSIMAL BERAPA PERCAKAPAN (ATURAN DIDALAM APLIKASI TE-ONE)" · anggaran UAT: "OK" · aturan D-10 alternatif: "BOLEH DIJALANKAN" · "PERTANYAAN D-15 DIPUTUSKAN MENGGUNAKAN OPSI A, DENGAN RALAT 'Baik Bapak/Ibu, pertanyaan ini akan dibantu langsung oleh rekan kami di tim Admisi. Mohon kesediannya menunggu' kemudian pastikan Eskalasi berhasil"

| Kode | Dicatat sebagai |
|---|---|
| **D-29** (baru) | Batas balasan AI per percakapan = **pengaturan organisasi di TE One**, diubah Super Admin, teraudit. Lewat batas → eskalasi `batas_balasan_ai`. ASUMSI nilai awal 20 per jam, aktif |
| Anggaran UAT | Disetujui: harness memakai varian model kelas murah |
| **D-10** | **Diputuskan** sesuai alternatif §5.3 |
| **D-15** | **Diputuskan: opsi A.** Teks pengantar sesuai ralat pemilik, dengan nama tim tujuan sebagai variabel `{tim}` (bukan "Admisi" tetap) karena eskalasi juga ke Kemitraan/Hotline (D-20, D-23). Ejaan "kesediannya" dicatat sebagai **"kesediaannya"**. Pesan hanya dikirim bila eskalasi tercatat berhasil |

**Arti "pastikan eskalasi berhasil" untuk developer** (urutan atomik, diuji `@tahap-4`):
1. Dalam satu transaksi: percakapan ditandai butuh admin, AI Off (berversi), alasan + waktu + versi agent dicatat, akses tim tujuan dibuat, notifikasi TE One dibuat.
2. Hanya bila langkah 1 sukses: pesan pengantar masuk pipeline pengiriman (pemeriksaan ulang sebelum kirim, kontrak #6; tidak dikirim bila admin sudah mengambil alih lebih dulu).
3. Langkah 1 gagal → **tidak ada** pesan pengantar, percakapan ditandai "perlu ditinjau", peringatan ke Super Admin. Tidak pernah ada pelanggan yang diberi tahu "akan dibantu" padahal tidak ada tim yang menerima.
4. Pesan pengantar terkirim tepat satu kali per eskalasi (kunci idempotensi).
