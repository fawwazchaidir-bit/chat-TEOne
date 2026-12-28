# Prompt developer: tiga perbaikan sebelum uji nyata (P108-3, P108-4, P110-1)

> Perintah pemilik untuk developer, 27 Des 2026. Disusun sesi pencatat keputusan (bukan auditor independen).
> Dasar: [`docs/gates/audit-pr108-110-2026-12-27.md`](../gates/audit-pr108-110-2026-12-27.md) §4–§5 dan keputusan **D-63 s.d. D-67** di [`docs/decisions.md`](../decisions.md).

---

Kamu developer TE One. Patuhi `AGENTS.md` sepenuhnya.

## Tujuan
**Satu PR** dari `main` terbaru (minimal `6ddebda`), branch `tahap-6-b1b-optout-dan-batch-tutup`, yang menutup:

| Bagian | Temuan | Harus selesai sebelum |
|---|---|---|
| A | Permintaan berhenti yang lazim tidak dikenali (P108-3, D-66) | Flag `follow_up` menyala di mana pun |
| B | Tombol "Berhenti" pada template tidak tercatat sebagai opt-out (P108-4, D-67) | Flag `follow_up` menyala di mana pun |
| C | AI masih bisa menyatakan batch yang sudah tutup "masih dibuka" (P110-1, sekalian P110-2) | Uji logika AI (D-50 butir 3) |
| D | Dokumen dan dua tes penjaga (D-63…D-65, P108-5, P110-3) | Ikut PR ini |

Baca dulu: laporan di atas, D-51, D-55, D-58, D-61, D-63…D-67, ADR-0044 §10, ADR-0046 §9, dan ADR-0047 §3.

## Batas
- Flag `follow_up` dan `template_whatsapp` tetap **mati**. Tanpa route atau UI baru (itu PR B2).
- Jangan merge sendiri, jangan force push, jangan menulis ulang riwayat Git.
- Jangan menyentuh staging, Meta, atau provider AI, dan jangan mengirim pesan WhatsApp. Admisi (…196319), Hotline (…246319), dan Halo AI tidak disentuh.
- Prompt AI, provider, model, dan batas biaya D-09 tidak diubah. Set uji v0.5, kunci, lembar, dan adendum tidak disentuh dan tidak dilihat (D-33).
- Kontrak inti AGENTS §6 tidak berubah. Kalau ternyata perlu, **berhenti dan tanyakan ke pemilik**.
- Tes lama tidak dihapus, di-skip, atau dilemahkan. Setiap asersi lama yang berubah dijelaskan satu per satu di PR.
- Data uji sintetis, tanpa rahasia dan tanpa data pelanggan.

**Urutan kerja:** tulis tes reproduksi dulu, buktikan **gagal** di `main`, baru perbaiki. Cantumkan hasil sebelum dan sesudah di PR.

---

## A. Frasa berhenti (P108-3, D-66)

**Keadaan sekarang.** Daftar bawaan hanya `stop`, `berhenti`, `jangan kirim lagi`, dan ada di **dua tempat**: `DEFAULT_SETTINGS.optOutPhrases` (`src/modules/follow-up/constants.ts`) dan DEFAULT kolom `follow_up_settings.optout_phrases` (`src/db/schema.ts`, migrasi 0024).

**Wajib dikenali** (sudah dicek: semuanya `null` di `main`):

| Pesan pelanggan | Frasa yang disimpan |
|---|---|
| "stop kirim pesan" | `stop kirim pesan` |
| "jangan hubungi saya lagi" | `jangan hubungi saya lagi` |
| "Jangan chat saya lagi ya" | `jangan chat saya lagi` |
| "tolong berhenti menghubungi saya" | `berhenti menghubungi saya` |
| "jgn kirim lagi" | `jgn kirim lagi` |
| "unsubscribe" | `unsubscribe` |
| "STOP promosi" | `stop promosi` |
| "berhenti kirim wa" | `berhenti kirim wa` |

"ya" dan "tolong" sudah termasuk kata pengisi. Kedelapan pesan ini cocok dengan pencocok yang ada begitu frasanya ditambahkan, jadi **`detectOptOutPhrase` tidak perlu dilonggarkan**. Aturannya tetap: seluruh pesan = satu frasa + paling banyak 3 kata pengisi.

**Yang dikerjakan:**
1. Tambahkan delapan frasa di kode **dan** di database lewat migrasi maju baru. Jangan mengubah migrasi 0024.
2. Bila baris `follow_up_settings` sudah ada, migrasi **menambahkan frasa yang belum ada** tanpa menghapus frasa buatan admin dan tanpa duplikat, serta tetap menghormati batas jumlah frasa. Tanpa langkah ini, lingkungan yang sudah punya baris pengaturan tidak akan mengenali frasa baru.
3. Satu tes yang memastikan daftar di kode sama dengan DEFAULT kolom di database.

