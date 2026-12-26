/**
 * Data SINTETIS bersama Golden E2E G4 (G4I-11; tests/e2e/golden-g4-ai.spec.ts): konfigurasi agent seed dan dua teks gerbang nama+kota (D-48). Dipisah dari spec agar dapat dikunci tes unit
 * (tests/unit/tahap4-g4i-11-e2e-helpers.test.ts) tanpa Playwright/DB: agent seed HARUS lolos `publishChecks` (syarat terbit di produk) — termasuk `gerbangTeksProblem` — sehingga agent yang diuji
 * adalah agent yang MUNGKIN ada di produk (temuan 3a-02: versi seed sebelumnya tanpa kedua teks gerbang tidak dapat diterbitkan lewat produk).
 *
 * Kedua teks gerbang memakai bunyi yang sama dengan yang diisi lewat UI pada g4-agents.spec.ts (sudah melewati penerbitan di produk). Data = karangan "CONTOH".
 */
export const GATE_KE1 = "Selamat datang di Trilogika Edutama (CONTOH). Boleh tahu dengan Bapak/Ibu siapa dan dari kota mana?";
export const GATE_KE2 = "Mohon maaf, agar informasinya tepat kami perlu berkenalan dulu. Boleh tahu dengan Bapak/Ibu siapa dan dari kota apa?";

/**
 * Konfigurasi versi agent (skema `agent-v1`): eskalasi `minta_manusia` → tim `mintaManusia`, selebihnya → tim `bawaan`. Batas gaya 2 kalimat × 15 kata × 1 pertanyaan; sapaan Bapak/Ibu;
 * emoji terbatas. Kedua teks gerbang terisi (gerbang D-48 AKTIF untuk agent ini).
 */
export function agentConfig(tim: { bawaan: string; mintaManusia: string }) {
  return {
    skema: "agent-v1", peran: "Admisi (CONTOH)", identitas: "Agen CONTOH", bahasa: "Bahasa Indonesia", nada: "Resmi dan ramah", sapaan: "Bapak/Ibu", emoji: { mode: "terbatas", diizinkan: ["😊", "🙏"] },
    batasGaya: { maksKalimat: 2, maksKataPerKalimat: 15, maksPertanyaan: 1 }, instruksi: "Jawab hanya dari sumber yang diizinkan.",
    teksTanyaNamaKota: GATE_KE1, teksTanyaNamaKotaUlang: GATE_KE2,
    eskalasi: [{ alasan: "default", timId: tim.bawaan }, { alasan: "minta_manusia", timId: tim.mintaManusia }],
  };
}
