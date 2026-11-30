# ADR-0019 — Tahap 4 (Opsi B): minimisasi data sebelum ke model (penyamaran + batas giliran)

- **Status:** Diusulkan · menunggu audit independen dan persetujuan pemilik
- **Tahap:** 4 (perintah developer Opsi B, Minggu 2 butir 9) · migrasi **0012** (aditif) · **tidak mengubah** kontrak inti #1–#7 (AGENTS.md §6)
- **Menerapkan:** AGENTS.md §8 ("kirim ke provider AI hanya data minimum"), D-09 (data yang dikirim mengikuti `tahap-4/opsi-d09-provider-ai.md` §4), ADR-0011 §5, ADR-0018

## Konteks
Adapter provider (ADR-0018) mengirim persis pesan yang diberikan pemanggil. Percakapan WhatsApp memuat nomor telepon, email, alamat, dan nomor identitas pelanggan yang **tidak diperlukan model** untuk menjawab pertanyaan program. Perlindungan tidak boleh bergantung pada kehati-hatian tiap pemanggil (pipeline Minggu 3, simulator, set uji).

## Keputusan
1. **Satu titik, tidak dapat dilewati:** `runCompletion` (satu-satunya jalan ke adapter) memanggil `minimizeRequest` sebelum mencatat dan sebelum provider dipanggil. Pemanggil tidak punya opsi mematikannya.
2. **Penyamaran berbasis pola** (`src/modules/ai-agents/privacy.ts`, deterministik, tanpa jaringan, tanpa model): telepon (`0…`, `62…`, `+…`, kode area, pemisah spasi/titik/tanda hubung, tautan `wa.me`), email (termasuk `(at)`/`[titik]`), alamat (baris berlabel "alamat …:", penanda jalan `Jl./Jalan/Gg./Perum./Komp.` + huruf kapital/angka, RT/RW, Kel./Kec./Desa, Kode Pos, lanjutan No./Blok/Kota), serta nomor ≥ 9 digit lain sebagai nomor identitas/rekening. Penanda: `[NOMOR_TELEPON]`, `[EMAIL]`, `[ALAMAT]`, `[NOMOR_IDENTITAS]`. Idempoten.
3. **Dibiarkan sengaja:** harga (`Rp/IDR/USD` + angka, angka bertitik ribuan), tanggal (`15-12-2026`, `2026-12-15`), angka < 9 digit, nama kota saja, kata "jalan" huruf kecil. Pilihan condong ke **menyamarkan berlebih** untuk pola ambigu (mis. nomor pesanan panjang jadi `[NOMOR_IDENTITAS]`), karena kehilangan satu angka lebih murah daripada bocornya satu nomor.
4. **Peran `system` tidak disamarkan** (instruksi agent + Kartu Program = milik pemilik, bukan data pelanggan). Konsekuensi yang mengikat pipeline Minggu 3: **data pelanggan hanya boleh ditempatkan di peran `user`/`assistant`**.
5. **Batas giliran:** hanya N pesan non-sistem terakhir yang dikirim (`AI_MAX_CONTEXT_TURNS`, bawaan **10**, 1–50; ASUMSI — D-09 §4 menyebut "maks. N giliran terakhir" tanpa angka). Pesan yang terpangkas tidak pernah diproses penyamaran maupun dikirim.
6. **Pencatatan tanpa isi:** `ai_runs.redactions` (jsonb, migrasi 0012) menyimpan **hitungan** `{telepon, email, alamat, identitas, turnDipangkas}`; `prompt_chars` kini = panjang yang **benar-benar dikirim**. Kolom ikut dilindungi penjaga append-only (TE030).
7. **Tidak menyamarkan nama orang.** Pengenalan nama andal butuh model/daftar nama; ditunda (lihat Konsekuensi). D-09 §4 menyebut "nama lengkap diganti sapaan umum **bila disetujui**" — tidak dikerjakan tanpa persetujuan.

8. **Pembatasan pemanggil provider (keputusan pemilik 30 Nov 2026):** tidak boleh ada bagian aplikasi baru yang memanggil provider — simulator, alur jawab AI, alat uji set soal, endpoint API, worker — sebelum penjaga biaya (butir 8) dan penyaring data pribadi (butir 9) di-merge **dan diaudit**. Ditegakkan mekanis oleh `tests/unit/tahap4-provider-callers.test.ts`: daftar pemanggil resmi **beku** (`scripts/ai-probe.ts`, barrel `ai-agents/index.ts`, `privacy.ts` hanya `import type`); `.complete(` hanya di `runner.ts`; di `runner.ts` minimisasi harus mendahului pemanggilan dan yang dikirim adalah hasilnya; catatan `ai_runs` mendahului pemanggilan. Menambah pemanggil = mengubah daftar di tes itu lewat PR yang disetujui pemilik **setelah** audit butir 8 dan 9 tercatat.
9. **Pengecualian guard nomor operasional G3 (disetujui pemilik, per baris):** tes penyamaran memerlukan nomor KARANGAN berbentuk ponsel. `scripts/guard-operational.mjs` kini menerima komentar `guard-operational:allow-g3` **hanya** untuk G3, **hanya per baris** (bukan per berkas; tanda di baris lain tidak berlaku), **hanya di bawah `tests/`**; **tidak pernah** membebaskan G2 (akhiran Admisi/Hotline), G4, atau G5. Diuji di `tests/unit/guards.test.ts` (4 tes baru).

## Konsekuensi
- (+) Telepon/email/alamat/identitas berpola umum tidak pernah meninggalkan TE One ke provider lewat jalur ini; hitungan per panggilan dapat diaudit.
- (−) **Heuristik, bukan jaminan.** Tidak tertangkap: nama orang/perusahaan; angka dieja dengan kata; alamat tanpa penanda; email/telepon yang dikaburkan di luar pola umum. Kepatuhan UU PDP tetap memerlukan Kebijakan Privasi bagian 3–4 diperbarui **sebelum AI aktif** (D-09 §4; tindakan pemilik).
- (−) Penyamaran berlebih dapat mengurangi mutu jawaban pada kasus langka (mis. nomor pesanan); model diminta mengeskalasi bila perlu data yang disamarkan (pipeline Minggu 3).
- **Alternatif ditolak:** memercayai instruksi prompt ("jangan menyebut nomor") — melanggar AGENTS.md §8 (batasan oleh aplikasi); penyamaran oleh model — mengirim data dulu; opsi `skipRedaction` untuk pemanggil tepercaya — membuka lubang yang justru dicegah.