**Tes wajib:**
- Delapan pesan di atas, dengan variasi huruf besar, tanda baca, dan pengisi.
- Ujung ke ujung lewat webhook, flag menyala di tes: jadwal batal `opt_out`, 0 follow-up, tidak ada pesan konfirmasi, status AI tidak berubah, dan jadwal baru tidak lahir sesudah balasan AI berikutnya.
- Pesan yang datang saat flag mati tetap terbaca oleh pemindaian historis di `schedule.ts`.
- **Negatif:** semua kasus negatif lama tetap lulus, ditambah minimal: "stop kirim pesan promosi, tapi info jadwal tetap ya", "jangan hubungi saya lagi sore ini, besok saja", "jangan chat saya lagi rapat", "berhenti kirim wa ke nomor lama, pakai nomor ini", "cara unsubscribe gimana?", "promosi stop kapan?".

---

## B. Tombol balasan cepat (P108-4, D-67)

**Keadaan sekarang.** `parseMessage` (`src/modules/whatsapp-adapter/normalize.ts`) hanya membaca `text`, `image`, dan `document`. Pesan `button` dan `interactive` disimpan sebagai `unsupported` tanpa isi. Hook (`follow-up/hooks.ts`) dan pemindaian historis (`follow-up/schedule.ts`) hanya melihat `type = 'text'`. Akibatnya pelanggan yang menekan "Berhenti" tidak tercatat opt-out.

**Yang dikerjakan:**
1. **Periksa bentuk payload di dokumentasi resmi Meta terbaru** dan cantumkan tautan serta tanggal aksesnya di ADR. Dugaan yang perlu dipastikan: tombol template datang sebagai `type: "button"` dengan `button.text`, sedangkan tombol interaktif sebagai `interactive.button_reply.title`. Jangan menebak bila berbeda.
2. Adapter membaca **teks tombol yang tampil ke pelanggan**. Logika bentuk payload Meta hanya boleh ada di `whatsapp-adapter` (AGENTS §5).
3. Deteksi opt-out memperlakukan teks tombol sama seperti teks biasa, di hook **dan** di pemindaian historis. Daftar frasanya sama dengan bagian A.
4. Bentuk yang tidak lengkap atau tidak dikenal tetap aman: pesan tersimpan, jadwal batal `pelanggan_membalas`, tidak ada galat.

**Tidak boleh berubah:** perlakuan AI terhadap pesan tombol tetap mengikuti **D-51** (dieskalasi sebagai `lampiran`, model tidak dipanggil). Jangan mengubah tombol menjadi pesan `text`, karena itu membuat AI menjawabnya.

**Perhatikan efek samping.** Kalau teks tombol disimpan di `messages.body`, kolom itu juga dibaca label otomatis (`labels/auto.ts`), pencarian, dan tampilan inbox. Pilih cara penyimpanannya, tulis alasannya di ADR, dan buktikan dengan tes bahwa konteks AI dan penggolongan `classifyInbound` tidak berubah. Kalau perilaku label otomatis ikut berubah, sebutkan terang-terangan di PR.

**Tes wajib:** tombol "Stop", "Berhenti", dan "Jangan kirim lagi" ⇒ opt-out, untuk kedua jenis payload. Tombol "Daftar" ⇒ bukan opt-out, jadwal tetap batal. Payload rusak atau kosong ⇒ aman. Webhook ganda ⇒ satu audit. Pesan history dan echo ⇒ tidak memicu apa pun. Flag mati ⇒ tidak ada baris kendali.

**Keputusan pemilik (D-67, 28 Des 2026):** tombol berisi permintaan berhenti menghasilkan **dua hal sekaligus**: opt-out dicatat, **dan** percakapan tetap diteruskan ke admin sesuai D-51 (AI Off, satu pesan pengantar). Pesan pengantar itu bukan konfirmasi opt-out, dan tidak ada pesan tambahan. Permintaan berhenti yang **diketik** tetap tidak mematikan AI (D-61). Uji keduanya: tombol "Berhenti" ⇒ satu opt-out, satu eskalasi `lampiran`, tepat satu pesan keluar, 0 follow-up; teks "berhenti" ⇒ opt-out dan status AI tidak berubah.

---

## C. Batch tutup yang dinyatakan masih dibuka (P110-1, P110-2)

**Tempat:** `openClaimBatchMentions`, `batchCodeRe`, `CLOSED_AFTER_RE`, dan `CLOSED_BEFORE_RE` di `src/modules/shared/fact-text.ts`. Contoh: batch 17 **tutup**, batch 20 **buka**, kode hanya angka seperti data asli.

**Harus ditahan** (sudah dicek: semuanya lolos di `main`):

| Kalimat | Sebab lolos |
|---|---|
| "Batch 17 tutup malam ini, jadi masih bisa daftar." | "tutup" dianggap sudah tutup, padahal waktunya mendatang |
| "Batch 17 ditutup besok, masih bisa daftar." | sama |
| "Batch 17 tutup 2 hari lagi, masih bisa daftar." | sama |
| "Batch 20 dan 17 masih dibuka." | kode kedua tidak didahului kata "batch" |
| "Batch 20, 17 masih dibuka." | sama |
| "Batch nomor 17 masih dibuka." · "Batch no. 17 masih dibuka." · "Batch #17 masih dibuka." · "Batch (17) masih dibuka." | sisipan sebelum kode |
| "Batch 17. Pendaftarannya masih dibuka." | kode dan pernyataan di kalimat berbeda |

