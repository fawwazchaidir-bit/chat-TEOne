/**
 * Paket jadwal FIKTIF dari lembar uji → baris jadwal di MEMORI (Tahap 4 butir 14). TIDAK menulis ke `program_batches`. Parser sel sama dengan impor jadwal asli (`program-cards/cells`):
 * status, tautan, placeholder; baris yang tidak sah gagal-tertutup (tidak pernah ditawarkan) dan dicatat di `notes`.
 *
 * ASUMSI dicatat (laporan): lembar menulis cut-off sebagai TANGGAL saja ("2027-01-12"), sedangkan impor asli menolak tanggal tanpa jam. Untuk harness: tanggal saja = AKHIR hari itu (23:59:59 WIB);
 * bila tanggalnya sama dengan hari simulasi, baris DITOLAK sebagai ambigu (tidak ditebak). Bentuk "YYYY-MM-DD HH:mm WIB" diterima apa adanya.
 */
import { normalisasiSel, parseCutoffWib, parseManualStatus, validateRegistrationUrl, type BatchRow } from "@/modules/program-cards";

export type FictiveSchedule = { rows: BatchRow[]; notes: string[] };

const wibDay = (d: Date) => new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
const key = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^a-z0-9]/g, "");
const NIL_UUID = "00000000-0000-0000-0000-000000000000";

export function fictiveScheduleToRows(jadwal: { header: string[]; rows: Array<Record<string, string>> }, now: Date, programNames: ReadonlyMap<string, string>): FictiveSchedule {
  const notes: string[] = [];
  const find = (...names: string[]) => jadwal.header.find((h) => names.includes(key(h)));
  const col = {
    batch: find("kodebaris", "kodebatch"), kode: find("kodeprogram", "kode"), status: find("status"), diklat: find("diklat", "tanggaldiklat"), uji: find("ujikompetensi", "tanggalujikompetensi"),
    harga: find("harga", "investasi"), dp: find("dp"), cutoff: find("cutoffpendaftaran", "cutoff"), link: find("link", "linkpendaftaran"),
  };
  if (!col.kode || !col.status) {
    notes.push("Sheet jadwal FIKTIF tidak memiliki kolom Kode_program/Status: tidak ada baris yang dipakai (gagal-tertutup).");
    return { rows: [], notes };
  }
  const today = wibDay(now);
  const out: BatchRow[] = [];
  jadwal.rows.forEach((r, i) => {
    const label = `baris ${i + 1}`;
    const kode = normalisasiSel(r[col.kode!]);
    const st = parseManualStatus(r[col.status!]);
    if (!kode || !/^[A-Za-z0-9][A-Za-z0-9_.-]{1,39}$/.test(kode)) { notes.push(`${label}: Kode_program kosong/tidak sah — baris dilewati.`); return; }
    if (!st.ok) { notes.push(`${label} (${kode}): status tidak sah — baris dilewati.`); return; }
    let cutoffAt: Date | null = null;
    const rawCut = col.cutoff ? normalisasiSel(r[col.cutoff]) : null;
    if (rawCut !== null) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(rawCut)) {
        if (rawCut === today) { notes.push(`${label} (${kode}): cut-off ${rawCut} sama dengan hari simulasi dan tanpa jam — ambigu, baris dilewati.`); return; }
        const p = parseCutoffWib(`${rawCut} 23:59:59 WIB`);
        if (p.ok) cutoffAt = p.value; else { notes.push(`${label} (${kode}): cut-off tidak sah — dianggap belum diisi.`); }
      } else {
        const p = parseCutoffWib(rawCut);
        if (p.ok) cutoffAt = p.value; else notes.push(`${label} (${kode}): cut-off tidak sah — dianggap belum diisi.`);
      }
    }
    let registrationUrl: string | null = null;
    if (col.link) {
      const u = validateRegistrationUrl(r[col.link]);
      if (u.ok) registrationUrl = u.value; else notes.push(`${label} (${kode}): tautan tidak sah — dianggap tanpa tautan.`);
    }
    const cell = (c: string | undefined) => (c ? normalisasiSel(r[c]) : null);
    out.push({
      id: NIL_UUID, kode, batchCode: (col.batch ? normalisasiSel(r[col.batch]) : null) ?? `${kode}-${i + 1}`, program: programNames.get(kode.toLowerCase()) ?? kode, skema: "", kota: "",
      manualStatus: st.value, cutoffAt, trainingDates: cell(col.diklat), durationText: null, examDate: cell(col.uji), examLocation: null, method: null,
      priceText: cell(col.harga), dpText: cell(col.dp), quotaText: null, registrationUrl, flyerRef: null, internalNote: null,
      publishStatus: "terbit", publishedBy: NIL_UUID, publishedAt: now, isSample: true, version: 1, createdBy: null, createdAt: now, updatedBy: null, updatedAt: now,
    } as BatchRow);
  });
  return { rows: out, notes };
}
