# Hasil `npm run ai:probe` di staging — untuk verifikasi ulang M2-7-A dan F-5

> **Untuk auditor.** Ditulis 2 Des 2026 oleh sesi pemandu operator (bukan pembangun, bukan auditor). Isi = keluaran nyata probe yang dijalankan **operator/pemilik** di VPS staging, ditambah pembacaan kode `cbade3d` untuk menjelaskan arti tiap baris keluaran. Penilaian status M2-7-A dan F-5 = **auditor**.
> Probe sebelumnya (1 Des, Haiku 5.5 dan GPT-6 Luna) dicatat auditor di `docs/gates/uji-sambung-openrouter-2026-12-01.md` (PR #32); dokumen ini mencatat probe ketiga (2 Des 06.13 WIB, kunci yang dimasukkan operator pada sesi ini).
> Prasyarat lain dari "Syarat D-40 sebelum butir 10" (`docs/gates/audit-pr23-28-2026-12-01.md`): butir 3 *"Hasil `ai:probe` di staging tercatat (menentukan F-5)"* — **dokumen ini**.

## 1. Kondisi saat probe
| Item | Nilai | Sumber |
|---|---|---|
| Kode berjalan | `cbade3d` (= `main`, termasuk ADR-0021/F-1b `a6c68d3`); image `teone-tools:staging-cbade3d`, label revision `cbade3deb480244b1091ffde2dd7a422bc1c3cd0` | provenance `build-staging-image.sh` |
| Lingkungan | staging, `staging-chat.trilogikaedutama.id`, health `ok` | probe + `/api/health` |
| Egress | `GET https://openrouter.ai/api/v1/models` → **HTTP 200** dari VPS | operator |
| Rahasia | `AI_PROVIDER=openrouter`; `OPENROUTER_API_KEY` terisi (panjang 73) di `/etc/teone/staging.env`; nilai **tidak pernah** ditampilkan, dikirim ke chat, atau masuk repository | operator (`awk length`) |
| Model | `AI_DEFAULT_MODEL=openai/gpt-6-luna` — **pilihan pemilik** untuk staging (bawaan kode: `anthropic/claude-haiku-5-5`) | pemilik |
| Akun OpenRouter | batas kredit **USD 20** aktif; pemakaian data untuk **training/logging mati**; penguncian penyedia tidak dipakai | dinyatakan pemilik (tidak diverifikasi oleh sesi ini) |
| Perintah | `docker compose -p deploy … run --rm tools npm run ai:probe` | operator |

## 2. Keluaran probe (utuh, tanpa rahasia)
```
Lingkungan: staging · provider: openrouter · endpoint: OPENROUTER ASLI · model diminta: openai/gpt-6-luna
Kunci API penyedia: terisi · host: openrouter.ai · data_collection: deny
ai_runs: ce3bee2b-f200-4e53-98a2-9a3a3ff504bc
✔ BERHASIL — model yang menjawab: openai/gpt-6-luna · penyedia: OpenAI · latensi 1554 ms
  token: prompt 14 · jawaban 5 · total 19 · biaya USD 0.000004
  Ini bukti NYATA bahwa kunci, model, dan format permintaan/respons dapat dipakai. Periksa juga pengaturan akun (data pelatihan/logging mati, batas kredit).
```

## 3. Arti keluaran terhadap kode adapter (`src/modules/ai-agents/provider/openrouter.ts`, `scripts/ai-probe.ts`)
| Hal yang diragukan di M2-7-A | Perilaku kode | Bukti dari probe | Kesimpulan |
|---|---|---|---|
| Endpoint & format chat completions | POST ke host resmi; `messages`, `max_tokens` | `✔ BERHASIL`, endpoint `OPENROUTER ASLI` | **Terverifikasi nyata** |
| `usage: { include: true }` di permintaan | dikirim selalu (baris 83) | tidak ditolak (bukan `permintaan_ditolak`) | **Diterima** penyedia |
| `provider: { data_collection: "deny" }` di permintaan | dikirim bila `dataCollection=deny` (baris 86); probe mencetak `data_collection: deny` | tidak ditolak | **Diterima** penyedia. *Bahwa OpenRouter benar-benar menegakkan preferensi ini tidak dapat dibuktikan dari respons* |
| ID model berformat `vendor/model` | `MODEL_ID_RE` | `openai/gpt-6-luna` diterima dan dijawab model yang sama | **Terverifikasi** untuk ID ini |
| Field respons `model` | `servedModel = str(b.model)` | `openai/gpt-6-luna` (bukan "(tidak dilaporkan)") | **Ada** |
| Field respons `provider` | `servedProvider = str(b.provider)` | `OpenAI` (bukan "(tidak dilaporkan)") | **Ada, berupa string** |
| `usage.prompt_tokens/completion_tokens/total_tokens` | `nonNegInt(...)` | 14 / 5 / 19 (bukan "?") | **Ada, bilangan bulat** |
| **`usage.cost`** | `costUsd = nonNegNum(u?.cost)`; probe mencetak `belum diketahui (penyedia tidak melaporkan)` bila `null`, selain itu `toFixed(6)` | **`biaya USD 0.000004`** | **`usage.cost` DILAPORKAN sebagai angka** — ditafsirkan USD (kredit OpenRouter berdenominasi USD; ASUMSI, lihat §5) |
| Pencatatan `ai_runs` | dicatat dulu baru memanggil | baris `ce3bee2b-…` | Tercatat (`purpose=probe`) |

## 4. Dampak ke F-5 (perkiraan USD 0,05 per panggilan yang biayanya tidak diketahui)
- Kekhawatiran F-5: *bila OpenRouter tidak mengisi `usage.cost`, setiap panggilan dihitung USD 0,05 → AI berhenti setelah ±400 balasan/bulan.*
- Probe menunjukkan **`usage.cost` diisi** untuk panggilan sukses. Maka perkiraan 0,05 **hanya** berlaku untuk panggilan yang biayanya memang tidak diketahui (galat setelah permintaan terkirim, timeout, baris `berjalan` yang mati), bukan untuk lalu lintas normal. Skenario "berhenti setelah ±400 balasan" **tidak terjadi** pada jalur sukses.
- Gambaran besaran (indikatif, **bukan** perkiraan harga): 19 token → USD 0,000004. Harga input dan output berbeda dan prompt agent Chelsea jauh lebih panjang (instruksi ±9.200 karakter + kartu + jadwal), jadi biaya per balasan harus diukur dari `ai_runs` pada uji D-21, bukan diekstrapolasi dari probe ini. Yang dapat dikatakan: nilai 0,05 jauh di atas biaya probe dan bersifat konservatif untuk kasus tak diketahui.
- **Usulan untuk auditor:** F-5 dapat dinilai **tertutup untuk jalur sukses**; nilai `AI_UNKNOWN_RUN_COST_USD=0.05` tetap sebagai pengaman (ASUMSI) dan ditinjau ulang memakai data `ai_runs` nyata setelah uji D-21.

## 5. Yang BELUM terbukti (M2-7-A tetap terbuka sebagian)
| Hal | Status | Cara menutup |
|---|---|---|
| Respons **402** / kredit habis → kategori `kredit_habis` (penjaga biaya butir 8 bergantung padanya) | **Belum diuji nyata** (hanya simulasi) | Tidak dipicu sengaja (memerlukan kredit habis); verifikasi lewat dokumentasi resmi atau saat terjadi |
| Bentuk badan galat (401 kunci salah, 400 model tidak dikenal, 429 rate limit, 5xx) | **Belum diuji nyata** | Opsional: probe dengan ID model fiktif → harapkan `permintaan_ditolak` (biaya nol) — hanya bila auditor memintanya |
| Field respons `id` (`request_ref`) | **Terverifikasi** (kueri §6: `ada_request_ref=true`) | — |
| Nilai `cost_usd` | **Terverifikasi** tersimpan 0.000004 (skala kolom 6 desimal = presisi maksimum) | — |
| Satuan `usage.cost` = USD | **ASUMSI** (kredit OpenRouter berdenominasi USD) | Cocokkan dengan pemakaian di dashboard OpenRouter |
| Keberlakuan untuk penyedia/model lain | **Sebagian terverifikasi.** *Koreksi 2 Des (catatan auditor PR #32):* probe 1 Des `038e4505-…` (`anthropic/claude-haiku-5-5` → dijawab `anthropic/claude-haiku-5.5`, penyedia Claude Platform on AWS, biaya dilaporkan) juga berhasil — lihat `docs/gates/uji-sambung-openrouter-2026-12-01.md`. Probe dokumen ini (`ce3bee2b-…`) adalah probe **ketiga**. Kandidat model lain belum diuji | Probe per kandidat model sebelum/saat uji D-21 |
| Penegakan `data_collection: deny` oleh OpenRouter | **Tidak dapat dibuktikan** dari respons | Pengaturan akun (dinyatakan pemilik) + dokumentasi resmi |

**Usulan status M2-7-A:** *Tertutup sebagian* — format permintaan dan respons **sukses** terverifikasi nyata (termasuk `usage.cost`, `provider`, `model`, token); jalur **galat** (terutama 402) tetap terbuka.

## 6. Kueri baca-saja untuk melengkapi (dijalankan operator di VPS; aman dibagikan — tanpa kunci, tanpa isi prompt)
```bash
sudo docker exec deploy-db-1 psql -U postgres -d teone_staging -At -F '|' -c "select created_at, finished_at, purpose, environment, provider, requested_model, served_model, served_provider, status, coalesce(error_category,'-'), http_status, prompt_tokens, completion_tokens, total_tokens, cost_usd, latency_ms, (request_ref is not null) as ada_request_ref from ai_runs where id='ce3bee2b-f200-4e53-98a2-9a3a3ff504bc'"
```
Harapan: `status` selesai/berhasil, `http_status=200`, `cost_usd` bukan NULL (≈0.000004), `ada_request_ref=true`.

**Hasil (dijalankan operator 2 Des 2026):**
```
2026-12-01 23:13:39.275828+00|2026-12-01 23:13:40.878+00|probe|staging|openrouter|openai/gpt-6-luna|openai/gpt-6-luna|OpenAI|ok|-|200|14|5|19|0.000004|1554|t
```
| Kolom | Nilai | Arti |
|---|---|---|
| `created_at` → `finished_at` | 23:13:39.28 → 23:13:40.88 UTC (2 Des 06.13 WIB) | Baris dicatat **sebelum** memanggil, diselesaikan sesudahnya (ADR-0018) |
| `status` / `error_category` / `http_status` | `ok` / – / **200** | Sukses nyata |
| `served_provider` | `OpenAI` | Field respons `provider` ada |
| `cost_usd` | **0.000004** (bukan NULL) | `usage.cost` dilaporkan dan tersimpan. Kolom `numeric(12,6)` → presisi maksimum 6 desimal; nilai di bawah 0,000001 per panggilan akan tersimpan sebagai 0 (relevan hanya untuk panggilan sangat kecil; catatan untuk auditor, bukan galat) |
| `ada_request_ref` | **true** | Field respons `id` ada → `request_ref` terisi |

## 7. Larangan
Kunci API tidak muncul di dokumen, chat, log, atau repository. Probe = **satu** permintaan (maks. 16 token). Tidak ada pesan ke pelanggan; agent tidak ditempatkan di channel. Nomor Admisi/Hotline dan aplikasi Meta Halo AI tidak disentuh.
