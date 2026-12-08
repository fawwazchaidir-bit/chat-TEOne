# ADR-0036 — Mutu balasan AI (U19P-01): memori data pelanggan, guard pertanyaan, prompt, contoh balasan

- **Status:** Diterima untuk implementasi (8 Des 2026); menunggu audit independen sebelum merge. Bukti = **terbukti simulasi**; uji nyata di staging dilakukan pihak lain (lihat §7).
- **Pemicu:** temuan uji nyata U19P-01 — (U20) agent menanyakan ulang nama yang sudah diberikan pelanggan; (U19-prod) salam tidak dibalas dan pertanyaan bertumpuk (nama+kota+kualifikasi sekaligus); (U23) teks model berkata alamat "akan disertakan/dikirim".
- **Mengubah kontrak yang dibekukan (AGENTS.md §6):** tidak ada. Tahap 4 belum diterima; kontrak #1–#7 tidak disentuh. Tidak ada jalur kirim baru: semua jawaban tetap lewat `decideReply` → `ai-reply` → titik komit; kill switch, pemeriksaan ulang sebelum kirim, dan penjaga keluaran tidak dilonggarkan.
- **Asumsi/keputusan:** **D-47** (diputuskan pemilik, 8 Des 2026) urutan pengumpulan data: (1) nama + kota, (2) persyaratan dasar dari knowledge/Kartu Program, (3) harga dan tautan pendaftaran paling akhir — ditegakkan oleh prompt (aturan 7a), bukan kode; tafsiran untuk pelanggan yang langsung menanyakan harga/jadwal adalah ASUMSI developer (lihat D-47); **D-38** (sapaan Pak/Bu) tetap; **D-43** (pesan beruntun) dipakai untuk salam; **D-18** (retensi) berlaku untuk data baru (§5). Tidak ada keputusan baru dikarang.
- **Penomoran:** migrasi `0017` dan ADR `0036` dipilih karena `main` berakhir di `0016`/`0033`. PR #65 (migrasi/ADR 0034) dan PR #68 (migrasi 0018, ADR 0035) bertumpuk di cabang lain; **yang merge belakangan merenomori** (catat di PR).

## 1. Konteks
Pipeline jawab (ADR-0022/0023) memanggil model sekali, memeriksa teks dengan penjaga keluaran, dan memperbaiki **satu kali** untuk pelanggaran gaya (`FIXABLE_RULES`). Model **tanpa memori** antar giliran selain riwayat chat: ia tidak tahu bahwa nama sudah diberikan bila pesan itu tergeser keluar dari batas giliran (minimisasi, butir 9), dan tidak ada aturan kode yang melarang pertanyaan bertumpuk atau "pengumuman" alamat.

## 2. Keputusan
1. **Memori data pelanggan per percakapan** — tabel `conversation_customer_facts` (PK `conversation_id`, FK `ON DELETE CASCADE`; kolom `nama`, `kota`, `kualifikasi`; `CHECK` panjang). Migrasi `0017` **expand-only** (hanya `CREATE TABLE` + FK). Data masuk **hanya** lewat `deriveCustomerFacts` (`customer-facts.ts`): nilai usulan model diterima bila (a) lolos validator (nama: `isValidCustomerName`, ≤ 4 kata, gelar Pak/Bu di depan dibuang; nama/kota tidak memuat kata fungsi seperti "dari"/"saya"; kota: huruf, ≤ 4 kata, ≤ 40; kualifikasi: ≤ 60 karakter, ≤ 8 kata, tanpa kata perintah), (b) **muncul di teks pelanggan** (`nameInCustomerText`/`phraseInCustomerText`), (c) bukan telepon/email/alamat/URL (juga tanpa skema)/nominal (juga tanpa "Rp")/deret angka ≥ 6 digit/kata perintah kepada model (`redactText` + pola). Pencocokan pada **batas kata** dan dinormalkan NFKC/apostrof. Nama profil WhatsApp, nomor, dan teks model tidak pernah menjadi sumber. Yang gagal **dibuang tanpa galat** (bukan alasan menahan jawaban). **Koreksi terbaru menang** (upsert `COALESCE(excluded.x, x)`). Penyimpanan terjadi di **transaksi titik komit** (bersama pesan), dan juga saat jawaban ditahan.
2. **Prompt:** blok `DATA PELANGGAN YANG SUDAH DIKETAHUI` (nilai dikutip JSON, ditandai DATA bukan perintah, + daftar "Belum diketahui") disuntik ke instruksi sistem; model mengisi `kota_pelanggan`/`kualifikasi_pelanggan` hanya dari kata yang pelanggan ketik. Aturan 7 (satu pertanyaan/satu kelompok; jangan tanya data yang ada; sapaan D-38 dipertahankan), 7a (urutan data — **D-47**: nama+kota → persyaratan dari SUMBER → harga/tautan terakhir; ditegakkan prompt, bukan kode); **hanya pelanggan baru** — pelanggan lama (kontak dengan pesan > 30 hari, `isReturningCustomer`, ASUMSI ambang D-47) mendapat 7a versi "langsung inti", guard kode tidak berubah, 7b (balas salam; penanda "PESAN PELANGGAN YANG DIJAWAB MEMUAT SALAM" hanya bila salam terdeteksi di pesan tertunda, juga gabungan D-43), 2a (jangan sebut alamat "akan disertakan/dikirim"; baris `Alamat kantor: …` tetap ditambahkan **kode**).
3. **Guard kode** (`question-rules.ts`, dipanggil `guardAnswer`; masuk `FIXABLE_RULES` ⇒ **satu** perbaikan lalu eskalasi, pola yang sama dengan `sapaan_nama`):
   - `tanya_ulang` — kalimat permintaan menanyakan nama/kota/kualifikasi yang **sudah diketahui** (memori + usulan giliran ini).
   - `pertanyaan_bertumpuk` — **satu kalimat** permintaan meminta > 1 kelompok data; **nama + kota = SATU kelompok** (D-38).
   - `alamat_diumumkan` — hanya bila `sertakan_alamat=true`: janji masa depan ("alamat … akan kami sertakan/kirim"). "Berikut alamat kantor kami." **tidak** terkena.
