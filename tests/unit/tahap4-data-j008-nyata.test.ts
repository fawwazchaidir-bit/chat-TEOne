/**
 * @tahap-4 data NYATA dari pemilik (J0-08) yang kini ada di repository (`docs/tahap-4/data-j0-08/`): kartu harus terurai oleh pengurai produksi.
 * Daftar KODE yang diharapkan DITURUNKAN dari Agent Spec pemilik sendiri (bukan ditulis tangan), sehingga perubahan data oleh pemilik tidak membuat tes ini usang.
 * BUKAN kunci jawaban set uji AI (D-33): hanya berkas kartu/agent-spec/informasi-bisnis/template.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { JADWAL_HEADER, parseCardMd, parseCsv } from "@/modules/program-cards";

const DIR = path.resolve(__dirname, "../../docs/tahap-4/data-j0-08");
const read = (f: string) => readFileSync(path.join(DIR, f), "utf8");
const NOW = new Date("2026-11-29T00:00:00Z");
const files = readdirSync(DIR).filter((f) => /^kartu-.+\.md$/.test(f)).sort();

describe("@tahap-4 data nyata J0-08: kartu pemilik terurai oleh pengurai produksi", () => {
  it("setiap kartu terurai tanpa galat; kartu program punya jenis, aturan harga, versi, dan tanggal tinjau ulang", () => {
    expect(files.length).toBeGreaterThanOrEqual(11);
    for (const f of files) {
      const r = parseCardMd(read(f), { now: NOW });
      expect(r.ok, `${f}: ${r.ok ? "" : r.errors.join("; ")}`).toBe(true);
      if (!r.ok) continue;
      expect(r.card.sourceVersion, f).toBeTruthy();
      expect(r.card.reviewDueOn, f).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      if (r.card.kind === "program") { expect(r.card.priceRule, f).not.toBeNull(); expect(r.card.codes.length, f).toBeGreaterThan(0); }
      else expect(r.card.programType, f).toBe("JOB_B2B");
    }
  });

  it("KODE yang dilayani semua kartu = KODE PROGRAM pada Agent Spec pemilik; tidak ada KODE yang dilayani dua kartu", () => {
    const spec = read("agent-spec.md");
    const block = spec.slice(spec.indexOf("KODE PROGRAM"), spec.indexOf("ATURAN HARGA"));
    const expected = [...block.matchAll(/^- ([A-Z0-9]+) = /gm)].map((m) => m[1] as string).sort();
    expect(expected.length).toBeGreaterThanOrEqual(13);
    const all: string[] = [];
    for (const f of files) { const r = parseCardMd(read(f), { now: NOW }); if (r.ok) all.push(...r.card.codes); }
    expect([...all].sort()).toEqual(expected); // sama persis, tanpa duplikat antar kartu
  });

  it("program SESUAI PERMINTAAN tanpa harga ada dan hanya yang diumumkan Agent Spec; Job 2 (B2B) ada", () => {
    const spec = read("agent-spec.md");
    const types = Object.fromEntries(files.map((f) => { const r = parseCardMd(read(f), { now: NOW }); return [f, r.ok ? r.card : null]; }));
    const sp = Object.values(types).filter((c) => c?.programType === "SESUAI_PERMINTAAN").map((c) => c?.code);
    expect(sp).toEqual(["HACCP"]);
    expect(spec).toContain("Tipe: SESUAI PERMINTAAN");
    expect(Object.values(types).some((c) => c?.kind === "job" && c.code === "B2B")).toBe(true);
  });

  it("Agent Spec memuat <agent_name>; template Jadwal Aktif sama dengan judul kolom kode (18 kolom) dan barisnya hanya CONTOH", () => {
    expect(/<agent_name>\s*[^<]{1,80}<\/agent_name>/.test(read("agent-spec.md"))).toBe(true);
    expect(read("informasi-bisnis.md").trim().length).toBeGreaterThan(50);
    const t = parseCsv(read("template-jadwal-aktif.csv"));
    expect(t.ok).toBe(true);
    expect(read("template-jadwal-aktif.csv").split(/\r?\n/)[0]).toBe(JADWAL_HEADER);
    if (t.ok) for (const rec of t.records) expect(rec.cells[0]).toMatch(/^CONTOH/i); // template tidak memuat data nyata
  });
});
