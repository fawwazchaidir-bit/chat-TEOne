/**
 * @tahap-4 JADWAL AKTIF per batch (G4-A01, J8-05; D-25, D-27): fungsi murni. Semua waktu dibangun dari "YYYY-MM-DD HH:mm WIB" lewat parser produksi
 * dan dibandingkan sebagai instan mutlak; tes zona memaksa TZ proses berbeda untuk membuktikan hasil tidak bergantung pada zona server.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { getTableColumns } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { programBatches } from "@/db/schema";
import {
  JADWAL_COLUMNS, JADWAL_HEADER, bolehDitawarkan, formatCutoffWib, isPlaceholder, ketersediaanJadwal, kodeSama, normalisasiSel,
  parseCutoffWib, parseManualStatus, proyeksiUntukModel, statusEfektif, validateRegistrationUrl,
  type BatchRow,
} from "@/modules/program-cards";

const wib = (s: string): Date => {
  const r = parseCutoffWib(s);
  if (!r.ok || !r.value) throw new Error(`fixture waktu tidak sah: ${s}`);
  return r.value;
};
const CUTOFF = wib("2027-01-15 23:59 WIB"); // = 2027-01-15T16:59:00Z
const at = (offsetMs: number) => new Date(CUTOFF.getTime() + offsetMs);

describe("@tahap-4 kontrak kolom JADWAL AKTIF = template pemilik", () => {
  it("judul kolom dan urutannya PERSIS template-jadwal-aktif.csv (J0-08); setiap kolom punya bidang di tabel program_batches", () => {
    // Dibaca LANGSUNG dari template pemilik di repository (docs/tahap-4/data-j0-08/template-jadwal-aktif.csv, diterima 29 Nov 2026): format berubah → tes ini gagal.
    const TEMPLATE_HEADER = (readFileSync(path.resolve(__dirname, "../../docs/tahap-4/data-j0-08/template-jadwal-aktif.csv"), "utf8").split(/\r?\n/)[0] ?? "").replace(/^\s+|\s+$/g, "");
    expect(TEMPLATE_HEADER.split(",")).toHaveLength(18);
    expect(JADWAL_HEADER).toBe(TEMPLATE_HEADER);
    const cols = Object.keys(getTableColumns(programBatches));
    for (const c of JADWAL_COLUMNS) expect(cols, c.header).toContain(c.field);
    expect(new Set(JADWAL_COLUMNS.map((c) => c.field)).size).toBe(JADWAL_COLUMNS.length);
  });
});

describe("@tahap-4 statusEfektif (D-25/D-27): terbuka hanya bila Buka DAN cut-off > sekarang", () => {
  const buka = { manualStatus: "buka", cutoffAt: CUTOFF };

  it("cut-off diinput 23:59 WIB = 16:59 UTC pada hari itu (WIB = UTC+7, tanpa DST)", () => {
    expect(CUTOFF.toISOString()).toBe("2027-01-15T16:59:00.000Z");
    expect(formatCutoffWib(CUTOFF)).toBe("2027-01-15 23:59 WIB");
  });

  it("H-1, hari H pagi, dan 1 milidetik sebelum cut-off → terbuka", () => {
    expect(statusEfektif(buka, wib("2027-01-14 23:59 WIB"))).toBe("terbuka"); // H-1
    expect(statusEfektif(buka, wib("2027-01-15 00:00 WIB"))).toBe("terbuka"); // awal hari H
    expect(statusEfektif(buka, wib("2027-01-15 08:00 WIB"))).toBe("terbuka"); // hari H
    expect(statusEfektif(buka, wib("2027-01-15 23:58 WIB"))).toBe("terbuka");
    expect(statusEfektif(buka, at(-1))).toBe("terbuka"); // 23:58:59.999 WIB
  });

  it("TEPAT pada cut-off 23:59 WIB → sudah tutup (pembanding strik); sesudahnya tetap tutup", () => {
    expect(statusEfektif(buka, at(0))).toBe("cutoff_lewat");
    expect(statusEfektif(buka, at(1))).toBe("cutoff_lewat");
    expect(statusEfektif(buka, wib("2027-01-15 23:59:30 WIB"))).toBe("cutoff_lewat");
    expect(statusEfektif(buka, wib("2027-01-16 00:00 WIB"))).toBe("cutoff_lewat"); // H+1
    expect(statusEfektif(buka, wib("2027-02-01 09:00 WIB"))).toBe("cutoff_lewat");
  });

  it("status manual Tutup/Penuh/Belum ada jadwal TIDAK terbuka walau cut-off masih jauh; status manual tidak bisa membuka batch lewat cut-off", () => {
    const future = wib("2030-12-31 23:59 WIB");
    const now = wib("2027-01-01 09:00 WIB");
    expect(statusEfektif({ manualStatus: "tutup", cutoffAt: future }, now)).toBe("tutup");
    expect(statusEfektif({ manualStatus: "penuh", cutoffAt: future }, now)).toBe("penuh");
    expect(statusEfektif({ manualStatus: "belum_ada_jadwal", cutoffAt: future }, now)).toBe("belum_ada_jadwal");
    expect(statusEfektif({ manualStatus: "buka", cutoffAt: wib("2026-12-31 23:59 WIB") }, now)).toBe("cutoff_lewat");
  });

  it("cut-off kosong ([ISI], kosong, \"-\" → null), tidak sah, atau status tak dikenal → TIDAK terbuka (gagal-tertutup)", () => {
    const now = wib("2027-01-01 09:00 WIB");
    for (const cell of ["[ISI]", "", "-", "—", "  ", null, undefined]) {
      const parsed = parseCutoffWib(cell as string | null | undefined);
      expect(parsed, String(cell)).toEqual({ ok: true, value: null });
      expect(statusEfektif({ manualStatus: "buka", cutoffAt: (parsed as { value: Date | null }).value }, now), String(cell)).toBe("cutoff_belum_diisi");
    }
    expect(statusEfektif({ manualStatus: "buka", cutoffAt: new Date(NaN) }, now)).toBe("cutoff_belum_diisi");
    for (const s of ["Buka", "BUKA", "open", "", " buka", "dibuka", "belum ada jadwal"]) expect(statusEfektif({ manualStatus: s, cutoffAt: CUTOFF }, now), s).toBe("status_tidak_dikenal");
    expect(statusEfektif(buka, new Date(NaN))).toBe("waktu_tidak_valid");
  });

  it("hasil tidak bergantung pada zona waktu proses (Asia/Jakarta ditegakkan lewat parser, bukan TZ server)", () => {
    const before = process.env.TZ;
    try {
      for (const tz of ["UTC", "Asia/Jakarta", "America/Los_Angeles", "Pacific/Auckland", "Asia/Kolkata"]) {
        process.env.TZ = tz;
        const c = wib("2027-01-15 23:59 WIB");
        expect(c.toISOString(), tz).toBe("2027-01-15T16:59:00.000Z");
        expect(formatCutoffWib(c), tz).toBe("2027-01-15 23:59 WIB");
        expect(statusEfektif({ manualStatus: "buka", cutoffAt: c }, new Date("2027-01-15T16:58:59.999Z")), tz).toBe("terbuka");
        expect(statusEfektif({ manualStatus: "buka", cutoffAt: c }, new Date("2027-01-15T16:59:00.000Z")), tz).toBe("cutoff_lewat");
      }
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });
});

describe("@tahap-4 parseCutoffWib: tanpa menebak", () => {
  it("menerima format template dan variasi yang tidak ambigu (titik sebagai pemisah jam, T, detik)", () => {
    for (const s of ["2027-01-15 23:59 WIB", "2027-01-15 23.59 WIB", "2027-01-15T23:59 WIB", "2027-01-15 23:59 wib", "2027-01-15  23:59   WIB", "2027-01-15 23:59:00 WIB"]) {
      expect(parseCutoffWib(s), s).toEqual({ ok: true, value: CUTOFF });
    }
    expect(parseCutoffWib("2027-01-15 23:59:59 WIB")).toEqual({ ok: true, value: new Date("2027-01-15T16:59:59.000Z") });
    expect(parseCutoffWib("2028-02-29 10:00 WIB").ok).toBe(true); // tahun kabisat
    expect(formatCutoffWib(new Date("2027-01-15T16:59:59.000Z"))).toBe("2027-01-15 23:59:59 WIB");
  });
  it("menolak: tanpa zona, zona lain, tanggal tanpa jam, format D/M atau M/D, tanggal/jam di luar rentang, tanggal kalender tak ada", () => {
    for (const s of ["2027-01-15 23:59", "2027-01-15 23:59 WITA", "2027-01-15 23:59 WIT", "2027-01-15 23:59 UTC", "2027-01-15 WIB", "2027-01-15", "15/01/2027 23:59 WIB", "01/15/2027 23:59 WIB",
      "15 Januari 2027 23:59 WIB", "2027-13-01 10:00 WIB", "2027-00-10 10:00 WIB", "2027-01-32 10:00 WIB", "2027-02-29 10:00 WIB", "2027-04-31 10:00 WIB", "2027-01-15 24:00 WIB", "2027-01-15 23:60 WIB", "kemarin"]) {
      const r = parseCutoffWib(s);
      expect(r.ok, s).toBe(false);
      if (!r.ok) expect(r.reason.length, s).toBeGreaterThan(10);
    }
  });
});

describe("@tahap-4 sel: placeholder bukan nilai; teks pemilik disimpan apa adanya", () => {
  it("[ISI] (huruf apa pun, di mana pun dalam sel), kosong, dan tanda hubung → null", () => {
    for (const c of ["[ISI]", "[isi]", "[ ISI ]", "Rp[ISI]", "mulai [ISI] sampai selesai", "", "   ", "-", "–", "—", "--", null, undefined]) {
      expect(isPlaceholder(c as string | null | undefined), String(c)).toBe(true);
      expect(normalisasiSel(c as string | null | undefined), String(c)).toBeNull();
    }
    expect(normalisasiSel("［ＩＳＩ］")).toBeNull(); // bentuk lebar penuh dinormalkan (NFKC) lalu dikenali
  });
  it("teks sungguhan tidak diubah isinya: harga, tanggal, dan tanda hubung di dalam teks tetap", () => {
    expect(normalisasiSel("Rp1.999.000")).toBe("Rp1.999.000");
    expect(normalisasiSel("20–21 Jan 2027")).toBe("20–21 Jan 2027");
    expect(normalisasiSel("2 hari · 08.00–16.00 WIB")).toBe("2 hari · 08.00–16.00 WIB");
    expect(normalisasiSel("  Online   via\tZoom\n ")).toBe("Online via Zoom");
    expect(isPlaceholder("Rp0")).toBe(false);
    expect(isPlaceholder("Gratis - tanpa biaya")).toBe(false);
  });
  it("karakter tak terlihat (lebar-nol, penanda arah, kontrol) dibuang agar pencocokan persis tidak dapat diakali", () => {
    const hidden = [0x200b, 0x200d, 0x202e, 0x2060, 0xfeff, 0x0007].map((c) => String.fromCodePoint(c)).join("");
    expect(normalisasiSel(`Rp${hidden}1.000.000`)).toBe("Rp1.000.000");
    expect(isPlaceholder(`${hidden}-${hidden}`)).toBe(true);
    expect(isPlaceholder(hidden)).toBe(true);
  });
});

describe("@tahap-4 status manual", () => {
  it("hanya Buka/Tutup/Penuh/Belum ada jadwal; placeholder dan nilai lain ditolak", () => {
    expect(parseManualStatus("Buka")).toEqual({ ok: true, value: "buka" });
    expect(parseManualStatus(" tutup ")).toEqual({ ok: true, value: "tutup" });
    expect(parseManualStatus("PENUH")).toEqual({ ok: true, value: "penuh" });
    expect(parseManualStatus("Belum ada jadwal")).toEqual({ ok: true, value: "belum_ada_jadwal" });
    expect(parseManualStatus("belum   ada  jadwal")).toEqual({ ok: true, value: "belum_ada_jadwal" });
    expect(parseManualStatus("belum_ada_jadwal")).toEqual({ ok: true, value: "belum_ada_jadwal" });
    for (const s of ["[ISI]", "", "-", null, "Dibuka", "Open", "Ya", "Segera", "Buka (kuota terbatas)"]) expect(parseManualStatus(s as string | null).ok, String(s)).toBe(false);
  });
});

describe("@tahap-4 link pendaftaran: spesifik, https, bukan halaman utama", () => {
  it("menerima tautan https yang spesifik; placeholder → tidak ada tautan", () => {
    for (const u of ["https://contoh.invalid/daftar", "https://trilogikaedutama.id/daftar/kpk-2027", "https://forms.gle/AbC123", "https://x.co/?id=7", "https://x.co/#/daftar"]) {
      expect(validateRegistrationUrl(u), u).toEqual({ ok: true, value: u });
    }
    for (const c of ["[ISI]", "", "-", null]) expect(validateRegistrationUrl(c as string | null), String(c)).toEqual({ ok: true, value: null });
  });
  it("menolak: http, halaman utama situs, kredensial, IP/localhost/tanpa titik, spasi, skema lain, URL rusak, terlalu panjang", () => {
    const bad = ["http://trilogikaedutama.id/daftar", "https://trilogikaedutama.id", "https://trilogikaedutama.id/", "https://user:pw@trilogikaedutama.id/daftar", "https://admin@trilogikaedutama.id/daftar",
      "https://127.0.0.1/daftar", "https://192.168.1.10/x", "https://localhost/x", "https://intranet/x", "https://[::1]/x", "https://situs.id/dafar ulang", "ftp://situs.id/x", "javascript:alert(1)",
      "//situs.id/x", "situs.id/daftar", "https://", `https://situs.id/${"a".repeat(2000)}`];
    for (const u of bad) expect(validateRegistrationUrl(u).ok, u).toBe(false);
  });
});

describe("@tahap-4 KODE dicocokkan persis (J8-06)", () => {
  it("HACCP ≠ PHACCP, KPK ≠ KPW, TOTL3 ≠ TOTL4; huruf besar/kecil dan spasi tepi diabaikan", () => {
    expect(kodeSama("HACCP", "PHACCP")).toBe(false);
    expect(kodeSama("PHACCP", "HACCP")).toBe(false);
    expect(kodeSama("KPK", "KPW")).toBe(false);
    expect(kodeSama("TOTL3", "TOTL4")).toBe(false);
    expect(kodeSama("TOT", "TOTL3")).toBe(false);
    // awalan/substring TIDAK cocok, di kedua arah (kode kartu TOT ≠ KODE jadwal TOTL3; HACCP bukan awalan PHACCP, dan sebaliknya)
    expect(kodeSama("TOTL3", "TOT")).toBe(false);
    expect(kodeSama("KPK1", "KPK")).toBe(false);
    expect(kodeSama("KPK", "KPK1")).toBe(false);
    expect(kodeSama("PHACCP", "P")).toBe(false);
    expect(kodeSama("P", "PHACCP")).toBe(false);
    expect(kodeSama("", "KPK")).toBe(false);
    expect(kodeSama("KPK", "")).toBe(false);
    expect(kodeSama("totl3", "TOTL3")).toBe(true);
    expect(kodeSama(" KPK ", "kpk")).toBe(true);
  });
});

type Row = { kode: string; manualStatus: string; cutoffAt: Date | null; publishStatus: string; isSample: boolean };
const row = (o: Partial<Row> = {}): Row => ({ kode: "KPK", manualStatus: "buka", cutoffAt: CUTOFF, publishStatus: "terbit", isSample: false, ...o });
const NOW = wib("2027-01-10 10:00 WIB");

describe("@tahap-4 bolehDitawarkan: terbit + terbuka; CONTOH hanya non-production", () => {
  it("draft/diarsipkan tidak pernah ditawarkan walau terbuka", () => {
    expect(bolehDitawarkan(row(), NOW, { allowSample: false })).toBe(true);
    expect(bolehDitawarkan(row({ publishStatus: "draft" }), NOW, { allowSample: true })).toBe(false);
    expect(bolehDitawarkan(row({ publishStatus: "diarsipkan" }), NOW, { allowSample: true })).toBe(false);
  });
  it("baris CONTOH ditolak bila allowSample=false, diterima bila true", () => {
    expect(bolehDitawarkan(row({ isSample: true }), NOW, { allowSample: false })).toBe(false);
    expect(bolehDitawarkan(row({ isSample: true }), NOW, { allowSample: true })).toBe(true);
  });
  it("terbit tetapi lewat cut-off / Tutup / Penuh → tidak", () => {
    expect(bolehDitawarkan(row(), at(0), { allowSample: false })).toBe(false);
    expect(bolehDitawarkan(row({ manualStatus: "tutup" }), NOW, { allowSample: false })).toBe(false);
    expect(bolehDitawarkan(row({ manualStatus: "penuh" }), NOW, { allowSample: false })).toBe(false);
  });
});

describe("@tahap-4 ketersediaanJadwal: SESUAI PERMINTAAN tidak pernah WAITLIST karena jadwal kosong", () => {
  const O = { allowSample: false };
  it("program SESUAI PERMINTAAN (mis. HACCP dapur): tanpa baris, atau dengan baris tutup → tetap 'tidak_berlaku', bukan waitlist", () => {
    expect(ketersediaanJadwal("SESUAI_PERMINTAAN", "HACCP", [], NOW, O)).toEqual({ jenis: "tidak_berlaku" });
    expect(ketersediaanJadwal("SESUAI_PERMINTAAN", "HACCP", [row({ kode: "HACCP", manualStatus: "tutup" })], NOW, O)).toEqual({ jenis: "tidak_berlaku" });
  });
  it("program TERJADWAL: ada baris terbuka → 'ada'; tidak ada → waitlist", () => {
    const a = row({ kode: "KPK" });
    expect(ketersediaanJadwal("TERJADWAL", "KPK", [a], NOW, O)).toEqual({ jenis: "ada", batches: [a] });
    expect(ketersediaanJadwal("TERJADWAL", "KPK", [], NOW, O)).toEqual({ jenis: "waitlist", alasan: "tidak_ada_baris_buka" });
    expect(ketersediaanJadwal("TERJADWAL", "KPK", [row({ manualStatus: "tutup" }), row({ cutoffAt: at(-10 * 86_400_000) }), row({ publishStatus: "draft" })], NOW, O)).toEqual({ jenis: "waitlist", alasan: "tidak_ada_baris_buka" });
  });
  it("tidak mencampur program: baris terbuka KPW/PHACCP/TOTL4 tidak menjadikan KPK/HACCP/TOTL3 'ada'", () => {
    expect(ketersediaanJadwal("TERJADWAL", "KPK", [row({ kode: "KPW" })], NOW, O).jenis).toBe("waitlist");
    expect(ketersediaanJadwal("TERJADWAL", "HACCP", [row({ kode: "PHACCP" })], NOW, O).jenis).toBe("waitlist");
    expect(ketersediaanJadwal("TERJADWAL", "TOTL3", [row({ kode: "TOTL4" })], NOW, O).jenis).toBe("waitlist");
    const r = ketersediaanJadwal("TERJADWAL", "totl4", [row({ kode: "TOTL3" }), row({ kode: "TOTL4" })], NOW, O);
    expect(r.jenis === "ada" && r.batches.map((b) => b.kode)).toEqual(["TOTL4"]);
  });
});

describe("@tahap-4 proyeksiUntukModel: yang boleh dilihat model", () => {
  it("tanpa catatan internal, referensi flyer, ID, metadata publikasi, atau penanda sampel; cut-off tampil sebagai teks WIB", () => {
    const full: BatchRow = {
      id: "11111111-1111-4111-8111-111111111111", kode: "CONTOH", batchCode: "CONTOH-001", program: "CONTOH Program Fiktif", skema: "CONTOH Skema", kota: "CONTOH Kota",
      manualStatus: "buka", cutoffAt: CUTOFF, trainingDates: "20–21 Jan 2027", durationText: "2 hari", examDate: "22 Jan 2027", examLocation: "CONTOH Lokasi", method: "Online via Zoom",
      priceText: "Rp1.000.000", dpText: "Rp500.000", quotaText: "20", registrationUrl: "https://contoh.invalid/daftar", flyerRef: "flyer-rahasia.png", internalNote: "CATATAN-INTERNAL-JANGAN-BOCOR",
      publishStatus: "terbit", publishedBy: "22222222-2222-4222-8222-222222222222", publishedAt: CUTOFF, isSample: true, version: 3,
      createdBy: null, createdAt: CUTOFF, updatedBy: null, updatedAt: CUTOFF,
    };
    const p = proyeksiUntukModel(full);
    const json = JSON.stringify(p);
    for (const leak of ["CATATAN-INTERNAL", "flyer-rahasia", "11111111-1111", "22222222-2222", "internalNote", "publishStatus", "isSample", "version", "kuota", "quota"]) expect(json, leak).not.toContain(leak);
    expect(p).toMatchObject({ kode: "CONTOH", kodeBatch: "CONTOH-001", cutoffWib: "2027-01-15 23:59 WIB", investasi: "Rp1.000.000", dp: "Rp500.000", linkPendaftaran: "https://contoh.invalid/daftar" });
    expect(proyeksiUntukModel({ ...full, cutoffAt: null, priceText: null, registrationUrl: null })).toMatchObject({ cutoffWib: null, investasi: null, linkPendaftaran: null });
  });
});

describe("@tahap-4 batas modul program-cards (AGENTS §5)", () => {
  it("tidak mengimpor jalur kirim/outbox/otomatisasi/Meta/inbox/percakapan/provider AI; hanya @/db, berkas sejawat, dan layanan umum (audit, flag, galat, env, konteks)", () => {
    const dir = path.resolve(__dirname, "../../src/modules/program-cards");
    const files = readdirSync(dir).filter((f) => f.endsWith(".ts"));
    expect(files.length).toBeGreaterThanOrEqual(8);
    for (const f of files) {
      const src = readFileSync(path.join(dir, f), "utf8");
      const imports = [...src.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1] as string);
      // ADR-0015: layanan (kartu/jadwal) memakai galat, env, audit, flag, dan konteks izin. Tetap DILARANG: kirim, outbox, otomatisasi, Meta, inbox, percakapan, provider AI.
      const ALLOWED = ["@/lib/errors", "@/lib/env", "@/modules/audit", "@/modules/feature-flags", "@/modules/shared/context"];
      for (const i of imports) expect(i.startsWith("./") || i.startsWith("@/db/") || i === "drizzle-orm" || ALLOWED.includes(i), `${f} mengimpor ${i}`).toBe(true);
      const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, ""); // komentar boleh menyebut jalur terlarang; kode tidak
      expect(code, f).not.toMatch(/openrouter|anthropic|graph\.facebook|sendMessage|enqueue|outbox/i);
    }
  });
});