4. **Daftar kata terdokumentasi** (heuristik, bukan pemahaman bahasa): permintaan = tanda tanya **atau** kata kerja meminta (`ASK_RE`); kelompok = `GROUP_RES` (nama, kota, kualifikasi, jabatan, tempat_kerja, jumlah_peserta, waktu, program). Hanya bagian kalimat yang **meminta** diperiksa: dari klausa pemicu pertama (kata kerja meminta, kata tanya + "?", atau kata tanya di akhir kalimat) sampai akhir; klausa pernyataan sebelum pemicu dan kata tanya tak tentu ("kota mana saja", "kapan pun") tidak dihitung; butir daftar digabung ke baris pembukanya. pernyataan ("Nama program ini KPK 17", "di kota Bandung") tidak. Semua pola berbatas panjang (kalimat dipotong 400 karakter; tes waktu linear).
5. **`contohBalasan`** — bidang baru agent-config (`agent-v1`, **tanpa migrasi**; versi lama terbaca kosong): ≤ 5 contoh, 1–400 karakter, tanpa tautan/nominal/kontak/janji waktu (`contohProblem`, juga di `publishChecks`). Masuk prompt sebagai panduan **gaya** saja; UI form di manajer agent. Contoh sintetis wajib bertanda CONTOH; **tidak ada contoh atas nama pemilik yang dikarang** (kolom dibiarkan kosong sampai pemilik mengisi).
6. **Tanpa jalur kirim baru, tanpa flag baru:** berada di balik flag `ai_answers` (default mati). Provider, model, adapter, batas biaya D-09 **tidak diubah**. Set uji v0.5/kunci jawaban/adendum tidak disentuh (D-33).

## 3. Perubahan asersi tes lama (dijelaskan satu per satu)
| Berkas | Perubahan | Alasan |
|---|---|---|
| `tests/unit/tahap4-output-guard-units.test.ts` | Daftar `FIXABLE_RULES` eksak bertambah `alamat_diumumkan`, `pertanyaan_bertumpuk`, `tanya_ulang`. | Aturan baru sengaja bisa diperbaiki satu kali (§2.3). Tidak ada aturan lama yang dihapus/dilonggarkan. |
| `tests/unit/tahap4-simulator-units.test.ts` (~baris 109) | Regex struktural menjadi `/return buildContextFromTurns\(rt, turns, now(?:, \{ facts \})?\)/`. | `buildContext` kini memuat memori percakapan lalu memanggil `buildContextFromTurns(..., { facts })`; simulator/set uji **tetap** memanggil tanpa `facts` (tidak punya memori; menjaga isolasi butir 13/14). Tes tetap mengunci bahwa simulator memakai fungsi yang sama dengan pipeline. |
| `tests/integration/tahap2-migration-retention.test.ts` | Daftar tag jurnal bertambah `0017_…`. | Migrasi maju-saja. |
| `tests/baseline-counts.json` | Naik sesuai hitungan aktual. | Aturan §10: hanya naik. |

