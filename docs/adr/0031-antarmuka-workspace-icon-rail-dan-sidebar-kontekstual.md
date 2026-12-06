# ADR-0031 — Antarmuka "workspace": icon rail, sidebar kontekstual, inbox 3 panel, editor agent bersub-navigasi

- **Status:** Diusulkan · menunggu persetujuan pemilik
- **Tahap:** lintas tahap (presentasi saja) · diminta pemilik proyek: tata letak dan pengalaman pengguna mengikuti pola workspace CRM-chat yang sudah dipakai tim sehari-hari (referensi tangkapan layar dari pemilik, tidak disimpan di repository karena memuat data pelanggan asli — AGENTS.md §3.5)

## Konteks
Antarmuka sebelumnya: satu sidebar daftar menu panjang, kartu bergaya generik, dan inbox empat kolom berbingkai yang padat. Tim admisi/kemitraan terbiasa dengan pola workspace: rail modul di kiri, menu modul di sidebar kedua, inbox tiga panel setinggi layar (daftar chat · percakapan · panel detail), dan editor agent dengan sub-navigasi bagian. Perpindahan alat kerja (Tahap 9) lebih mulus bila TE One terasa familiar.

Batasan:
- **Tidak mengubah perilaku, izin, API, skema, atau kontrak inti (§6).** Semua penjaga tetap di server; menu yang disembunyikan bukan penjaga.
- **Tidak meniru merek pihak lain** (nama, logo, warna khas, teks). Yang diadopsi hanya pola tata letak umum; identitas tetap "TE One".
- **Kejujuran status (§4) tetap:** modul tahap berikutnya tetap tampil dengan penanda **"Belum tersedia · Tahap N"**, tidak dibuat tiruan fitur (mis. pipeline CRM, label otomatis, auto follow-up).
- Test regresi E2E Tahap 1–4 tidak boleh dilemahkan: nama kelas, label aksesibel, dan urutan tabel yang dipakai test dipertahankan.

## Keputusan
1. **Kerangka (`src/components/app-shell.tsx`)**: *icon rail* modul (Beranda, Chat, AI, CRM, Admin) + *sidebar kontekstual* berisi menu modul aktif + konten dengan header halaman lengket (`PageHeader`). Menu dihitung di **server** (`src/app/(app)/layout.tsx`) dari izin dan feature flag — sama persis dengan logika sebelumnya; klien hanya menandai menu aktif. Beranda menampilkan pintasan ke semua menu yang dapat diakses. Sidebar dapat diciutkan dan otomatis diciutkan di Inbox (inbox punya navigasi sendiri).
2. **Design system (`src/app/globals.css`)**: token warna netral, garis tipis, radius 10–14 px, tombol utama gelap, aksen hijau untuk status aktif/AI, mode gelap tetap didukung. Ikon SVG inline tanpa dependensi baru (`src/components/icons.tsx`, dekoratif `aria-hidden`).
3. **Inbox**: tiga panel setinggi layar; daftar chat dengan avatar inisial, penanda AI Aktif/Off, hitungan belum dibaca; percakapan dengan bilah jendela layanan (terbuka/tertutup), gelembung masuk/keluar, metadata (waktu, sumber, status bukti provider) di bawah gelembung; panel **Detail** per bagian (Status AI, Tim & PIC, Kontak, riwayat). Polling (ADR-0009) tidak berubah.
4. **AI Agents**: tabel agent bergaya data-table; editor agent dengan **sub-navigasi bagian** (Pengaturan, Agent Spec, Eskalasi, Knowledge & Kartu, Terbitkan & riwayat) — semua bagian tetap ter-render (tautan jangkar, bukan tab tersembunyi) sehingga satu tombol "Simpan draft" tetap menyimpan seluruh konfigurasi; bilah simpan lengket. "Label otomatis" dan "Auto Follow-up" tampil sebagai **Belum tersedia** (Tahap 5/6).

## Alternatif yang ditolak
- **Pustaka UI/ikon baru** (mis. komponen siap pakai): menambah dependensi dan permukaan rantai pasok untuk manfaat kecil; CSS + SVG inline cukup.
- **Tab tersembunyi di editor agent**: memecah satu form menjadi beberapa penyimpanan atau menyembunyikan isian wajib; dipilih tautan jangkar.
- **Kartu agent menggantikan tabel**: mengubah struktur yang dipakai test regresi `@tahap-4` tanpa nilai fungsional; tabel dipertahankan dengan gaya baru.

## Konsekuensi
- Tidak ada migrasi, endpoint, izin, atau feature flag baru (perubahan presentasi, bukan fitur — §10.4 tidak berlaku).
- Bukti: E2E G1–G4 (`@tahap-1` … `@tahap-4`) lulus terhadap antarmuka baru — **simulasi** (mock Graph, bukan Meta). Lihat laporan PR.
- Pekerjaan lanjutan yang **tidak** termasuk ADR ini: teks status modul di Beranda masih menulis kondisi Tahap 1 (perlu diperbarui terpisah dengan bukti, bukan bagian perubahan tampilan).
