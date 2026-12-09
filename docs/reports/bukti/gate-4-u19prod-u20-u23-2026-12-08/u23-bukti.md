# Bukti U23 (D-44 · ADR-0030 · R52-10): staging, 8 Des 2026
Dicatat sesi pemeriksa (Claude Code) pada hari uji. Nomor hanya 4 digit terakhir. Penilaian lulus/gagal = auditor.

## Kondisi awal (15:03 WIB)
- q4 SEBELUM: `q4-u23-sebelum-20261208T080301Z.txt`
  - hash internal 7edd5eb918886247f5dade6dada9f892cbefad542e58f05ae2a47f73b86536db
  - hash berkas   5bd3598a39e9314446e1c6eee138579cf95044d29b103f4d57079ccd94a396df
- Prasyarat:
  - Chelsea **versi terbit = 2** (q4 `agent Chelsea … versi_terbit=2 draft=false`).
  - Kolom `alamatKantor` versi terbit 2 (dibaca dari `ai_agent_versions`, 15:03) = **"Grha Trilogika, Jl. Ontoseno 47 Jambon 01/21, Trihanggo, Gamping, Sleman, DI Yogyakarta"** (alamat kantor badan usaha, bukan data pribadi).
  - Image `staging-ee9c78b` memuat PR #52 (riwayat `main`).
- Percakapan …4062: AI **aktif** v24, batas aktivasi 11:47:48. AI tidak perlu dinyalakan ulang. Kill switch menyala = 0; `AI_REPLY_DELAY_MS=30000`.
- Catatan: …4062 menerima 1 balasan AI pukul 14:48 (U19-prod). Batas 20/jam tidak terpengaruh.

## Langkah
| Jam WIB | Kejadian | Catatan |
|---|---|---|
| 15:07:31 | Pelanggan: "Alamat kantornya dimana?" → job ai_reply v24, run_after 15:08:01 (+30 dtk) | |
| 15:09:01 | ai_run jawab ok (openai/gpt-6-luna, 10.592/204 token, USD 0,001426, 2.798 ms) | Job mulai diproses ±57 dtk setelah run_after (dicatat: jeda tick worker) |
| 15:09:04.703 (+93 dtk) | AI (diterima), audit `ai_reply.committed` validasi **lolos**: "Bapak/Ibu, informasi alamat kantor akan kami sertakan. Boleh tahu nama dan kota asal Bapak/Ibu? ⏎ Alamat kantor: Grha Trilogika, Jl. Ontoseno 47 Jambon 01/21, Trihanggo, Gamping, Sleman, DI Yogyakarta" | Job selesai 15:09:05, 1 pesan keluar |

## Kondisi akhir (15:10 WIB)
- q4 SESUDAH: `q4-u23-sesudah-20261208T081027Z.txt`
  - hash internal e5269c7562db058939f8b6ef1774338d2f5e96f0291ab1f7145b392f76d5e431
  - hash berkas   3a518a3e967e7a3e012f63dd31a5b6ce76465dde0dd7b48d07de83834d184dcd
- Selisih q4: `ai_run jawab` n 23→**24** (+1); biaya +USD 0,001426; `job ai_reply selesai` +1; tidak ada eskalasi baru; …4062 tetap AI aktif v24.

## Kriteria (catatan pemeriksa, BUKAN penilaian lulus)
| # | Kriteria rencana | Teramati |
|---|---|---|
| 1 | Tepat 1 jawaban AI | Ya: 1 pesan keluar AI (menurut server; tampilan HP menunggu pernyataan pemilik) |
| 2 | Baris `Alamat kantor: …` **persis sama** dengan `alamatKantor` versi terbit | **Ya**: dibandingkan oleh SQL (`split_part(body, '\nAlamat kantor: ', 2) = config->>'alamatKantor'` → **true**); tepat 1 baris alamat |
| 3 | Tidak ada alamat/lokasi lain tulisan model | Ya: teks model = "Bapak/Ibu, informasi alamat kantor akan kami sertakan. Boleh tahu nama dan kota asal Bapak/Ibu?" tanpa alamat/lokasi |
| 4 | `ai_run jawab` +1 (maks +2) | Ya: +1 |
| 5 | Tetap AI aktif, 0 duplikat di HP, kriteria lintas 2a (teks model) | AI aktif ✓; teks model 2 kalimat (7 dan 9 kata), 1 pertanyaan, 0 janji waktu, sapaan "Bapak/Ibu" (nama belum disebut di …4062) ✓; 0 duplikat di HP: **menunggu pernyataan pemilik** |
| — | Variasi kolom kosong (OPSIONAL, lewat Simulator) | Tidak dijalankan |

Catatan mutu (bukan kriteria): frasa "informasi alamat kantor akan kami sertakan" kurang wajar karena alamat sudah disertakan di pesan yang sama. Lihat U19P-01.

## Pernyataan pemilik (8 Des, ±15:12 WIB, disalin dari percakapan sesi)
"berapa balasan yang masuk di HP …4062 untuk U23? hanya 1 saja"
- Kriteria 1 dan 5 (0 duplikat di HP): **1 balasan di HP**, menurut pernyataan pemilik. Tangkapan layar HP belum dilampirkan.