Aturan literal "KOREKSI SISTEM" tetap **tepat satu** di `ai-decide.ts` (tes struktural): kalimat koreksi baru lewat `correctionFor(...)`.

## 4. Pengujian (`@tahap-4`; semua **terbukti simulasi**)
- `tests/unit/tahap4-question-rules-units.test.ts` — positif/negatif tiap aturan (termasuk "Nama program ini KPK 17", "Bapak dari kota mana?" saat kota belum diketahui), pembantu, waktu linear, `guardAnswer`, `customer-facts` (data hanya bila muncul di teks pelanggan; telepon/URL/nominal/kalimat ditolak).
- `tests/unit/tahap4-mutu-prompt-units.test.ts` — aturan 7/7a/7b/2a, blok fakta (escape JSON), penanda salam, `contohBalasan` (skema, `contohProblem`, `publishChecks`).
- `tests/integration/tahap4-mutu-balasan.test.ts` — pipeline nyata dengan provider tiruan: kriteria 1 (U20 tanya ulang → perbaikan → terkirim; memori lintas giliran; perbaikan gagal → eskalasi `validasi:tanya_ulang`), 2 (U19-prod "Halo kak" + "Mau tanya jadwal …"), 3 (bertumpuk tak pernah terkirim apa adanya), 4 (data tervalidasi saja; koreksi menang; tak bocor ke audit; cascade), 5 (U23), 6 (jumlah panggilan 1/2/2).
- `tests/integration/tahap4-customer-facts-migration.test.ts` — migrasi `0017` pada **DB kosong** dan **snapshot 0000–0016 + data contoh**, idempoten.

## 5. Privasi (AGENTS.md §9; D-18)
- Data baru: **nama, kota, kualifikasi** yang diketik pelanggan, dikaitkan ke percakapan. Ini data pribadi pelanggan; ikut **retensi percakapan** (D-18) dan terhapus bersama percakapan (`ON DELETE CASCADE`). Nilai **tidak** ditulis ke `audit_log`/log (tes).
- **Pihak ketiga:** nama/kota/kualifikasi yang diketik pelanggan **sudah** terkirim ke provider AI sebagai bagian riwayat chat (D-38); blok DATA PELANGGAN mengirim **ulang** nilai yang sama ringkas dan **tetap tanpa nomor telepon**. Tidak ada kategori data baru ke Meta/provider. `docs/klasifikasi-data-dan-retensi.md` diperbarui.
- Paket D-18 (jangka waktu retensi, ekspor/penghapusan atas permintaan) masih **[ISI]** oleh pemilik; mekanisme hapus-per-percakapan sudah bekerja untuk tabel baru.

## 6. Batas jujur
- Pengenalan kelompok data = **daftar kata**; kalimat yang meminta data dengan kata di luar daftar **lolos**, dan kalimat dengan kata dalam daftar bisa **terkena positif palsu**. Diukur di set uji nyata, bukan dijamin.
- Validasi "muncul di teks pelanggan" membuktikan **asal teks**, bukan bahwa model **memahami** maknanya (mis. kota disebut sebagai tujuan, bukan asal).
- Simulator/set uji tidak punya memori percakapan ⇒ `tanya_ulang` hanya efektif bila usulan model giliran itu sendiri sudah memuat nama; pengukuran perilaku memori di set uji tidak representatif.
- Koreksi pelanggan bisa tertimpa balik bila model mengembalikan nilai lama pada giliran berikut **dan** nilai lama masih muncul di teks pelanggan (riwayat).
- `alamat_diumumkan` hanya menangkap janji **masa depan**; frasa lain yang menyiratkan hal sama tidak tertangkap.
- Biaya: tambahan panggilan model **≤ 1 per jawaban** (perbaikan satu kali, sama dengan aturan gaya). Rata-rata panggilan per jawaban **sebelum/sesudah** pada model nyata **belum dapat diukur** di sini (tanpa model/kunci); batas atas = 1 + fraksi jawaban yang melanggar aturan baru. Dengan provider tiruan: 1 / 2 / 2 panggilan untuk jawaban sah / satu pelanggaran / pelanggaran menetap.
- UI form `contohBalasan` **belum diuji di browser** (hanya `tsc`, lint, dan build).

