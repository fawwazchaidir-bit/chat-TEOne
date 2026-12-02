# ADR-0023 — Tahap 4 (Opsi B), butir 11: penjaga keluaran (harga/tautan persis per KODE), brief oleh kode, teks kartu impor ke model

- **Status:** Diusulkan · menunggu audit independen · **tanpa migrasi** · tidak mengubah kontrak inti (AGENTS.md §6)
- **Menerapkan:** AGENTS.md §8 (harga/tautan hanya dari Kartu Program/jadwal aktif; validasi oleh kode), prompt Tahap 4 §2 butir 11 (C01, C02, C16, C17), J8-06, J8-07, J8-11
- **Mengubah:** ADR-0022 §4 dan §7 (batasan butir 10 "AI belum dapat menyebut harga" dicabut)

## Konteks
Butir 10 memblokir **semua** nominal dari model dan menyembunyikan harga dari model. Butir 11 membuka harga **hanya** bila persis sama dengan baris terbuka milik KODE program yang sedang dibahas. Saat itu ditemukan juga celah butir 10: impor kartu hanya menyimpan `source_text`; kolom `brief_text`, `requirements`, `flow_text` tidak diisi kode apa pun, sehingga pada kartu asli pemilik model hanya menerima nama kartu dan tanda "-".

