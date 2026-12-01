# Audit independen pasca-merge — PR #15, #16, #18, #19, #20, #21, #22 · 30 November 2026

**Auditor:** sesi AI terpisah yang tidak membangun kode yang diaudit (GATE-CHECKLIST bagian G). Audit per PR dalam Tahap 4, **bukan** keputusan gate.
**Commit diaudit:** `main` `93002aa` (merge PR #22). PR-PR ini **sudah di-merge sebelum diaudit** (lihat E-4).

## Rekomendasi
- **Tidak ada temuan kritis atau tinggi.** Kode yang masuk aman dipertahankan di `main`.
- **API key OpenRouter boleh dipasang di staging sekarang, hanya untuk `npm run ai:probe`** (uji sambung). Saat ini itulah satu-satunya pemanggil provider.
- **Syarat sebelum pemanggil lain dibuat** (simulator, pipeline jawab, alat uji set soal): penjaga biaya (butir 8) dan penyaring data pribadi (butir 9) harus sudah masuk dan diaudit (E-2).

## Verifikasi auditor pada `93002aa`
| Langkah `scripts/verify-all.sh` | Hasil |
|---|---|
| lint · typecheck · guard nomor operasional · secret scan · npm audit · build | LULUS |
| Vitest | **815 test, 0 gagal, 0 dilewati** — `@tahap-1` 182 · `@tahap-2` 258 · `@tahap-3` 101 · `@tahap-4` 274 (+3 E2E) |
| E2E | 13 lulus, 7 placeholder resmi |
| Penjaga akhir baseline | LULUS |
| Drill backup & restore | LULUS (12 migrasi) |
| gitleaks seluruh riwayat | tidak dapat dijalankan lokal; **CI `main` pada `93002aa`: 4/4 job sukses** (termasuk secret scan) |

Catatan: run pertama auditor gagal di typecheck/build/Vitest karena `node_modules` lokal belum memuat dependensi baru `unpdf`. Setelah `npm ci`, semua lulus. Ini lingkungan audit, bukan cacat kode.

## Pemeriksaan per area
| Area (PR) | Hasil |
|---|---|
| **B-1** (#21) | Diperbaiki: `batchCode`, `skema`, `kota` masuk perbandingan penawaran (baris terbit kembali ke draft); TE020–TE023 dipetakan ke 409. **Tertutup** |
| **A-2 / C-3** Kuota ke model (#21) | Dibuang dari proyeksi model. **Tertutup** |
| **Adapter OpenRouter** (#22) | Satu-satunya tempat HTTP ke penyedia (AGENTS §5). Kunci hanya di header `Authorization`, tidak pernah di URL/badan/log/DB; galat disamarkan (kunci, `sk-…`, karakter kontrol). Kunci hanya dikirim ke `openrouter.ai` via https (`redirect:"error"`, tolak kredensial di URL, localhost hanya non-production). `mock` ditolak di production. Tanpa penguncian penyedia; `provider.data_collection: "deny"` bawaan (D-09). Tanpa percobaan ulang (kontrak #5). `max_tokens` 1–8192, ID model divalidasi |
| **Catatan pemakaian `ai_runs`** (#22) | Catat dulu, panggil kemudian; gagal mencatat → tidak ada panggilan. Isi prompt/jawaban **tidak** disimpan (hanya jumlah karakter). Penyedia dan model yang benar-benar menjawab dicatat. Proses mati → baris `berjalan` = biaya belum diketahui (dihitung konservatif) |
| **Knowledge** (#18) | Pengurai DOCX buatan sendiri: tahan zip-bomb (`maxOutputLength`), tolak zip64/terenkripsi/OLE, **lewati teks tersembunyi (`w:vanish`) dan teks terhapus** (menutup jalur injeksi tersembunyi), tanpa pengurai XML (tidak ada XXE). PDF lewat `unpdf` 2.2.3: batas 100 halaman, 20 detik. Pencarian `searchForAgent` hanya mengembalikan sumber **aktif** milik agent itu atau shared yang **diizinkan** untuk agent itu (filter dua arah sebelum model; CCP 4.1 sebagian) |
| **AI Agents** (#19) | Format `agent-spec-teks-v0` (teks mentah Agent Spec) **tidak dapat diterbitkan** (J8-04/J8-11). Tiga agent CONTOH. Agent yang punya `ai_runs` tidak dapat dihapus |
| **Izin** | `agent.*`, `knowledge.*`, `programcard.*` kini tersedia (fiturnya ada); izin Tahap 4 lain tetap "belum tersedia" |
| **Dokumen** (#16, #20) | Pencatatan D-34–D-36; bagian ganda dihapus. Isi konsisten dengan `decisions.md` |

## Temuan
| ID | Prioritas | Temuan | Tindakan | PIC |
|---|---|---|---|---|
| E-1 | **Diputuskan 30 Nov (D-39, dicatat di PR #26)**: satu batas USD 20, tidak dibagi | D-09 menetapkan batas USD 20 **gabungan staging + production**, tetapi `ai_runs` tersimpan di database masing-masing lingkungan. Penjaga biaya di aplikasi **tidak dapat** melihat pemakaian lingkungan lain, jadi batas gabungan hanya ditegakkan oleh batas kredit akun OpenRouter (lapis kedua) | Usulan: penjaga aplikasi per lingkungan dengan pembagian anggaran (mis. staging USD 5, production USD 15), **ditambah** API key terpisah per lingkungan; bila akun OpenRouter mendukung batas kredit per key, pasang per key. Butuh keputusan pemilik sebelum butir 8 | Pemilik → developer |
| E-2 | **Sedang** (urutan kerja) | `runCompletion` belum dibungkus penjaga biaya, kill switch fitur AI, maupun penyaring nomor/email/alamat. Aman **saat ini** karena satu-satunya pemanggil adalah `scripts/ai-probe.ts` (kalimat tetap, 16 token, tanpa data pelanggan) | Tidak ada pemanggil baru sebelum butir 8 dan 9 di-merge dan diaudit. Tambahkan test statis yang membatasi pemanggil `runCompletion` pada daftar yang disetujui | Developer |
| E-3 | Rendah | Bentuk khusus OpenRouter (`usage.cost`, `provider.data_collection`, field `provider`) **belum diverifikasi** ke dokumentasi resmi (dinyatakan jujur di ADR-0018). Bila `usage.cost` ternyata tidak terisi, penjaga biaya butir 8 tidak punya angka | Jalankan `npm run ai:probe` di staging setelah key dipasang; catat apakah biaya, penyedia, dan model terisi atau "belum diketahui". Hasil itu menentukan desain butir 8 | Operator + developer |
| E-4 | **Sedang** (proses) | Tujuh PR (#15, #16, #18, #19, #20, #21, #22) di-merge sebelum audit independen, bertentangan dengan aturan pemilik 28 Nov ("merge setelah audit"). Hasil audit pasca-merge tidak menemukan masalah serius, tetapi #22 menyentuh pengiriman data ke pihak ketiga dan biaya | Untuk butir 8, 9, dan pipeline jawab (Minggu 3): **wajib** ada catatan audit di PR sebelum merge | Pemilik |
| E-5 | Rendah | Batas knowledge (5 MB per berkas, 200 ribu karakter, 100 halaman PDF) masih ASUMSI (ADR-0016) | Konfirmasi pemilik, atau biarkan sebagai bawaan | Pemilik |

## Status CCP Gate 4 (ringkas)
- **4.1** filter knowledge & kartu sebelum model: **sebagian** (filter pencarian ada; perakit konteks dan pipeline belum).
- **4.2** validasi jadwal & tautan oleh kode: **sebagian** (status efektif + validasi tautan ada; penjaga keluaran C01/C02 belum).
- **4.6** batas biaya: **belum dibuat** (E-1, E-2). Kill switch AI: belum terhubung ke `runCompletion`.
- **4.3, 4.4, 4.5, 4.7**: belum dibuat.

## Larangan yang diperiksa
Tidak ada akses Meta/Halo AI, nomor operasional, rahasia (tidak ada kunci di repo; secret scan + guard lulus), atau data pelanggan. Uji provider memakai server OpenRouter tiruan lokal. Kontrak inti §6 tidak berubah. Tidak ada test dihapus atau di-skip.
