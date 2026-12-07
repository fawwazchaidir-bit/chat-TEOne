# ADR-0030 — Alamat kantor resmi disisipkan kode, bukan ditulis model

- **Status:** Diterima untuk implementasi (4 Des 2026); menunggu audit independen sebelum merge.
- **Pemicu:** keputusan pemilik 4 Des 2026: alamat kantor **boleh dibagikan** ke pelanggan oleh agent (Chelsea). Spec sumber (`docs/tahap-4/data-j0-08/agent-spec.md`) memuat alamat.
- **Mengubah kontrak yang dibekukan:** tidak ada. Tahap 4 belum diterima; kontrak #1–#7 tidak disentuh. Ini perluasan pipeline jawab (ADR-0022/0023), bukan pelonggaran penjaga.
- **Asumsi/keputusan:** keputusan pemilik di atas (belum tercatat di `docs/decisions.md`; **tindakan pemilik/auditor: catat sebagai D-xx**).

## 1. Konteks
Tiga lapis sebelumnya menolak alamat dalam jawaban model: aturan 2 prompt sistem, penyamaran `[ALAMAT]` (`privacy.ts`), dan penjaga keluaran `data_pribadi` (`ai-output.ts`, juga atas brief). Mengisinya di knowledge atau instruksi tidak membuat agent dapat menyebutnya.

## 2. Keputusan
1. Bidang baru **`alamatKantor`** (teks ≤ 300 karakter) pada `agentConfigV1`. Opsional, bawaan kosong. **Tanpa migrasi** (konfigurasi adalah JSON; versi lama terbaca dengan nilai kosong). Tidak boleh memuat URL, email, nominal Rp, atau baris baru (divalidasi skema).
2. Model **tidak pernah menerima maupun menulis** alamat. Bila bidang terisi, prompt menambah opsi `sertakan_alamat` pada format keluaran; model hanya memilihnya. **KODE** menambahkan baris `Alamat kantor: <alamat>` persis dari konfigurasi, memakai pola yang sama dengan tautan pendaftaran (`ai-decide.ts`).
3. Bidang kosong ⇒ prompt tidak menawarkan opsi; bila model tetap memilihnya ⇒ jawaban **ditahan** (`alamat:belum_diatur`) dan dieskalasi seperti penahanan lain. Jika ragu atau gagal: tidak kirim.
4. **Penjaga tidak dilonggarkan.** Alamat yang ditulis model sendiri tetap ditolak `data_pribadi`; aturan 2 prompt tetap melarang model menulis alamat. Pesan akhir tetap diperiksa `guardFinal` (URL/nominal).
5. Alamat kantor adalah data **lembaga** (bukan data pelanggan), disimpan di konfigurasi agent berversi sehingga perubahannya tercatat per versi terbit.
6. Tanpa feature flag baru: berada di balik `ai_agents`/`ai_answers` yang default-nya mati.

## 3. Pengujian
`tests/integration/tahap4-alamat-kantor.test.ts` (6 test, `@tahap-4`; **terbukti simulasi**): alamat tersisip persis; alamat tidak ada di permintaan ke model; tanpa konfigurasi ⇒ ditahan; alamat tulisan model tetap ditolak; tanpa pilihan tidak ditambahkan; skema menolak URL/email/Rp/baris baru. Mutan "penyisipan dihapus" tertangkap.

## 4. Batas jujur
- Kode tidak dapat membuktikan bahwa pelanggan memang menanyakan alamat; itu dinilai model dan diukur di set uji (butir 14), seperti pilihan tautan.
- Satu alamat per agent. Alamat per channel/cabang: di luar lingkup.
- Alamat dikirim dalam teks biasa; tidak ada tautan peta (model/kode tidak menulis URL).
