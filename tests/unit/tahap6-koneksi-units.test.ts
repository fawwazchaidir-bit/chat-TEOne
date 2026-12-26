/**
 * Tahap 6 PR A (ADR-0044) — syarat "koneksi channel terverifikasi" untuk sinkron/kirim template. Murni (tanpa DB/jaringan). DIRANCANG sebagai bukti simulasi; hasil eksekusi dicatat di PR/laporan Tahap 6.
 */
import { afterEach, describe, expect, it } from "vitest";
import { resetEnvCacheForTests } from "@/lib/env";
import { connectionVerified } from "@/modules/templates";

const saved = process.env.META_GRAPH_BASE_URL;
const withBase = (url: string) => { process.env.META_GRAPH_BASE_URL = url; resetEnvCacheForTests(); };
afterEach(() => { if (saved === undefined) delete process.env.META_GRAPH_BASE_URL; else process.env.META_GRAPH_BASE_URL = saved; resetEnvCacheForTests(); });

describe("@tahap-6 connectionVerified: verifikasi koneksi sebagai syarat sinkron/kirim template", () => {
  it("endpoint BUKAN Meta asli (mock uji/pengembangan): hanya status 'terverifikasi' yang cukup (mode simulasi diterima); status lain ditolak", () => {
    withBase("http://127.0.0.1:3101");
    expect(connectionVerified({ verificationStatus: "terverifikasi", verificationMode: "simulasi" })).toBe(true);
    expect(connectionVerified({ verificationStatus: "terverifikasi", verificationMode: "nyata" })).toBe(true);
    for (const s of ["belum_diperiksa", "gagal", "", "TERVERIFIKASI"]) expect(connectionVerified({ verificationStatus: s, verificationMode: "simulasi" }), s).toBe(false);
  });

  it("endpoint Meta ASLI (graph.facebook.com): verifikasi 'simulasi' (terhadap mock) TIDAK cukup — hanya mode 'nyata'", () => {
    withBase("https://graph.facebook.com");
    expect(connectionVerified({ verificationStatus: "terverifikasi", verificationMode: "nyata" })).toBe(true);
    expect(connectionVerified({ verificationStatus: "terverifikasi", verificationMode: "simulasi" })).toBe(false);
    expect(connectionVerified({ verificationStatus: "terverifikasi", verificationMode: null })).toBe(false);
    expect(connectionVerified({ verificationStatus: "belum_diperiksa", verificationMode: "nyata" })).toBe(false);
  });
});
