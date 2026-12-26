// Deklarasi tipe untuk lib.mjs (dipakai tes TypeScript yang mengimpornya; tidak ada logika di sini).
export type DefinisiMutan = {
  id: string;
  berkas: string;
  lampiranA?: string;
  deskripsi: string;
  find: string;
  replace: string;
  tesTerkait: string[];
  hasilAudit?: string;
  catatan: string;
};
export type RingkasVitest = {
  jumlahTes: number;
  jumlahLulus: number;
  jumlahDilewati: number;
  jumlahTesGagal: number;
  tesGagal: string[];
  berkasGagalTes: string[];
  berkasGagalMuat: string[];
  galatRuntimeSuite: number;
  suiteGagal: number;
  sukses: boolean;
  pesanPertama: string;
  tandaInfra: string[];
  pesanInfra: string;
};
export type BarisPemeriksaan = { id: string; kemunculan: number | null; baris: number | null; sintaks: string | null };

export const SETS: Record<string, { definisi: string; tag: string; keluaran: string }>;
export const TES_DIKECUALIKAN: string[];
export const POLA_INFRASTRUKTUR: { nama: string; re: RegExp }[];
export function deteksiInfrastruktur(teks: string): string[];
export function hitungKemunculan(teks: string, find: string): number;
export function nomorBaris(teks: string, find: string): number | null;
export function terapkanMutan(teks: string, m: { id: string; berkas: string; find: string; replace: string }): string;
export function lokasiDefinisi(root: string, set: string, berkasDefinisi?: string | null): string;
export function muatDefinisi(root: string, set: string, berkasDefinisi?: string | null): DefinisiMutan[];
export function berkasBertag(root: string, tag: string): string[];
export function periksaSintaks(root: string, teks: string, namaBerkas: string): { tersedia: boolean; galat: string[] };
export function periksaDefinisi(root: string, mutan: unknown[], opsi?: { tag?: string | null; sintaks?: boolean }): { galat: string[]; baris: BarisPemeriksaan[] };
export function ringkasHasilVitest(j: unknown): RingkasVitest;
export function klasifikasi(i: { exitCode: number | null; waktuHabis?: boolean; batasDetik?: number | null; ringkas: RingkasVitest | null }): { status: "tertangkap" | "lolos" | "tidak_valid"; alasan: string };