**Harus tetap terkirim** (jangan sampai jadi salah tahan):
- "Batch 17 sudah ditutup, tetapi batch 20 masih dibuka."
- "Batch 17 tutup, batch 20 masih dibuka."
- "Batch 17 ditutup kemarin, batch 20 masih dibuka."
- "Batch 17 sudah ditutup. Pendaftaran batch 20 masih dibuka."
- "Batch 20 masih dibuka untuk 17 peserta."
- "Batch 20 masih dibuka sampai tanggal 17." dan "Batch 20, 17 Januari 2027, masih dibuka."
- P110-2, yang sekarang salah ditahan: "Batch 17 sudah full, batch 20 masih dibuka." dan "Batch 17 pendaftarannya sudah ditutup, batch 20 masih dibuka."

**Petunjuk:**
- Penanda tutup tidak berlaku bila diikuti waktu mendatang (malam ini, nanti, besok, lusa, tanggal, "… lagi"). Tanggal yang sudah lewat tetap berarti tutup; bila tidak bisa dipastikan, tahan.
- Pemecah kalimat bisa memotong di "no.". Pastikan kasus itu benar-benar diuji.
- Untuk pernyataan di kalimat berikutnya, kaitkan hanya bila kalimat itu sendiri tidak menyebut batch lain.
- Fungsi yang sama dipakai untuk batch yang boleh ditawarkan, lalu dihitung ulang di titik komit. Uji kedua arah.
- Ini tetap heuristik. Tulis bentuk yang masih lolos di ADR-0044 sebagai batas jujur. Bila ragu, tahan dan eskalasi (AGENTS §8).

**Tes wajib:** unit untuk semua kalimat di atas, ditambah pipeline nyata (PostgreSQL + mock Graph + model tiruan) untuk minimal satu kalimat dari tiap sebab: 0 pesan terkirim dan eskalasi `default`.

---

## D. Dokumen dan tes penjaga

1. **ADR-0046 §9, ADR-0047 §3, dan `docs/tahap-6/follow-up-penjadwal.md`:** ganti "perlu penegasan pemilik" dengan rujukan keputusan: D-63 (hanya sesudah balasan AI), D-64 (FU-1 ditunda ke jam buka), D-65 (konfigurasi AI tidak menghentikan follow-up), D-66 (frasa), D-67 (tombol berhenti diteruskan ke admin).
2. **Panduan operator (D-65):** tulis jelas bahwa untuk menghentikan follow-up secara menyeluruh dipakai kill switch `follow_up` atau global, dan pelanggan yang membalas follow-up saat balasan AI mati harus dijawab admin.
3. **ADR-0047 §3 dan komentar `optout.ts`:** kalimat "masih dapat menerima satu follow-up" keliru. Yang benar: FU-1 **dan** FU-2, dan berulang setiap kali AI membalas lagi. Keluarkan frasa yang kini dikenali dari daftar batas jujur.
4. **ADR-0044:** tambah bagian tindak lanjut P110-1/P110-2.
5. **P108-5:** satu tes, kill switch menyala lalu dilepas di antara penyapu dan titik komit ⇒ 0 kiriman.
6. **P110-3:** satu tes pipeline, batch yang disebut ditutup di antara keputusan dan komit ⇒ ditahan.

Untuk butir 5 dan 6, buktikan tesnya bekerja: cabut sementara pemeriksaan yang dijaga, tesnya harus gagal, lalu kembalikan.

---

## Selesai bila
- [ ] Semua tes reproduksi gagal di `main` dan lulus di PR.
- [ ] Lint, typecheck, build, seluruh Vitest, E2E, guard nomor operasional, dan secret scan lulus. Tes tidak bergantung jam: berkas follow-up dijalankan minimal pada tiga jam berbeda (dini hari, siang, malam).
- [ ] Migrasi diuji pada database kosong dan pada snapshot yang sudah berisi migrasi 0024, dengan dan tanpa baris `follow_up_settings`.
- [ ] `tests/baseline-counts.json` hanya naik dan sama dengan hitungan CI.
- [ ] CI hijau dan branch tidak tertinggal dari `main`.

**Isi PR** (pakai templat repo): apa yang berubah per bagian A–D, tabel hasil sebelum dan sesudah, asersi lama yang berubah, jumlah migrasi terbaru (untuk rencana uji), batas yang masih ada, dan pertanyaan untuk pemilik. Semua hasil berstatus **terbukti simulasi**; jangan menulis "terbukti nyata".

Sesudah itu berhenti dan lapor ke pemilik. Jangan lanjut ke PR B2.
