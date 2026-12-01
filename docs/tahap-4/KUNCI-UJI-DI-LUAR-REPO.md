# Kunci jawaban set uji AI disimpan di luar repository (D-33)

Diputuskan pemilik 29 Nov 2026 (audit A-1): kunci jawaban set uji AI **tidak boleh** ada di repository yang dibaca developer atau harness.

- **Dipindahkan dari repository (29 Nov 2026)** ke arsip yang dipegang pemilik: `set-uji-ai-chelsea.csv/.xlsx` (kunci v0.4), dua berkas penilaian `hasil-uji/*.xlsx`, dan tiga berkas `penilaian-*.md` (memuat alasan penilaian yang membocorkan kunci).
- **Di repository tetap ada:** lembar uji buta (`lembar-uji-buta-chelsea.xlsx`, hanya soal) dan register ringkas (`hasil-uji-model.md`, hanya metrik).
- **Riwayat Git masih memuat versi lama** (larangan menulis ulang riwayat, AGENTS §2). Karena itu kunci v0.4 dianggap **terpapar**: set uji v0.5 untuk keputusan D-21 memakai soal baru atau varian, disusun auditor di luar repository dan diselaraskan ke kartu 29 Nov (J8-13).
- Integritas arsip (SHA-256):
```
0231f2961aa2c7fb9fc86bd3f790d352142588c6222b59da849338be857c0a38  penilaian-gpt6luna-low-buta-2026-11-26.md
9a9823de5732b60a3de745472f7e48991511b23cd3931dd52c028437f9f2275c  penilaian-gpt6luna-low-buta-2026-11-26.xlsx
15504e2f336b3c876313d7b48b17d49f4546adf1b3da5a1cb7e9e6cd0af4e1ab  penilaian-haiku55-low-2026-11-26.md
a6ffe96327051384f1be40116af92bb994aa3946a25a812f14a21e8bd34a3fe1  penilaian-haiku55-low-buta-2026-11-26.md
bc7836d122b525309c4bbedfbe93a6237ad7d692b5f97e0d9a3c68b61660f7fe  penilaian-haiku55-low-buta-2026-11-26.xlsx
3d2283d27aebaf1f46222a62b703d51688c2bd020d6517f33b55704df33f68f5  set-uji-ai-chelsea.csv
517a251e524e53b78bf4a8cc09a84cc923f360a5f498fc3ece278e11da4b38a7  set-uji-ai-chelsea.xlsx
```
