# ADR-0052 — Banner halaman sumber AI mengikuti flag `ai_answers` dari server

- **Status:** Diusulkan (31 Des 2026); menunggu tinjauan independen dan persetujuan pemilik sebelum merge. Bukti = **terbukti simulasi** (unit murni, static, E2E dengan browser + PostgreSQL nyata + mock Graph/AI; lihat deskripsi PR yang memuatnya). Tidak ada uji ke Meta atau provider AI sungguhan dan tidak ada data staging yang disentuh.
- **Pemicu:** permintaan pemilik (31 Des 2026) setelah mengamati staging: empat halaman (AI Agents, Knowledge, Kartu Program, Jadwal Aktif) masih memuat banner tetap yang ditulis sebelum pipeline jawab ada ("Agent belum menjawab pelanggan — pipeline jawab dibuat pada Minggu 3", "Knowledge/Kartu belum dipakai AI", "AI belum memakainya"). Pipeline jawab sudah ada dan memakai keempat sumber itu, sedangkan flag `ai_answers` di staging menyala; banner mengatakan hal yang tidak sesuai dengan kode dan dengan konfigurasi. Sebaliknya, banner tetap itu hanya "kebetulan benar" saat flag mati.
- **Aturan yang ditegakkan:** AGENTS.md §3.7 (jangan menampilkan "aktif/terhubung/terbukti" tanpa bukti pemeriksaan nyata), §4 (kejujuran status), §8 (pembatasan oleh aplikasi; harga, jadwal, tautan hanya dari sumber yang ditetapkan), §10.2 (tes lama tidak dihapus/di-skip/dilemahkan: asersi yang berubah dicatat satu per satu di §3). **Kontrak inti (§6) tidak berubah. Tidak ada migrasi, tabel, kolom, flag, API, izin, atau perubahan perilaku AI.**

## 1. Keputusan

1. **Nilai flag dibaca di server, bukan di klien.** Keempat `page.tsx` (server component, `force-dynamic`) memanggil `isFeatureEnabled("ai_answers")` SESUDAH gerbang `ai_agents` (hanya dihitung bila halaman benar-benar dirender) dan meneruskan prop boolean WAJIB `aiAnswersOn` ke komponen klien. Kegagalan membaca flag ⇒ `isFeatureEnabled` mengembalikan `false` (fail-closed) ⇒ banner "dimatikan", yang aman (tidak mengklaim AI menjawab). Banner mencerminkan keadaan **saat halaman dimuat**; bila flag dibalik saat halaman terbuka, banner baru berubah setelah dimuat ulang (sama dengan spanduk Inbox, ADR-0043).
2. **Dua keadaan per halaman**, teks murni di `src/components/ai-usage-notice-text.ts` (diuji unit tanpa render) dan komponen `src/components/ai-usage-notice.tsx` (tanpa state, tanpa impor modul server):
   - **Mati:** satu kalimat jangkar yang sama di keempat halaman, "**AI tidak menjawab pelanggan karena fitur Jawaban AI dimatikan**" (flag `ai_answers` mati; hanya Super Admin yang dapat menyalakannya).
   - **Menyala:** jangkar "**Fitur Jawaban AI menyala**" + penjelasan **syarat** sumber dipakai AI, ditulis menurut kode (bukan ingatan): (a) agent: dua pihak setuju, penempatan aktif di channel, agent aktif dengan versi terbit; (b) knowledge: sumber aktif, versi terbit, dipilih versi terbit agent dan diizinkan sumbernya (`searchForAgent`); (c) kartu: kartu Aktif, versi terbit, dipilih agent, kartu mengizinkan agent (`loadAgentRuntime`); (d) jadwal: baris Terbit dengan status efektif terbuka, hanya untuk KODE dari kartu yang lolos, tautan disisipkan kode (`listOfferableBatches`, `bolehDitawarkan`). Potongan knowledge, ringkasan/teks kartu yang relevan, dan baris jadwal terbuka (tanpa tautan) ikut dikirim ke provider AI (AGENTS §9). Halaman AI Agents menyebut sekali bahwa di non-production atau channel mode uji jawaban hanya dikirim ke daftar Penerima uji.
3. **Flag menyala BUKAN bukti AI menjawab.** Teks menyala tidak memuat klaim "AI aktif", "sudah/sedang menjawab pelanggan", "terbukti", "terhubung", "AI sungguhan" (dikunci unit dan E2E), dan selalu menyebut bahwa **kill switch, penempatan agent di channel, dan status AI tiap chat** tetap menentukan apakah sebuah chat dijawab. Halaman AI Agents menambah "Halaman ini bukan bukti bahwa sebuah chat sedang dijawab AI".
4. **Aturan yang benar dipertahankan, satu diketatkan.** Harga, jadwal, dan link kini ditulis "hanya dari **Jadwal Aktif**" (sebelumnya "Kartu Program/Jadwal Aktif"; keputusan pemilik, selaras D-25); dua pihak setuju, syarat terbit/aktif, dan "mengubah data penawaran pada baris terbit mengembalikannya ke draft" tetap. Lencana "Belum tersedia" dihapus dari keempat banner (fitur ada).
5. **Teks statis usang kecil di luar banner** diperbaiki karena jelas dan berisiko rendah: subjudul Kartu Program (`kartu-program/page.tsx`), "Belum ada agent. Agent dibuat pada butir berikutnya." (`knowledge-manager.tsx`), lencana halaman Kill switch ("otomatisasi nyata (AI sungguhan, follow-up) belum ada"), dan teks bantu ID chat (`admin-forms.tsx`: "Belum ada chat di Tahap 1"). **Tidak disentuh:** `module-status.ts` dan dasbor status modul (dijaga tes kejujuran status); dicatat sebagai temuan di laporan.

