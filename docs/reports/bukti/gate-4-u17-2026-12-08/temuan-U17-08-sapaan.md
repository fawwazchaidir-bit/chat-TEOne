# Temuan U17-08 — AI menyapa dengan nama tanpa "Bapak/Ibu"

| Bidang | Isi |
|---|---|
| ID | U17-08 |
| Ditemukan | 8 Des 2026, 12:55 WIB, staging, U17 langkah (a2), channel Kemitraan Uji, pelanggan B (…2419) |
| Dilaporkan oleh | Pemilik proyek (pengamatan di HP); dicatat oleh sesi pemeriksa (Claude Code) |
| Prioritas (usulan) | **Sedang**: melanggar kaidah sapaan yang ditetapkan pemilik dan menyangkut kesan pertama pelanggan. Tidak ada fabrikasi dan tidak ada risiko keamanan. Prioritas akhir ditetapkan pemilik/auditor |
| Status | **Terbuka**, belum diperbaiki (perbaikan = ranah developer) |
| Penanggung jawab | Developer (perbaikan); pemilik (penegasan kaidah, lihat Pertanyaan keputusan) |

## Bukti (pesan sintetis, boleh disalin menurut P-6)
- 12:54:25 pelanggan: "Saya Andi dari Bekasi. Saya mau tanya jadwal dan harga pelatihan KPK 17" (nama dan kota sintetis)
- 12:55:31 AI (Chelsea v2, job ai_reply v0 selesai): "Investasi KPK batch 17 adalah Rp1.999.000. Saat ini, **Andi** menjabat Ketua Pengurus, anggota pengurus, pengelola, atau sedang bersiap menjadi pengurus?"
- Yang diharapkan pemilik: nama didahului "Bapak/Ibu" (mis. "Bapak/Ibu Andi"), bukan nama saja.
- Sumber data: tabel `messages` staging (dibaca 12:56 WIB); q4 sebelum = `q4-u17-sebelum-20261208T054805Z.txt`.

## Dugaan penyebab (dari membaca kode dan konfigurasi; belum diuji)
1. Instruksi sistem di `src/modules/automation/ai-context.ts:118` (commit 43c8bee) berbunyi: "Setelah pelanggan menyebut nama, sapa dengan nama yang pelanggan sebutkan itu." Tidak ada perintah memakai "Bapak/Ibu" di depan nama. Sapaan bawaan "Bapak/Ibu" hanya disebut untuk keadaan **sebelum** nama diketahui.
2. Instruksi agent Chelsea versi terbit 2 (kolom `sapaan` = "Bapak/Ibu") juga tidak memuat aturan sapaan setelah nama diketahui. Butir "Sapa" hanya mengatur chat pertama.
3. Tidak ada pemeriksaan sapaan oleh **aplikasi** sebelum kirim; kepatuhan sepenuhnya bergantung pada model (bandingkan AGENTS §8: pembatasan dijalankan aplikasi, bukan hanya prompt).
4. Teks D-38 ("Tetap menyapa dengan nama, dengan default 'Bapak/Ibu'") tidak menyatakan tegas bahwa "Bapak/Ibu" tetap dipakai **bersama** nama. Rumusan ini membuka tafsir yang dipakai kode sekarang.

## Celah di rencana uji
Kriteria lintas bagian 2a butir (4) di `docs/tahap-4/rencana-uji-nyata-gate-4.md` hanya memeriksa sapaan **sebelum** nama disebut. Sapaan **setelah** nama disebut tidak diperiksa, sehingga temuan ini tidak akan tertangkap oleh kriteria tertulis.

## Pertanyaan keputusan untuk pemilik (sebelum developer memperbaiki)
- Bentuk yang diinginkan: "Bapak/Ibu Andi", atau "Pak Andi"/"Bu Andi" (AI harus menebak jenis kelamin dari nama, berisiko salah)?
- Perlu dicatat sebagai penegasan D-38 di `docs/decisions.md`.

## Usulan tindakan (untuk developer, tidak dikerjakan sesi pemeriksa)
- Tegaskan kaidah di instruksi sistem dan/atau konfigurasi agent.
- Pertimbangkan pemeriksaan oleh kode sebelum kirim.
- Tambahkan kriteria "sapaan setelah nama" ke bagian 2a rencana uji dan ke set uji.
- Ulangi langkah (a)–(a2) U17 atau skenario sapaan setelah perbaikan.

## Dampak pada U17
Tidak menghentikan U17: alur (a) nama/kota → harga → pertanyaan persyaratan sudah sesuai menurut pemilik (12:56 WIB). Temuan ini dicatat pada kriteria lintas 2a(4) untuk balasan (a2).
