/**
 * Redaksi "keadaan fitur selama feature flag-nya mati" untuk penanda "Fitur belum menyala" di UI peran/izin (G5-06; S-6 temuan peninjau PR B2). Murni (tanpa React, tanpa database) supaya diuji
 * unit tanpa render dan boleh diimpor komponen klien.
 *
 * SATU redaksi PER FITUR, ditulis menurut PERMUKAAN NYATA fiturnya saat flag mati (dibaca dari kode; jangan menyamakan fitur satu dengan fitur lain, dan jangan menjanjikan permukaan yang tidak ada):
 *  • labels_pipelines (Tahap 5): API menjawab 404; halaman label/pipeline/laporan menampilkan keterangan "Fitur ini mati" (bukan 404); chip dan filter label di inbox kosong (200). Kalimat ini DIPERTAHANKAN
 *    persis seperti sebelum Tahap 6 (dikunci tests/integration/tahap5-g5-06-izin-fitur-belum-menyala.test.ts bagian (d)).
 *  • template_whatsapp (Tahap 6 PR A; ADR-0045): API menjawab 404 FEATURE_DISABLED; panel Template di halaman Channel dan tab Template di komposer inbox hanya menampilkan "Belum tersedia". TIDAK ada
 *    chip/filter yang kosong, jadi frasa "inbox kosong" salah untuk fitur ini.
 *  • follow_up (Tahap 6 PR B2; ADR-0048): API menjawab 404 FEATURE_DISABLED; halaman /follow-up hanya menampilkan "Fitur ini mati" + "Belum tersedia" (tanpa komponen pengaturan); panel follow-up di detail
 *    percakapan dan chip filter follow-up di inbox hanya menampilkan "Belum tersedia"; jadwal aktif dibatalkan dan tidak ada langkah yang dikirim (runner).
 * Fitur yang belum punya redaksi sendiri (kunci tak dikenal) memakai redaksi generik yang aman: hanya klaim yang berlaku untuk SETIAP fitur berflag (API-nya menjawab 404).
 *
 * Kunci kamus = key feature flag, yang datang dari SERVER (`PermMeta.feature` dari `roles-permissions/feature-state.ts`). Modul ini TIDAK membaca atau menebak keadaan flag (itu tetap `featureEnabled` dari
 * server; lihat `featureOff` di `grant-initial.ts`) dan tidak mengimpor modul server; kunci di sini hanya label tampilan. Tes (tests/unit/tahap6-izin-fitur-redaksi-units.test.ts) memastikan setiap fitur yang dipakai
 * izin di registri punya redaksi di sini dan setiap kunci di sini adalah flag yang terdaftar.
 */
export const FEATURE_OFF_STATE: Readonly<Record<string, string>> = {
  labels_pipelines: 'API fiturnya menjawab 404, halaman fiturnya menampilkan "Fitur ini mati", dan tampilan terkait di inbox kosong',
  template_whatsapp: 'API fiturnya menjawab 404, serta panel Template di halaman Channel dan tab Template di komposer inbox hanya menampilkan "Belum tersedia", sehingga template tidak dapat disinkronkan atau dikirim',
  follow_up: 'API fiturnya menjawab 404, halaman Follow-up otomatis hanya menampilkan "Fitur ini mati" dan "Belum tersedia", serta panel follow-up di percakapan dan filter follow-up di inbox hanya menampilkan "Belum tersedia", sehingga tidak ada follow-up yang dijadwalkan atau dikirim',
};

/** Redaksi aman untuk fitur berflag yang belum punya kalimat sendiri: hanya yang pasti benar (API fitur berflag menjawab 404 selama flag mati); tidak menyebut permukaan tertentu. */
export const FEATURE_OFF_STATE_GENERIC = "API fiturnya menjawab 404; tampilan terkait belum tersedia";

/** Redaksi keadaan fitur selama flag mati untuk satu fitur. Pencarian hanya pada kunci milik sendiri (kunci seperti `constructor`/`__proto__` jatuh ke redaksi generik, bukan ke prototipe objek). */
export function featureOffState(feature?: string): string {
  return feature !== undefined && Object.prototype.hasOwnProperty.call(FEATURE_OFF_STATE, feature) ? FEATURE_OFF_STATE[feature]! : FEATURE_OFF_STATE_GENERIC;
}
