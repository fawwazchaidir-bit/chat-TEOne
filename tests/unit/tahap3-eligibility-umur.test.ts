/** @tahap-3 G3I-06 / ADR-0029 — batas umur pesan (10 menit, D-26) dinilai ULANG oleh fungsi murni kelayakan. Tanpa database/jaringan. */
import { describe, expect, it } from "vitest";
import { AUTOMATION_MAX_AGE_MS } from "@/modules/conversations-messages";
import { evaluateEligibility } from "@/modules/conversations-messages/eligibility";

const NOW = new Date("2026-06-01T10:00:00Z");
const at = (msBeforeNow: number) => new Date(NOW.getTime() - msBeforeNow);
const msg = (providerTs: Date | null) => ({ source: "pelanggan", direction: "masuk", isHistory: false, providerTs });
const ev = (providerTs: Date | null, o: { aiBoundaryAt?: Date | null; now?: Date } = {}) =>
  evaluateEligibility({ aiStatus: "aktif", aiBoundaryAt: o.aiBoundaryAt ?? null, message: msg(providerTs), now: o.now ?? NOW });

describe("@tahap-3 G3I-06 umur pesan di fungsi kelayakan (batas = AUTOMATION_MAX_AGE_MS = 10 menit, eksklusif di atas batas)", () => {
  it("batas adalah 10 menit (D-26)", () => expect(AUTOMATION_MAX_AGE_MS).toBe(10 * 60_000));
  it("tepat 10 menit: MASIH layak", () => expect(ev(at(AUTOMATION_MAX_AGE_MS))).toEqual({ eligible: true }));
  it("10 menit + 1 ms: TIDAK layak → terlalu_lama, ditandai tinjau", () => expect(ev(at(AUTOMATION_MAX_AGE_MS + 1))).toEqual({ eligible: false, reason: "terlalu_lama", review: true }));
  it("1 jam lalu: tidak layak → terlalu_lama", () => expect(ev(at(3_600_000))).toMatchObject({ eligible: false, reason: "terlalu_lama", review: true }));
  it("pesan segar (5 dtk) layak", () => expect(ev(at(5_000))).toEqual({ eligible: true }));
  it("`now` di masa lalu relatif terhadap providerTs (providerTs di depan `now`): ≤ +5 menit tetap layak; > +5 menit = waktu tidak terbukti (bukan terlalu_lama)", () => {
    expect(ev(at(-60_000))).toEqual({ eligible: true });
    expect(ev(at(-5 * 60_000))).toEqual({ eligible: true }); // tepat toleransi jam
    expect(ev(at(-5 * 60_000 - 1))).toMatchObject({ eligible: false, reason: "waktu_tidak_terbukti", review: true });
  });
  it("fungsi tetap murni: hasil bergantung pada `now` yang diberikan (pesan yang sama layak lalu tidak layak ketika `now` maju)", () => {
    const ts = at(60_000);
    expect(ev(ts)).toEqual({ eligible: true });
    expect(ev(ts, { now: new Date(NOW.getTime() + AUTOMATION_MAX_AGE_MS - 60_000) })).toEqual({ eligible: true }); // tepat 10 menit
    expect(ev(ts, { now: new Date(NOW.getTime() + AUTOMATION_MAX_AGE_MS - 60_000 + 1) })).toMatchObject({ reason: "terlalu_lama" });
  });
  it("urutan: pesan sebelum/pada batas aktivasi tetap `sebelum_batas` (tanpa tinjau) walau juga sudah terlalu lama; pesan setelah batas tetapi terlalu lama = terlalu_lama", () => {
    expect(ev(at(3_600_000), { aiBoundaryAt: at(1_800_000) })).toMatchObject({ reason: "sebelum_batas", review: false });
    expect(ev(at(3_600_000), { aiBoundaryAt: at(3_600_000) })).toMatchObject({ reason: "sebelum_batas", review: false });
    expect(ev(at(3_600_000), { aiBoundaryAt: at(3_600_001) })).toMatchObject({ reason: "terlalu_lama", review: true });
  });
  it("alasan lain tidak berubah oleh umur: history/keluar/AI Off tetap alasannya meski pesan sangat tua", () => {
    const old = at(86_400_000);
    expect(evaluateEligibility({ aiStatus: "aktif", aiBoundaryAt: null, message: { source: "history", direction: "masuk", isHistory: true, providerTs: old }, now: NOW })).toMatchObject({ reason: "history" });
    expect(evaluateEligibility({ aiStatus: "aktif", aiBoundaryAt: null, message: { source: "te_one", direction: "keluar", isHistory: false, providerTs: old }, now: NOW })).toMatchObject({ reason: "bukan_pesan_pelanggan" });
    expect(evaluateEligibility({ aiStatus: "off", aiBoundaryAt: null, message: msg(old), now: NOW })).toMatchObject({ reason: "ai_off", review: false });
  });
});
