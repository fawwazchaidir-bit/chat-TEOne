# Bukti: pembaruan staging ke `cbade3d` + terbit Kartu Program & Jadwal Aktif (data J0-08)

> Pelaksana: pemilik proyek (Super Admin) sebagai operator tunggal, dipandu sesi AI (bukan auditor). Bukti teks/angka saja; tanpa rahasia, tanpa data pelanggan. Penilaian = auditor.
> **Hasil:** staging berjalan di `cbade3d`; **11 Kartu Program terbit**; **13 baris Jadwal Aktif terbit** (11 terbuka efektif, 2 belum ada jadwal). Agent Chelsea dan knowledge Informasi Bisnis tetap **draft** (di luar lingkup langkah ini).

## 1. Pembaruan staging
| Item | Nilai |
|---|---|
| Versi sebelumnya | `teone-app/tools:staging-1d63982` (folder `~/teone-build-1d63982`, dipertahankan untuk rollback) |
| Backup sebelum migrasi | `backup-rotate.sh` **kode 0**, `offsite=ok`, stamp `20261201T214646Z` (`teone_staging-20261201T214646Z.dump.gpg`) |
| Sumber build | `git worktree` `~/teone-build-cbade3d` pada `cbade3d` (= `main`, merge PR #30) |
| Provenance | commit `cbade3deb480244b1091ffde2dd7a422bc1c3cd0` (bersih, tanpa `-dirty`); `teone-app:staging-cbade3d` id `sha256:b490c2b6…`; `teone-tools:staging-cbade3d` id `sha256:883f94f8…`; label revision keduanya = commit |
| Konfigurasi compose | `-p deploy`, `TEONE_TAG=staging-cbade3d`, `SITE_ADDRESS=staging-chat.trilogikaedutama.id` (diperiksa via `config`) |
| Migrasi | `db:migrate` → `drizzle.__drizzle_migrations` = **14**; tabel `program_cards`, `program_batches`, `ai_agents`, `ai_runs` ada |
| Kontainer | `up -d` pertama **tidak** membuat ulang app/worker (tetap image lama); diperbaiki dengan `--force-recreate app worker` → app & worker `staging-cbade3d`, label revision `cbade3de…` |
| Health | `GET /api/health` → `{"status":"ok"}` |
| Provider AI | bawaan `mock` (tidak ada variabel rahasia baru; tidak ada panggilan OpenRouter) |

## 2. Flag
`ai_agents` dinyalakan Super Admin (UI) untuk membuka menu Kartu Program/Jadwal Aktif. `ai_simulation` tetap mati. Agent **tidak** ditempatkan di channel mana pun.

## 3. Impor J0-08 (`db:import:j0-08`, folder di-mount read-only karena `docs/` tidak masuk image)
**Dry-run:** 11 kartu `OK [kartu_baru]`, `jadwal-aktif.csv` diterima 13 / ditolak 0, agent Chelsea & knowledge Informasi Bisnis `akan_diproses`, 0 galat.

| Peringatan dry-run | Kartu | Penilaian |
|---|---|---|
| `[ISI]` 2–3× | CHEF, DPW, HR, KOP, KPK, SE, TOT | Diperiksa terhadap isi: semuanya **aturan** ("jika link berisi [ISI] → eskalasi" / "baris [ISI] dihapus dari brief"), bukan data kosong |
| Kerangka + 9× `[ISI]` | PHACCP, KPW | Fakta belum lengkap → AI wajib eskalasi. **Keputusan pemilik 1 Des: terbitkan (opsi A)** |
| Janji waktu "maksimal 2 jam kerja" | B2B v2.0 | Bertentangan dengan J8-01 A; penjaga C17 belum ada di kode. **Keputusan pemilik 1 Des: ganti** → kartu B2B **v2.1** (commit `afb8054`): kalimat baku eskalasi tanpa janji waktu; "Tidak ada janji waktu ke pelanggan (D-15 opsi A)". Diimpor ulang via UI → `draft_diperbarui`, peringatan janji waktu hilang |

**Apply:** "Diterapkan (semua berstatus DRAFT)."

## 4. Terbit (UI, Super Admin) — hasil kueri
```
kartu B2B v1 terbit sumber=2.1
kartu CHEF v1 terbit sumber=4.0
kartu DPW v1 terbit sumber=2.0
kartu HACCP v1 terbit sumber=2.0
kartu HR v1 terbit sumber=2.0
kartu KOP v1 terbit sumber=2.0
kartu KPK v1 terbit sumber=2.1
kartu KPW v1 terbit sumber=1.1
kartu PHACCP v1 terbit sumber=1.0
kartu SE v1 terbit sumber=2.0
kartu TOT v1 terbit sumber=4.0
jadwal terbit belum_ada_jadwal|2
jadwal terbit buka|11
jadwal_terbuka_efektif|11
```
Semua baris jadwal `is_sample=false` (bukan CONTOH). Terbuka efektif dihitung per 1 Des 2026 (cut-off seluruhnya Desember 2026).

## 5. Batas dan tindak lanjut
- Jadwal terbuka efektif akan **berkurang otomatis** saat cut-off Desember lewat; uji AI setelah tanggal cut-off akan mendapati batch tutup → WAITLIST. Jadwalkan uji pemilihan model sebelum cut-off, atau perbarui Jadwal Aktif.
- PHACCP dan KPW terbit sebagai **kerangka**: pertanyaan detail kedua program akan dieskalasi sampai `[ISI]` dilengkapi.
- Penjaga keluaran **C17** (blokir janji waktu di balasan AI, J8-11) belum ada di kode — kartu B2B v2.1 menghilangkan sumbernya di data, bukan menggantikan penjaga.
- Agent Chelsea (CONTOH) dan knowledge Informasi Bisnis masih **draft**; uji AI memerlukan langkah terpisah (lihat `docs/tahap-4/runbook-openrouter.md`).
- Nomor Admisi (…196319), Hotline (…246319), dan aplikasi Meta Halo AI tidak disentuh dalam langkah ini.

## 6. OpenRouter tersambung (probe nyata) — 1 Des 2026
| Item | Nilai |
|---|---|
| Egress VPS | `GET https://openrouter.ai/api/v1/models` → HTTP 200 |
| Rahasia | `AI_PROVIDER=openrouter`, `OPENROUTER_API_KEY` terisi (panjang 73; nilai tidak pernah ditampilkan/dibagikan) di `/etc/teone/staging.env`; app & worker dibuat ulang (`--force-recreate`), health `ok` |
| Akun OpenRouter (dinyatakan pemilik) | batas kredit USD 20 aktif; training/logging data mati |
| Probe `npm run ai:probe` | lingkungan staging · endpoint **OPENROUTER ASLI** · `data_collection: deny` · model diminta & menjawab `openai/gpt-6-luna` (penyedia OpenAI) · latensi 1.554 ms · token 14+5=19 · biaya USD 0.000004 · `ai_runs` `ce3bee2b…` |
| Status | Adapter provider **terbukti nyata**. Catatan: model bawaan di kode = `anthropic/claude-haiku-5-5`; staging memakai `AI_DEFAULT_MODEL=openai/gpt-6-luna` dari berkas rahasia (perlu dikonfirmasi pemilik sebagai pilihan sementara, bukan keputusan model D-09/D-21) |

## 7. Knowledge dan agent Chelsea terbit — 1–2 Des 2026
Pemilik menyatakan `AI_DEFAULT_MODEL=openai/gpt-6-luna` adalah **pilihan pemilik** (sementara untuk staging; pemilihan model final tetap lewat uji D-21).

Langkah UI (Super Admin): knowledge **Informasi Bisnis** diterbitkan; agent **Chelsea** diisi dengan `docs/tahap-4/data-j0-08/chelsea-form-agent-v1.md` (Agent Spec pemilik tanpa janji waktu, `/escalate`, dan follow-up — J8-01 A, J8-03, J8-04, J8-11; lolos pemeriksaan D-10 `identityDenialProblems` = 0 temuan), 12 sumber dipilih, lalu diterbitkan. **Tidak** ditempatkan di channel.

```
agent Chelsea status=aktif contoh=true | v1 terbit skema=agent-v1 model=(bawaan) instruksi_karakter=9211 janji_jam_kerja=false eskalasi=3
sumber_kartu_dipilih|11
sumber_knowledge_dipilih|1
kartu_mengizinkan_chelsea|11
penempatan_aktif_chelsea|0
knowledge Informasi Bisnis status=aktif | v1 terbit
```
Panjang instruksi (9.211 karakter) sama persis dengan blok instruksi di berkas isian → disalin utuh. Akses dua arah lengkap (11 kartu dipilih agent + 11 kartu mengizinkan agent; 1 knowledge).

**Catatan:** agent bertanda `contoh=true` (berasal dari impor J0-08 yang menandai agent sebagai CONTOH). Untuk staging tidak menghalangi; sebelum production perlu agent non-CONTOH (keputusan/penanganan terpisah).

## 8. Posisi akhir
| Komponen | Status (AGENTS §4) |
|---|---|
| Kartu Program (11) & Jadwal Aktif (13) terbit di staging | **Terbukti nyata** (kueri DB) |
| Adapter OpenRouter | **Terbukti nyata** (probe, `ai_runs` tercatat) |
| Agent Chelsea v1 terbit + sumber dua arah | **Terbukti nyata** (kueri DB); belum menjawab siapa pun |
| Pipeline jawab, penjaga keluaran (C01/C02/C17), eskalasi sebagai tindakan, harness uji D-21 | **Belum dibuat** (butir 10 / Minggu 3) — prasyarat uji pemilihan model |
