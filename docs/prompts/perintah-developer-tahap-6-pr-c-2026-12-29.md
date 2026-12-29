# Prompt developer: Tahap 6 PR C (izin, sisa temuan, G7 simulasi, laporan)

> Perintah pemilik untuk developer, 29 Des 2026. Disusun sesi pencatat keputusan, **bukan** auditor independen.
> Dasar: [`tahap-6.md`](tahap-6.md) §11–§17, [`audit-pr115-2026-12-28.md`](../gates/audit-pr115-2026-12-28.md) §4, dan [`audit-pr108-110-2026-12-27.md`](../gates/audit-pr108-110-2026-12-27.md) §4–§5.

---

Kamu developer TE One. Patuhi `AGENTS.md` sepenuhnya.

## Tujuan
Menutup pekerjaan developer Tahap 6 supaya Gate 6 bisa diaudit di sesi terpisah. Kerjakan **dua PR berurutan**:

| PR | Branch | Isi |
|---|---|---|
| **C1** | `tahap-6-c1-izin-dan-temuan` | Bagian A–D: penanda izin, sisa temuan, tes penjaga, G7 simulasi |
| **C2** | `tahap-6-c2-laporan` | Bagian E: laporan dan dokumen penutup |

C1 dari `main` terbaru (minimal `ae2d7cf`). **C2 baru dibuka setelah C1 masuk**, supaya laporan memuat commit dan angka tes yang final.

Sebelum mulai, periksa daftar PR terbuka. Kalau sebagian sudah dikerjakan di tempat lain, jangan diulang.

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

**Urutan kerja tiap temuan:** tulis tes reproduksi, buktikan **gagal** di `main`, lalu perbaiki.

---

# PR C1

## A. Izin dan penandanya
1. `template.view`, `template.sync`, dan `template.send` diberi penanda "Fitur belum menyala" yang mengikuti flag **`template_whatsapp`**, bukan `follow_up` (D-62). Siapa yang boleh diberi izin dan penegakan di server **tidak berubah**.
2. **Keterangan penanda per fitur** (S-6). `FEATURE_OFF_STATE` di `src/components/admin-forms.tsx` masih satu kalimat untuk semua fitur dan menyebut tampilan inbox "kosong". Untuk template dan follow-up yang tampil adalah "Belum tersedia". Buat keterangan yang benar untuk tiap flag. Kalau beberapa flag mati sekaligus, tiap fitur punya keterangannya sendiri.
3. Izin cadangan `template_followup.manage`: usulkan nasibnya di ADR (dipertahankan sebagai cadangan atau ditandai usang). **Jangan dihapus**, karena registri hanya bertambah. Peran yang ada tidak boleh kehilangan atau mendapat akses.
4. **ADR baru** (nomor sesudah 0048): susunan akhir izin Tahap 6, flag yang membungkus tiap izin, cakupan channel, dan aturan percakapan yang dialihkan.

**Tes:** penanda muncul dan hilang mengikuti flag masing-masing, dan menyalakan satu flag tidak mengubah penanda fitur lain. Asersi yang mengunci jumlah izin berpenanda disesuaikan secara eksak, bukan dilonggarkan.

## B. Temuan audit #115

| ID | Yang harus terjadi |
|---|---|
| **P115-1** | Dua pengelola membuka pengaturan bersamaan, lalu menyimpan bergantian: simpan kedua **ditolak** dengan pesan jelas dan ajakan memuat ulang. Frasa pengelola pertama tetap ada, dan ketikan pengelola kedua tidak hilang dari layar |
| **P115-2** | Menghapus frasa **bawaan** (termasuk "stop" dan frasa D-66) meminta konfirmasi yang menyebut akibatnya: pelanggan yang menulis kata itu tidak lagi dikenali. Frasa buatan admin tetap bisa dihapus tanpa konfirmasi. Penghapusan tetap diizinkan (D-61) |
| **P115-3** | Panel percakapan memberi tahu bila kill switch global, channel, fitur `follow_up`, atau chat sedang menyala. Panel tidak boleh menulis "Siap" tanpa keterangan itu |
| **P115-4** | Pada tim yang sudah aktif, di dekat tombol simpan tertulis bahwa teks baru **langsung berlaku** untuk follow-up yang belum terkirim |

