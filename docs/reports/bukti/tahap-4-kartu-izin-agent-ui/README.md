# Bukti visual: kontrol "kartu mengizinkan agent" dan banner menyala ringkas di HP (ADR-0053)

**Terbukti simulasi.** Server produksi sungguhan + Chromium + PostgreSQL nyata; AI = penyedia tiruan lokal; tanpa Meta, tanpa provider AI, tanpa data pelanggan, tanpa data staging. Semua kartu dan agent berlabel **CONTOH**/E2E. **BELUM terbukti nyata di staging.** Gambar bukan perangkat fisik: HP = viewport 390x844 di Chromium.

Dibuat oleh `tests/e2e/g4z-kartu-izin-agent.spec.ts` (kartu) dan `tests/e2e/g4z-banner-ai-flag.spec.ts` (banner) bila variabel `E2E_SHOT_DIR` diisi (lebar lewat `E2E_SHOT_VIEWPORT`); tanpa variabel itu spek tidak mengambil gambar dan asersinya tidak berubah.

| Berkas | Isi |
|---|---|
| `kartu-<lebar>-daftar-kartu-nol-izin.png` | daftar kartu: kolom **Agent diizinkan** menandai kartu yang belum mengizinkan agent ("Belum mengizinkan agent mana pun, jadi tidak dipakai AI") |
| `kartu-<lebar>-daftar-kartu-1-agent.png` | sesudah satu kartu diizinkan: "1 agent"; kartu lain tetap bertanda |
| `kartu-<lebar>-detail-kartu-izin-tersimpan.png` | kelompok "Agent yang diizinkan memakai kartu ini" sesudah simpan: agent nonaktif berlabel, penjelasan dua arah, "Izin agent disimpan.", catatan penyimpan bersamaan |
| `kartu-<lebar>-detail-kartu-baca-saja.png` | pengguna tanpa izin "Terbitkan Kartu Program": centang nonaktif, tombol simpan diganti pesan |
| `banner-hp-<halaman>-menyala-tertutup.png` / `-terbuka.png` | banner keadaan menyala di HP: kalimat utama selalu terlihat; "Syarat selengkapnya" tertutup atau dibuka |

`<lebar>` = `komputer-1280` atau `hp-390`. Layar hanya menampilkan **syarat**; ia bukan bukti bahwa AI menjawab di sebuah chat (AGENTS.md §3.7).
