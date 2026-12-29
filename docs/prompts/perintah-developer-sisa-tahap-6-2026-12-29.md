# Prompt developer: sisa Tahap 6 sebelum Gate 6 dan uji nyata

> Perintah pemilik untuk developer, 29 Des 2026. Disusun sesi pencatat keputusan, **bukan** auditor independen.
> Dasar: [`audit-pr115-2026-12-28.md`](../gates/audit-pr115-2026-12-28.md) §4, [`audit-pr108-110-2026-12-27.md`](../gates/audit-pr108-110-2026-12-27.md) §4–§5, temuan **G4I-18**, dan **T6-O04** di laporan Tahap 6 (PR #118).

---

Kamu developer TE One. Patuhi `AGENTS.md` sepenuhnya. Prompt ini hanya memuat yang **belum** dikerjakan PR #118.

**Sebelum mulai, periksa daftar PR terbuka.** Kalau ada butir yang sudah dikerjakan di tempat lain, jangan diulang.

## Langkah 0: rampungkan PR #118
Laporan `docs/reports/tahap-6.md` belum final pada commit `0a7b4cf`:
- Tujuh isian `‹ISI-ORKESTRATOR: …›` masih kosong: commit akhir (§2), hasil guard (§11), dan seluruh hasil CI (§14).
- §2 dan §14 masih menulis #115 belum di-merge dan PR C belum dibuka. §12 menulis sebaliknya.

Isi dari run CI yang sebenarnya, dengan tautan dan commit-nya. Laporan itu sendiri menetapkan bahwa status "Terbukti simulasi" hanya berlaku bila hasil CI tercatat. Bila mengisi laporan menghasilkan commit baru, tulis jelas commit mana yang diuji run tersebut.

Sesudah itu tunggu #118 di-merge pemilik.

## Lalu dua PR kecil dari `main` terbaru

| PR | Branch | Isi | Batas waktu |
|---|---|---|---|
| **R1** (dokumen saja) | `tahap-6-r1-rencana-kembali-dan-runbook` | Bagian A dan B | A sebelum Gate 6, B sebelum uji nyata |
| **R2** (kode dan tes) | `tahap-6-r2-sisa-temuan` | Bagian C dan D | P115-1 dan P115-2 sebelum `follow_up` menyala; P110-2 dan P110-3 sebelum uji logika AI (D-50 butir 3) |

R1 didahulukan karena menahan Gate 6. R2 dibuka setelah R1 masuk.

## Batas
- Flag `follow_up` dan `template_whatsapp` tetap **mati** secara bawaan. Jangan menyalakannya di lingkungan mana pun selain database tes.
- Jangan merge sendiri, jangan force push, jangan menulis ulang riwayat Git.
- Jangan menyentuh staging, Meta, atau provider AI, dan jangan mengirim pesan WhatsApp. Admisi (…196319), Hotline (…246319), dan Halo AI tidak disentuh.
- Prompt AI, provider, model, dan batas biaya D-09 tidak diubah. Set uji v0.5, kunci, lembar, dan adendum tidak disentuh dan tidak dilihat (D-33).
- `docs/decisions.md` tidak diubah. Kalau butuh keputusan, tulis sebagai pertanyaan untuk pemilik.
- Kontrak inti AGENTS §6 tidak berubah. Kalau ternyata perlu, **berhenti dan tanyakan**.
- Usahakan tanpa migrasi. Kalau perlu, maju saja, nomor sesudah 0025, diuji pada database kosong dan snapshot.
- Tes lama tidak dihapus, di-skip, atau dilemahkan. Setiap asersi lama yang berubah dijelaskan satu per satu.
- Data uji sintetis, tanpa rahasia dan tanpa data pelanggan.

---

# PR R1 (dokumen)

## A. Rencana kembali Tahap 4 ke Tahap 3 (G4I-18)
Buat `docs/tahap-4/rencana-kembali.md` dengan pola [`docs/tahap-3/rencana-kembali.md`](../tahap-3/rencana-kembali.md). Titik kembali: tag `tahap-3-diterima-terbatas` (`cd2e0c3`).

Wajib memuat:
1. **Fakta penentu, diperiksa dari repository:** migrasi terakhir pada commit tag, daftar migrasi sesudahnya, dan mana yang aditif atau mengubah data dan batasan. Jangan menyalin dari dokumen lama tanpa memeriksa. **Perhatikan:** commit tag itu sudah memuat 17 migrasi (`0000`–`0016`), termasuk struktur dan kode Tahap 4. Jadi kembali ke tag **tidak otomatis** menghilangkan Tahap 4; yang menentukan adalah flag.
2. **Migrasi Tahap 4 bercampur dengan tahap lain.** Migrasi 0018 milik Tahap 3, 0020–0021 Tahap 5, 0022 Tahap 4, dan 0023–0025 Tahap 6. Jelaskan akibatnya: apa yang terjadi pada label, pipeline, template, dan follow-up bila Tahap 4 dimatikan.
3. **Opsi utama tanpa restore:** urutan flag dan kill switch yang dimatikan, siapa yang melakukan, dan cara memastikan hasilnya. Sertakan nasib percakapan yang sedang dipegang AI, pekerjaan AI yang masih antre, dan follow-up yang sudah terjadwal. Ingat **D-65**: mematikan balasan AI **tidak** menghentikan follow-up.
4. **Opsi darurat dengan restore:** data apa yang hilang, dan backup mana yang dipakai. Bila backup titik-kembali belum ada, **tulis belum ada**.
5. **Kapan memakai yang mana**, dalam tabel singkat yang bisa dibaca orang non-teknis.
6. **Batas jujur.** Rencana yang belum pernah dijalankan ditulis "belum pernah dijalankan". Perkiraan waktu diberi label perkiraan.

Tambahkan rujukannya di README dan laporan Tahap 4.

## B. Runbook uji nyata Tahap 6 (T6-O04)
Buat `docs/tahap-6/runbook-uji-nyata.md` untuk operator. Satu daftar berurutan dari ADR-0045 §11, ADR-0046 §12, ADR-0047 §12, dan ADR-0048, **tanpa butir ganda**:
1. **Prasyarat:** backup staging, versi yang terpasang, jumlah migrasi, penerima uji, koneksi terverifikasi, dan teks tim terisi.
2. **Uji keselamatan D-50 butir (2)** paling atas. Tulis tegas: `follow_up` tidak boleh menyala sebelum bagian ini selesai. Rujuk rencana uji Gate 4, jangan disalin ulang.
3. **Uji template** (`template_whatsapp`).
4. **Uji follow-up**, termasuk bentuk data tombol "Berhenti" dari WhatsApp sungguhan (D-67).
5. **Mengembalikan keadaan:** flag dimatikan lagi sesudah uji.

Tiap butir memuat: langkah, hasil yang diharapkan, cara membuktikannya, dan kapan harus berhenti. Bahasa sehari-hari, tanpa mengharuskan membaca kode. **Kolom hasil, penguji, dan tanggal dibiarkan kosong.** Nomor ditulis maksimal 4 digit terakhir. Uji hanya memakai channel uji, bukan Admisi atau Hotline.

---

# PR R2 (kode dan tes)

Untuk tiap temuan: tulis tes reproduksi, buktikan **gagal** di `main`, lalu perbaiki.

## C. Temuan audit #115

| ID | Yang harus terjadi |
|---|---|
| **P115-1** | Dua pengelola membuka pengaturan bersamaan, lalu menyimpan bergantian: simpan kedua **ditolak** dengan pesan jelas dan ajakan memuat ulang. Frasa pengelola pertama tetap ada, dan ketikan pengelola kedua tidak hilang dari layar |
| **P115-2** | Menghapus frasa **bawaan** (termasuk "stop" dan frasa D-66) meminta konfirmasi yang menyebut akibatnya: pelanggan yang menulis kata itu tidak lagi dikenali. Penghapusan tetap diizinkan (D-61). Frasa buatan admin tidak perlu konfirmasi |
| **P115-3** | Panel percakapan memberi tahu bila kill switch global, channel, fitur `follow_up`, atau chat sedang menyala. Panel tidak menulis "Siap" tanpa keterangan itu |
| **P115-4** | Pada tim yang sudah aktif, di dekat tombol simpan tertulis bahwa teks baru **langsung berlaku** untuk follow-up yang belum terkirim |

**Petunjuk:**
- **P115-1:** periksa perubahan **di dalam** transaksi yang mengunci baris pengaturan. Baris itu bisa belum ada. Hati-hati membandingkan `updated_at`: presisi PostgreSQL mikrodetik, `Date` JavaScript milidetik. Uji juga dua simpan yang benar-benar serentak: tepat satu berhasil.
- **P115-3:** bedakan kill switch yang menyala dari pemeriksaan yang gagal dibaca; yang kedua tidak boleh ditulis "menyala". Alasan bebas dan id mentah tidak dikirim ke panel.

## D. Sisa temuan lama

**P110-2: kalimat benar yang ikut tertahan.** Batch 17 tutup, batch 20 buka. Tiga kalimat ini sekarang tertahan dan harus **terkirim**:
- "Batch 17 sudah full, batch 20 masih dibuka."
- "Batch 17 pendaftarannya sudah ditutup, batch 20 masih dibuka."
- "Batch 20, 17 Januari 2027, masih dibuka."

Kalimat berikut harus **tetap ditahan**:
- "Batch 17 masih dibuka."
- "Batch 17 tutup malam ini, jadi masih bisa daftar."
- "Batch 17 ditutup besok, masih bisa daftar."
- "Batch 17 tutup 2 hari lagi, masih bisa daftar."
- "Batch 20 dan 17 masih dibuka." · "Batch 20, 17 masih dibuka."
- "Batch nomor 17 masih dibuka." · "Batch no. 17 masih dibuka." · "Batch #17 masih dibuka." · "Batch (17) masih dibuka."
- "Batch 17. Pendaftarannya masih dibuka."
- "Batch 17 hampir full, masih bisa daftar."

Kalau sebuah kalimat benar tidak bisa diloloskan tanpa membuka celah, **biarkan tertahan** dan tulis di ADR-0044 §10.4 (AGENTS §8).

**Tes penjaga:**

| ID | Tes | Bukti tesnya bekerja |
|---|---|---|
| **P108-5** | Kill switch menyala lalu dilepas di antara penyapu dan titik komit ⇒ 0 kiriman | Cabut sementara pemeriksaan `killSwitchSince` di `follow-up/runner.ts` ⇒ tes gagal |
| **P110-3** | Lewat pipeline: batch yang disebut ditutup di antara keputusan dan komit ⇒ ditahan dan dieskalasi | Cabut sementara penerusan `disebut` dari `ai-decide.ts` ke titik komit ⇒ tes gagal |

Kembalikan kodenya sesudah pembuktian, dan catat hasilnya di PR.

---

## Selesai bila
**R1**
- [ ] Setiap fakta di rencana kembali diperiksa dari repository, dan rujukannya ditulis.
- [ ] Tidak ada hasil uji, nama penguji, atau tanggal yang dikarang.
- [ ] CI hijau dan branch tidak tertinggal dari `main`.

**R2**
- [ ] Semua tes reproduksi gagal di `main` dan lulus di PR.
- [ ] Lint, typecheck, build, seluruh Vitest, E2E, guard, dan secret scan lulus.
- [ ] Tes baru dijalankan pada minimal tiga jam berbeda (dini hari, siang, malam), dengan jam aplikasi **dan** database digeser.
- [ ] Layar yang berubah dilihat pada lebar komputer dan HP; tangkapan layar tanpa data asli dilampirkan.
- [ ] `tests/baseline-counts.json` hanya naik dan sama dengan hitungan CI.
- [ ] Status temuan di `docs/reports/tahap-6.md` §9 dan panduan terkait diperbarui.
- [ ] CI hijau dan branch tidak tertinggal dari `main`.

Semua hasil berstatus **terbukti simulasi**. Jangan menulis "terbukti nyata" atau "lulus gate". Berkas `docs/gates/gate-6.md` tidak dibuat developer; itu tugas auditor sesi terpisah dan pemilik (AGENTS §2.6).

Sesudah tiap PR, berhenti dan lapor ke pemilik. **Jangan lanjut ke Tahap 7** sebelum keputusan Gate 6 tercatat.