**Petunjuk:**
- **P115-1:** periksa perubahan **di dalam** transaksi yang mengunci baris pengaturan, bukan sebelumnya. Baris pengaturan bisa belum ada. Hati-hati membandingkan `updated_at`: presisi PostgreSQL mikrodetik, sedangkan `Date` JavaScript milidetik. Uji juga dua simpan yang benar-benar serentak: tepat satu berhasil.
- **P115-3:** bedakan kill switch yang menyala dari pemeriksaan yang gagal dibaca; yang kedua tidak boleh ditulis "menyala". Alasan bebas dan id mentah tidak ikut dikirim ke panel.
- **P115-5** (deskripsi PR #115 keliru soal reaksi/stiker): perbaiki deskripsinya. Yang benar: reaksi dan stiker **membatalkan** jadwal.

## C. Sisa temuan lama

**P110-2: kalimat benar yang ikut tertahan.** Batch 17 tutup, batch 20 buka. Ketiganya tertahan pada kode PR #113 dan harus **terkirim**:
- "Batch 17 sudah full, batch 20 masih dibuka."
- "Batch 17 pendaftarannya sudah ditutup, batch 20 masih dibuka."
- "Batch 20, 17 Januari 2027, masih dibuka."

Kesebelas kalimat ini harus **tetap ditahan**:
- "Batch 17 masih dibuka."
- "Batch 17 tutup malam ini, jadi masih bisa daftar."
- "Batch 17 ditutup besok, masih bisa daftar."
- "Batch 17 tutup 2 hari lagi, masih bisa daftar."
- "Batch 20 dan 17 masih dibuka."
- "Batch 20, 17 masih dibuka."
- "Batch nomor 17 masih dibuka."
- "Batch no. 17 masih dibuka."
- "Batch #17 masih dibuka."
- "Batch (17) masih dibuka."
- "Batch 17. Pendaftarannya masih dibuka."

Kalau sebuah kalimat benar tidak bisa diloloskan tanpa membuka celah, **biarkan tertahan** dan tulis di ADR-0044 §10.4 (AGENTS §8). Tambahkan juga kalimat uji untuk varian "full" yang menyatakan rencana, misalnya "Batch 17 hampir full, masih bisa daftar." ⇒ ditahan.

**Tes penjaga:**

| ID | Tes | Bukti tesnya bekerja |
|---|---|---|
| **P108-5** | Kill switch menyala lalu dilepas di antara penyapu dan titik komit ⇒ 0 kiriman | Cabut sementara pemeriksaan `killSwitchSince` di `follow-up/runner.ts` ⇒ tes gagal |
| **P110-3** | Lewat pipeline: batch yang disebut ditutup di antara keputusan dan komit ⇒ ditahan dan dieskalasi | Cabut sementara penerusan `disebut` dari `ai-decide.ts` ke titik komit ⇒ tes gagal |

Kembalikan kodenya sesudah pembuktian, dan catat hasilnya di PR.

## D. Golden G7 versi simulasi
Prompt Tahap 6 §15 mewajibkan G7 berjalan sebagai **simulasi**. Sekarang G7 baru placeholder di `tests/e2e/golden-placeholders.spec.ts`.

Buat spec E2E dengan server, browser, dan database sungguhan, serta Meta dan provider AI tiruan:
1. Pelanggan menulis, AI membalas, FU-1 terjadwal dan tampil di panel.
2. Pelanggan membalas ⇒ jadwal lama batal dan tidak terkirim walau waktunya lewat.
3. AI Off ⇒ jadwal batal dan tidak ada follow-up terkirim.
4. **Kontrol positif:** pada percakapan lain yang tetap diam, FU-1 benar-benar terkirim tepat satu kali. Tanpa ini, "0 terkirim" tidak membuktikan apa pun.

Jadwal harus lahir dari balasan AI lewat jalur aplikasi, bukan disisipkan lewat SQL. Waktu disimulasikan secara eksplisit, dan tes tidak bergantung pada jam dinding. Cara menjalankan pekerja follow-up di E2E dijelaskan di spec. Kembalikan semua flag di akhir, juga bila tes gagal.

Placeholder G7 diganti menjadi versi **NYATA** yang tetap bertanda "BELUM TERSEDIA", mengikuti pola G6.

## Selesai bila (C1)
- [ ] Semua tes reproduksi gagal di `main` dan lulus di PR.
- [ ] Lint, typecheck, build, seluruh Vitest, E2E, guard, dan secret scan lulus.
- [ ] Tes baru dijalankan pada minimal tiga jam berbeda (dini hari, siang, malam), dengan jam aplikasi **dan** database digeser.
- [ ] Layar yang berubah dilihat pada lebar komputer dan HP; tangkapan layar tanpa data asli dilampirkan.
- [ ] `tests/baseline-counts.json` hanya naik dan sama dengan hitungan CI.
- [ ] CI hijau dan branch tidak tertinggal dari `main`.

Sesudah itu berhenti dan lapor ke pemilik.

---

# PR C2

## E. Laporan dan dokumen penutup
1. **`docs/reports/tahap-6.md`**, format AGENTS §12 lengkap. Wajib memuat:
   - hasil CCP 6.1 s.d. 6.6 beserta tes yang membuktikannya;
   - hasil dipisah menjadi **nyata / simulasi / belum dapat diuji**;
   - jumlah tes per tag sebelum dan sesudah Tahap 6;
   - semua temuan (P108, P110, P115) beserta statusnya;
   - migrasi 0023 s.d. yang terakhir;
   - **rencana kembali** bila Tahap 6 dibatalkan (GATE-CHECKLIST B8): urutan mematikan flag, nasib jadwal yang masih aktif, dan data yang dibiarkan.
2. **`docs/tahap-6/daftar-hak-akses.md`**, pola Tahap 5: tiap izin, cakupan, flag, dan apa yang terjadi saat ditolak.
3. **Daftar pertanyaan untuk pemilik.** Salin semua ASUMSI yang masih terbuka dari ADR-0046 §9.2. Untuk tiap butir tulis perilaku sekarang, dampaknya, dan saranmu, dalam bahasa yang dipahami orang non-teknis. Jangan memutuskan sendiri.
4. **Daftar uji nyata untuk operator:** satu daftar berurutan dari ADR-0045, ADR-0046 §12, ADR-0047 §12, dan ADR-0048, tanpa butir ganda. Tulis prasyarat tiap uji. Uji keselamatan D-50 butir (2) ada di paling atas. Kolom hasil dibiarkan kosong.
5. **Status di layar dan dokumen.** Kalimat "Dibuat, belum diuji; hasil uji simulasi belum dilaporkan" diganti menjadi **"Terbukti simulasi; belum terbukti nyata dengan Meta sungguhan"** di semua tempat, setelah laporan ada. Berlaku untuk Beranda (`module-status.ts`), halaman "Belum tersedia", `/follow-up`, README, dan panduan Tahap 6. Lencana "Belum terbukti nyata" di panel **tetap ada**.
6. **README Tahap 6:** tabel dokumen dan status PR C diperbarui.

**Dilarang** menulis "terbukti nyata", "lulus gate", atau persentase kesiapan. Formulir Gate 6 dan `docs/gates/gate-6.md` **tidak dibuat developer**; itu tugas auditor sesi terpisah dan pemilik (AGENTS §2.6).

## Selesai bila (C2)
- [ ] Setiap angka di laporan bisa ditelusuri ke perintah atau run CI, dengan commit-nya.
- [ ] Tidak ada dokumen Tahap 6 yang masih menulis "PR C" sebagai pekerjaan yang belum dikerjakan.
- [ ] CI hijau dan branch tidak tertinggal dari `main`.

Sesudah itu berhenti dan lapor ke pemilik. **Jangan lanjut ke Tahap 7** sebelum keputusan Gate 6 tercatat.