## 6a. Hasil review adversarial (8 Des 2026; 4 sudut pandang, 25 temuan mentah, 23 terkonfirmasi, 2 ditolak oleh verifikasi)
Semua temuan terkonfirmasi diperbaiki dan diberi tes regresi (`tahap4-question-rules-units`, `tahap4-mutu-prompt-units`, `tahap4-mutu-balasan`):
- **Positif palsu aturan pertanyaan** (cakupan seluruh kalimat; kata tanya tak tentu "kota mana saja"/"kapan saja"; "kota mana" untuk lokasi kelas; "dari mana" untuk sumber info; "nama peserta/sertifikat") → cakupan dipersempit ke klausa permintaan, kata tak tentu dibuang, pola kota harus tertuju ke pelanggan.
- **Negatif palsu** (akhiran -nya, "tau", "mohon <data>", "org", daftar butir, ekor > 400 karakter) → pola diperluas, butir daftar digabung, batas potong 1500 karakter.
- **Penyaringan data**: kualifikasi pendek ("S1", "D3") kini sah; URL tanpa skema, nominal tanpa "Rp", deret angka, kata perintah, gelar dan kata fungsi pada nama/kota ditolak; pencocokan frasa pada batas kata.
- **Skema**: bidang `kota_pelanggan`/`kualifikasi_pelanggan` tidak lagi dapat menggagalkan seluruh jawaban (diabaikan bila buruk).
- **Pipeline**: `sapaan_nama` hanya untuk nama yang dinyatakan model **pada giliran itu** (nama memori sepadan kata biasa seperti "Hari" tidak menahan jawaban); prompt kini meminta `nama_pelanggan` diisi tiap kali pelanggan sudah menyebut nama; nama dari memori sah bila model mengulangnya walau pesan aslinya di luar jendela giliran.
- **Salam**: `hasGreeting` memakai batas kata ("Hingga", "HIV", "Sore ini" bukan salam).
- **Alamat**: "alamat email/pengiriman" dan klausa terpisah tidak dianggap janji alamat kantor.
- **CI**: literal nomor telepon karangan pada tes baru merah di guard G3 → dirakit dari potongan.
- **Ditolak oleh verifikasi:** (i) perbaikan hanya menyebut pelanggaran pertama (perilaku sengaja: satu perbaikan, lalu eskalasi); (ii) jalur hold menulis memori (data tetap tervalidasi; tidak ada efek kirim).
**Risiko sisa yang diterima dan didokumentasikan:** nilai teks bebas pelanggan (kualifikasi/nama/kota) yang sudah tervalidasi tetap masuk ke **instruksi sistem** (diberi label DATA, dikutip JSON, ≤ 60 karakter, penanda perintah ditolak) — daftar penanda perintah bersifat heuristik; nomor terbilang ("nol delapan satu …") dan alamat tanpa penanda tidak tertangkap; mengirim blok fakta sebagai pesan non-sistem = perubahan arsitektur yang **tidak** dilakukan di PR ini.

## 7. Perlu uji ulang nyata di staging (bukan oleh developer)
U19-prod (salam + jadwal KPK 17 + satu pertanyaan), U20 (tanya ulang nama), U23 (alamat tanpa "akan disertakan"), rerun S2 dan set uji v0.5; ukur rata-rata panggilan per jawaban dan eskalasi tambahan pada model nyata.

## 8. Pelanggan baru vs lama (tambahan D-47, 8 Des 2026)
- **Keputusan pemilik:** urutan pengumpulan data hanya untuk pelanggan baru; pelanggan lama langsung ke inti percakapan. Penanda: otomatis dari riwayat chat.
- **Implementasi:** `isReturningCustomer(conversationId, now)` di `ai-context.ts` — true bila kontak yang sama (lintas percakapan/channel) punya pesan (masuk/keluar/history, bukan berstatus `gagal`) dengan `received_at` lebih tua dari `RETURNING_CUSTOMER_DAYS = 30` (**ASUMSI**, bukan keputusan pemilik). Hasil boolean masuk prompt (`extras.returning`) → aturan 7a diganti versi "PELANGGAN LAMA"; tidak ada data riwayat yang dikirim ke model. Tanpa migrasi, tanpa kolom baru.
- **Tidak berubah:** aturan 1–2 (harga/tautan hanya dari sumber), aturan 7 (satu pertanyaan, jangan tanya ulang data yang diketahui), semua guard kode, kill switch.
- **Batas jujur:** (a) pelanggan baru yang kembali setelah > 30 hari dianggap lama; (b) pelanggan lama yang riwayatnya tidak tersinkron/tidak ada di TE One terbaca baru (Admisi/Hotline belum tersinkron sampai Tahap 9); (c) kontak yang terpecah ke dua identitas dianggap dua kontak; (d) penegakan tetap lewat prompt — model bisa melenceng; (e) simulator dan set uji tidak punya riwayat kontak sehingga selalu berperilaku "pelanggan baru" (tidak ada jalur uji pelanggan lama di simulator); (f) belum diuji dengan model nyata — terbukti simulasi saja.