## 2. Pilihan yang tidak diambil
- **Memanggil `GET /api/v1/feature-flags` dari klien:** `listFlags` hanya untuk Super Admin, sedangkan pengguna halaman ini pengelola kartu/agent.
- **Endpoint/API baru atau flag di respons API lain:** menambah permukaan tanpa perlu.
- **Mengimpor `isFeatureEnabled` ke komponen klien:** menarik `@/db` ke bundel klien.
- **Memakai `getAiHeaderStatus()` (jumlah channel siap + provider) untuk menulis "menyala di N channel":** menambah kueri dan godaan menulis "AI aktif"; status per channel sudah ada di Inbox (ADR-0043). Banner ini sengaja hanya menjelaskan syarat.
- **Menambah kontrol "kartu mengizinkan agent" di UI Kartu Program:** di luar lingkup perubahan teks; dicatat sebagai temuan (izin sisi-kartu hanya lewat `PUT /api/v1/program-cards/[id]/agents`). Banner menyala menyebut syaratnya tanpa menyuruh pengguna mengklik kontrol yang tidak ada.

## 3. Asersi E2E lama yang diganti (satu per satu; bukan penghapusan atau pelemahan)

Pada ketiga spec, flag `ai_answers` **mati** (spec hanya menyalakan `ai_agents`), jadi asersi diganti dengan asersi setara untuk keadaan yang sama pada posisi yang sama, ditambah asersi bahwa jangkar keadaan menyala **tidak** ada. Keadaan menyala diuji spec baru `tests/e2e/g4z-banner-ai-flag.spec.ts` (MATI → MENYALA → MATI, dibalik lewat database lalu halaman dimuat ulang; keadaan flag dikembalikan persis di akhir).

| Berkas:baris | Bunyi lama | Bunyi baru | Alasan |
|---|---|---|---|
| `tests/e2e/g4-agents.spec.ts:37` | `getByText("Agent belum menjawab pelanggan")` | `getByText("AI tidak menjawab pelanggan karena fitur Jawaban AI dimatikan")` + `getByText("Fitur Jawaban AI menyala")` berjumlah 0 | teks lama usang (pipeline jawab ada); keadaan yang diuji sama (flag mati) |
| `tests/e2e/g4-knowledge.spec.ts:35` | `getByText("Knowledge belum dipakai AI")` | jangkar mati yang sama + jangkar menyala berjumlah 0 | idem |
| `tests/e2e/g4-kartu-jadwal.spec.ts:53` | `getByText("belum dipakai AI")` (Kartu Program) | jangkar mati yang sama + jangkar menyala berjumlah 0 | idem |
| `tests/e2e/g4-kartu-jadwal.spec.ts` (sesudah asersi `strong` "Status efektif dihitung sistem" di halaman Jadwal Aktif) | (tidak ada) | jangkar mati terlihat di halaman Jadwal Aktif | penambahan; banner Jadwal Aktif kini juga mengikuti flag. Asersi `strong` "Status efektif dihitung sistem" TETAP |

Jumlah tes lama tidak berubah. Komentar header ketiga spec dan komentar `tests/e2e/env.ts` (flag `ai_answers`) diperbarui.

## 4. Batas jujur
- Banner **menjelaskan syarat**; ia bukan bukti bahwa AI sedang menjawab di chat mana pun, dan bukan bukti bahwa channel menerima pesan. Bukti nyata (Meta/AI sungguhan) ada pada rencana uji nyata Gate 4, bukan di sini.
- Banner membaca satu flag. Kill switch, penempatan agent, status AI per chat, dan pemeriksaan lain sebelum kirim tidak dibaca di halaman ini (sengaja; menghitungnya di sini menambah kueri dan godaan klaim berlebihan).
- Keadaan baru = **Terbukti simulasi** (unit, statis, E2E dengan mock); **belum terbukti nyata**; belum ditinjau independen.

## 5. Yang tidak berubah
Pipeline jawab, titik komit, kill switch, kontrak izin, bentuk tabel, flag (`ai_answers` dan `ai_agents` tetap mati bawaan), migrasi. `docs/tahap-4/rencana-uji-nyata-gate-4.md:322` ("Abaikan teks usang…") adalah bagian rencana uji yang sudah diaudit dan **tidak diubah**; kalimat itu menjadi riwayat setelah PR ini.