## Keputusan
1. **Penjaga keluaran** (`output-guard.ts`, fungsi murni): setiap `Rp…` dan URL pada teks harus identik dengan nilai Investasi/DP/Link pada baris **terbuka** KODE yang **dinyatakan model** (`program`, dipersempit `kode_batch` dan `skema`). Nilai sah diganti penanda netral, lalu aturan isi/gaya berlaku pada sisanya. Tanpa baris, kartu **TANPA HARGA**, program tanpa kartu yang diizinkan agent, atau cakupan **ambigu** (lebih dari satu kombinasi harga/DP atau tautan, mis. CHEF dua skema pada batch yang sama) ⇒ **tidak ada nilai sah** ⇒ harga/tautan apa pun diblokir. Angka tanpa "Rp", "juta/ribu", angka dieja ("dua juta"), dan "rupiah" tetap diblokir.
2. **Aturan isi tambahan:** promo/diskon/harga coret/early bird/cashback/kuota-tempat-kursi-slot terbatas; nama sheet/dokumen internal (Kartu Jadwal Aktif, Agent Spec, spreadsheet, system prompt); "BELUM DAPAT" huruf besar. Janji waktu, nomor telepon/email/alamat, dan penanda internal (T##, D-##, LEAD_*, WAITLIST, P1–P3) sudah dari butir 10.
3. **Perbaikan gaya SATU kali:** hanya pelanggaran gaya (kalimat, kata per kalimat, pertanyaan, emoji, panjang) yang boleh diperbaiki lewat **satu** panggilan model tambahan (draf model + pesan koreksi sistem tanpa data pelanggan; penjaga biaya tetap berlaku). Hasil perbaikan diperiksa ulang penuh; masih melanggar atau galat ⇒ eskalasi. Pelanggaran isi tidak diperbaiki. Total maksimal **dua** panggilan model per balasan (dijaga tes statis).
4. **Brief disusun KODE, bukan model.** Model hanya mengisi `kirim_brief=true` + program/batch/skema. `renderBrief` (murni) mengisi `{Judul kolom}` dari baris terpilih, `{jika ada DP: "…"}`, dan `{KODE: "…"}`; baris bernilai kosong/"-"/[ISI] dibuang utuh (aturan pemilik). **Gagal ⇒ eskalasi:** template kosong, kolom terlarang/tak dikenal (Status, Kuota, Flyer, Catatan internal), sisa `{}`/`[ISI]`, batch ambigu, jadwal tidak layak. Brief dikecualikan dari batas gaya (Agent Spec) tetapi aturan isi dan "persis sama" tetap berlaku; kata biasa "internal" sah pada brief (mis. "kebijakan internal" koperasi), penanda khusus tidak. Teks pembuka model tetap diperiksa gaya.
5. **Teks kartu impor ke model (perbaikan celah butir 10).** `brief` = `brief_text` atau diekstrak dari `source_text` (`extractBriefTemplate`, petunjuk pemilik di awal bagian dibuang). Teks kartu penuh (tanpa isi template brief; maks 14.000 karakter) dikirim **hanya untuk kartu yang relevan** dengan 6 giliran terakhir (KODE disebut utuh bobot 10 + kata khas nama kartu; maks 3 kartu; satu-satunya kartu selalu relevan) — kontrol biaya token (D-39). Kartu lain hanya tercantum ringkas.
6. **Proyeksi jadwal untuk model** kini memuat Investasi dan DP (agar dapat dikutip persis), tetap **tanpa** tautan, kuota, dan catatan internal. Tautan tetap disisipkan kode dari baris tunggal yang layak.
7. **Pemeriksaan akhir** (`guardFinal`) atas seluruh teks (pembuka + brief + tautan) sebelum titik komit — lapis cadangan; tiap bagian sudah diperiksa sebelumnya (mutan "pemeriksaan akhir dibuang" setara fungsional).

8. **Aturan isi khusus teks model (audit PR #35 P-1/P-2/P-3)** — hanya pada `validateAnswerText` (tidak pada teks susunan kode: brief, pengantar), **tidak masuk `FIXABLE_RULES`**, langsung eskalasi:
   - `identitas_diri` (D-10/D-41): model tidak boleh menyebut dirinya AI/bot/chatbot/robot/asisten virtual/program/mesin ("saya/ini …"), "dilayani oleh AI/bot", maupun mengaku atau menyangkal manusia ("saya manusia", "bukan bot", "staf asli"). Topik AI pada materi program ("pemanfaatan kecerdasan buatan", "membuat chatbot") **tidak** diblokir. Eskalasi `tanya_identitas`.
   - `klaim_eskalasi` (J8-04/J8-11): "kami teruskan ke tim", "akan dihubungi", "tim kami akan menghubungi", "sudah saya catat/simpan", `/escalate` pada keputusan `jawab` — hanya aplikasi yang mengeskalasi; klaim palsu membuat lead hilang diam-diam. Teks pengantar D-30 tetap sah (disusun kode setelah eskalasi tercatat).
   - `janji_komersial`: cicil/angsur (termasuk berawalan: dicicil, diangsur), termin, tempo, bunga, dijamin/menjamin/jaminan/garansi, "pasti lulus", "lulus 100%", kehabisan, buruan, "jangan sampai ketinggalan". **ASUMSI:** kata luas ("tempo", "jaminan", "garansi") sengaja diblokir; jawaban sah yang terkena dieskalasi (aman) — diukur di set uji butir 14. Eskalasi `komersial`.

## Batas jujur
- **J8-07:** kode menjamin nilai berasal dari baris Buka KODE yang **dinyatakan model**; kode tidak dapat membuktikan model membahas program yang sama dengan pelanggan, atau syarat GERBANG SYARAT sudah dipenuhi — diukur di set uji (butir 14).
- **Flyer** (media) tidak dikirim AI (**Belum dibuat**; butuh keputusan pemilik dan jalur media keluar). Brief dikirim sebagai teks saja.
- **Template TOT** memakai `{jumlah unit dari bagian 2}` (isi dari teks kartu) yang tak dapat diisi kode ⇒ brief TOT **gagal ⇒ eskalasi** sampai pemilik mengganti template (mis. memakai kolom jadwal) atau ada keputusan baru. Terbukti oleh tes pada kartu asli.
- Brief pada template pemilik: baris yang memuat `{Metode}` dibuang utuh bila Metode kosong (aturan pemilik), sehingga kalimat lain pada baris yang sama (mis. "Skema SCM-028 …") ikut hilang. Pemilik perlu mengisi Metode atau memisahkan baris (J8-15).
- **P-7 (rendah, menyusul):** alamat, website, Instagram, dan Maps lembaga (Informasi Bisnis) tidak dapat dijawab karena penjaga memblokir URL/alamat tulisan model; usulan auditor: sisipkan informasi tetap lembaga oleh kode seperti tautan pendaftaran. **Belum dibuat.**
- Penyamaran/validator = heuristik berbahasa Indonesia; "angka dieja" ditangkap hanya pola "kata + juta/ribu"/"rupiah".

## Konsekuensi
- (+) Harga/tautan salah program (HACCP vs PHACCP; CHEF skema; TOT jenjang; batch lain) tidak dapat terkirim; terbukti simulasi dengan DB nyata, mutasi 26/27 (1 setara).
- (+) Kartu asli pemilik kini benar-benar sampai ke model; template brief tidak pernah diparafrasekan model.
- (−) Biaya token naik untuk percakapan yang menyebut program (hingga 3 kartu × 14.000 karakter); dibatasi relevansi dan batas biaya D-39.
- (−) Perbaikan gaya menambah satu panggilan model pada sebagian balasan.
