/**
 * Fixture Tahap 6 PR A — template WhatsApp (ADR-0045; prompt tahap-6 §4–§5). Dirancang untuk uji SIMULASI (database nyata + MockGraph): fixture ini TIDAK membuktikan apa pun
 * tentang Meta nyata, dan hasil eksekusi tes yang memakainya dicatat di PR/laporan Tahap 6 (bukan di sini).
 * Semua data SINTETIS dan bertanda CONTOH: nama template, isi, dan nilai parameter bukan data pelanggan; tanpa nomor telepon berbentuk Indonesia.
 * Nama template memakai huruf kecil/angka/garis bawah (CHECK `whatsapp_templates_name`).
 */
import { randomUUID } from "node:crypto";
import { analyzeTemplate } from "@/modules/whatsapp-adapter/template-spec";
import type { ApiResult } from "./api";
import { ownerQuery } from "./db";
import { assignRole, loginFull, makeRole, makeUser, type Client } from "./fixtures";
import { enableFlag, grants, idem, inboxWorld } from "./inbox";
import { WABA } from "./whatsapp";

/** WABA yang BERBEDA dari WABA dunia uji (`WABA` di helpers/whatsapp.ts). Dipakai untuk uji "template milik WABA lain". */
export const WABA_LAIN = "100000000000077";

export const TPL_PERMS = ["template.view", "template.sync", "template.send"] as const;

/**
 * Flag `template_whatsapp` (sinkron daftar template + kirim template MANUAL oleh admin) — default MATI; seluruh fitur template Tahap 6 PR A di baliknya (D-31).
 * Terpisah dari `follow_up` (masukan peninjauan PR #105): template manual dapat diuji di staging tanpa menyalakan follow-up otomatis.
 */
export const enableTemplates = (on = true) => enableFlag("template_whatsapp", on);
/**
 * Flag `follow_up` (follow-up OTOMATIS FU-1/FU-2) — default MATI. Tidak dipakai kode mana pun di PR A (kosong sampai PR B1); helper ini ada khusus untuk uji INDEPENDENSI flag:
 * menyalakan `follow_up` saja TIDAK boleh membuka operasi template, dan menyalakan `template_whatsapp` saja TIDAK boleh menyalakan `follow_up`.
 */
export const enableFollowUp = (on = true) => enableFlag("follow_up", on);

// ───────────── Komponen template (bentuk Meta) ─────────────
/** BODY dengan dua parameter + FOOTER statis. param_spec = { header: 0, body: 2 }. */
export const C_SAPAAN = [
  { type: "BODY", text: "Halo {{1}}, pendaftaran Anda untuk kelas {{2}} sudah kami terima." },
  { type: "FOOTER", text: "TE One (CONTOH)" },
];
/** HEADER TEXT 1 parameter + BODY 1 parameter + tombol statis (QUICK_REPLY dan URL tanpa variabel). param_spec = { header: 1, body: 1 }. */
export const C_HEADER = [
  { type: "HEADER", format: "TEXT", text: "Info kelas {{1}}" },
  { type: "BODY", text: "Kelas {{1}} akan segera dimulai." },
  { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Oke" }, { type: "URL", text: "Info", url: "https://contoh.test/kelas" }] },
];
/** BODY statis tanpa parameter. param_spec = { header: 0, body: 0 }. */
export const C_STATIS = [{ type: "BODY", text: "Terima kasih telah menghubungi kami. (CONTOH)" }];
const C_MENUNGGU = [{ type: "BODY", text: "Halo {{1}}, kelas Anda menunggu persetujuan. (CONTOH)" }];

// ───────────── Daftar template dari Meta (untuk MockGraph) ─────────────
export type MetaTpl = Record<string, unknown>;
export const metaTemplate = (name: string, o: { language?: string; status?: string; category?: string; components?: unknown[]; parameterFormat?: string } = {}): MetaTpl => ({
  id: `contoh-${name}-${o.language ?? "id"}`.slice(0, 60),
  name, language: o.language ?? "id", status: o.status ?? "APPROVED", category: o.category ?? "UTILITY",
  parameter_format: o.parameterFormat ?? "POSITIONAL", components: o.components ?? C_STATIS,
});

/**
 * Daftar campuran (13 entri) yang mencakup: dapat dikirim (4), non-APPROVED (4), dan tidak didukung walau APPROVED (5: header gambar, tombol URL dinamis,
 * parameter bernama, kategori AUTHENTICATION, penomoran variabel tidak berurutan). Urutan tetap: kunci hitungan `FIXTURE`.
 */
export const templatesFixture = (): MetaTpl[] => [
  metaTemplate("contoh_sapaan_peserta", { components: C_SAPAAN }),
  metaTemplate("contoh_pengumuman_header", { components: C_HEADER }),
  metaTemplate("contoh_terima_kasih", { category: "MARKETING", components: C_STATIS }),
  metaTemplate("contoh_terima_kasih", { language: "en", components: C_STATIS }),
  metaTemplate("contoh_menunggu_persetujuan", { status: "PENDING", components: C_MENUNGGU }),
  metaTemplate("contoh_ditolak_meta", { status: "REJECTED", components: C_MENUNGGU }),
  metaTemplate("contoh_dijeda_meta", { status: "PAUSED", components: C_MENUNGGU }),
  metaTemplate("contoh_dinonaktifkan_meta", { status: "DISABLED", components: C_MENUNGGU }),
  metaTemplate("contoh_header_gambar", { components: [{ type: "HEADER", format: "IMAGE" }, { type: "BODY", text: "Brosur kelas terlampir. (CONTOH)" }] }),
  metaTemplate("contoh_tombol_url_dinamis", { components: [{ type: "BODY", text: "Lihat jadwal kelas. (CONTOH)" }, { type: "BUTTONS", buttons: [{ type: "URL", text: "Buka", url: "https://contoh.test/{{1}}" }] }] }),
  metaTemplate("contoh_parameter_bernama", { parameterFormat: "NAMED", components: [{ type: "BODY", text: "Halo {{nama_peserta}}. (CONTOH)" }] }),
  metaTemplate("contoh_kode_otp", { category: "AUTHENTICATION", components: [{ type: "BODY", text: "Kode Anda {{1}}. (CONTOH)" }] }),
  metaTemplate("contoh_nomor_loncat", { components: [{ type: "BODY", text: "Halo {{1}} dan {{3}}. (CONTOH)" }] }),
];
/** Hitungan benar untuk `templatesFixture()`: total entri, berstatus APPROVED, dan komponennya didukung (terlepas dari status). */
export const FIXTURE = { total: 13, approved: 9, supported: 8, sendable: 4 } as const;
/** Nama (kunci `nama|bahasa`) template yang APPROVED dan didukung pada `templatesFixture()`. */
export const SENDABLE_KEYS = ["contoh_sapaan_peserta|id", "contoh_pengumuman_header|id", "contoh_terima_kasih|id", "contoh_terima_kasih|en"];

/** Salinan dalam dengan urutan kunci SETIAP objek dibalik. Meta tidak menjamin urutan kunci, sedangkan jsonb PostgreSQL mengurutkannya sendiri (panjang kunci, lalu bytewise). */
export function reverseKeys<T>(v: T): T {
  if (Array.isArray(v)) return v.map((x) => reverseKeys(x)) as unknown as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).reverse().map(([k, x]) => [k, reverseKeys(x)])) as T;
  return v;
}
/** `n` template APPROVED yang didukung dan bernama unik (`contoh_massal_000`, ...): bahan uji batas halaman sinkron. */
export const manyTemplates = (n: number): MetaTpl[] => Array.from({ length: n }, (_, i) => metaTemplate(`contoh_massal_${String(i).padStart(3, "0")}`, { components: C_STATIS }));

// ───────────── Menanam baris template langsung (tanpa lewat Meta) ─────────────
export type SeedTemplate = {
  wabaId?: string; name?: string; language?: string; status?: string; category?: string; parameterFormat?: "POSITIONAL" | "NAMED";
  components?: Record<string, unknown>[]; syncedAgoSeconds?: number; removed?: boolean;
  /** `undefined` = hasil `analyzeTemplate` (sama dengan sinkron). `false` memaksa tidak didukung (mis. uji pemeriksaan saat kirim). */
  supported?: boolean;
};
/** Menyisipkan satu baris `whatsapp_templates` (sebagai pemilik DB). Spesifikasi parameter/`supported` diturunkan dengan fungsi murni yang sama dengan sinkron. */
export async function seedTemplate(o: SeedTemplate = {}): Promise<string> {
  const components = o.components ?? C_SAPAAN;
  const category = o.category ?? "UTILITY";
  const parameterFormat = o.parameterFormat ?? "POSITIONAL";
  const a = analyzeTemplate({ category, parameterFormat, components });
  const supported = o.supported ?? a.supported;
  const reason = supported ? null : (a.reason ?? "dipaksa tidak didukung oleh uji");
  const rows = (await ownerQuery(
    `insert into whatsapp_templates(waba_id, name, language, category, status, parameter_format, components, param_spec, supported, unsupported_reason, last_synced_at, removed_at)
     values($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10, now() - ($11::int * interval '1 second'), case when $12::boolean then now() else null end) returning id`,
    [o.wabaId ?? WABA, o.name ?? "contoh_sapaan_peserta", o.language ?? "id", category, o.status ?? "APPROVED", parameterFormat, JSON.stringify(components), JSON.stringify(a.spec), supported, reason, Math.round(o.syncedAgoSeconds ?? 0), o.removed ?? false],
  )).rows;
  return rows[0].id as string;
}

// ───────────── Koneksi channel (status verifikasi) ─────────────
/**
 * Sinkron dan kirim template mewajibkan koneksi channel TERVERIFIKASI (pemetaan channel↔WABA↔nomor terbukti ke Graph API). Pada uji, verifikasi itu ditanam langsung di DB:
 * mode 'simulasi' (bukan 'nyata' — CHECK `channel_connections_mode` hanya mengizinkan 'nyata'/'simulasi'; 'mock' akan ditolak) dan `verified_at` terisi (CHECK `channel_connections_verified_has_mode`).
 */
export const markVerified = (channelIds: string[]) => ownerQuery(
  "update channel_connections set verification_status = 'terverifikasi', verification_mode = 'simulasi', verified_at = now() where channel_id = any($1::uuid[])", [channelIds]);
/** Kembali ke 'belum diperiksa' (seperti sesudah `saveConnection` mengubah pemetaan): mode dan waktu verifikasi dikosongkan. */
export const markUnverified = (channelIds: string[]) => ownerQuery(
  "update channel_connections set verification_status = 'belum_diperiksa', verification_mode = null, verified_at = null where channel_id = any($1::uuid[])", [channelIds]);
/** Memetakan channel ke WABA/nomor lewat SQL (tanpa API); `verified` (bawaan benar) menanam status terverifikasi. */
export async function connectChannel(channelId: string, wabaId: string, phoneNumberId: string, o: { verified?: boolean } = {}) {
  await ownerQuery("insert into channel_connections(channel_id, waba_id, phone_number_id) values($1,$2,$3)", [channelId, wabaId, phoneNumberId]);
  if (o.verified !== false) await markVerified([channelId]);
}

// ───────────── Dunia uji ─────────────
export type T6World = Awaited<ReturnType<typeof t6World>>;

/**
 * `inboxWorld` (Admisi + Hotline, KEDUANYA memakai satu WABA — dasar uji "kunci per WABA") + flag `template_whatsapp` menyala (kecuali `templates: false`; flag `follow_up` TIDAK disentuh dan tetap mati) +
 *  - koneksi kedua channel TERVERIFIKASI (kecuali `verified: false`: koneksi dibiarkan 'belum diperiksa' untuk menguji penolakan KONEKSI_BELUM_TERVERIFIKASI);
 *  - adminA: izin chat Admisi + `template.view/sync/send` pada Admisi; adminB: izin chat Hotline + izin template pada Hotline;
 *  - adminA2 (Admisi): izin chat TANPA izin template; viewer: hanya melihat Admisi.
 */
export async function t6World(o: { templates?: boolean; verified?: boolean } = {}) {
  const w = await inboxWorld();
  if (o.templates !== false) await enableTemplates();
  if (o.verified !== false) await markVerified([w.chA.id, w.chB.id]);
  const roleTplA = await makeRole("Operator Template Admisi (uji T6)", grants([...TPL_PERMS], [w.chA.id]));
  const roleTplB = await makeRole("Operator Template Hotline (uji T6)", grants([...TPL_PERMS], [w.chB.id]));
  await assignRole(w.adminA.id, roleTplA.id);
  await assignRole(w.adminB.id, roleTplB.id);
  return { ...w, roleTplA, roleTplB };
}

/** Pengguna dengan satu peran khusus berisi `rolegrants` (cakupan channel berbeda per izin) yang sudah login penuh. Nama peran dibuat unik. */
export async function grantedUser(label: string, roleGrants: { permission: string; channelIds?: string[]; scopeAll?: boolean }[]) {
  const role = await makeRole(`Peran ${label} ${randomUUID().slice(0, 6)} (uji T6)`, roleGrants);
  const user = await makeUser({ roleIds: [role.id], name: label });
  return { user, client: await loginFull(user) };
}
/** Pengguna dengan satu peran khusus (izin `perms` pada `channelIds` yang sama) yang sudah login penuh. */
export const scopedUser = (label: string, perms: string[], channelIds: string[]) => grantedUser(label, grants(perms, channelIds));

// ───────────── Pemanggil API ─────────────
export type SendTplOpts = { templateId: string; key?: string; header?: string[]; body?: string[]; params?: Record<string, unknown>; extra?: Record<string, unknown> };
export const sendTpl = (c: Client, conv: string, o: SendTplOpts): Promise<ApiResult> =>
  c.post(`/api/v1/conversations/${conv}/template`, {
    templateId: o.templateId, idempotencyKey: o.key ?? idem(),
    params: o.params ?? { ...(o.header ? { header: o.header } : {}), ...(o.body ? { body: o.body } : {}) }, ...(o.extra ?? {}),
  });
export const listTpl = (c: Client, conv: string) => c.get(`/api/v1/conversations/${conv}/templates`);
export const syncTpl = (c: Client, channelId: string) => c.post(`/api/v1/channels/${channelId}/templates/sync`);
export const channelTpl = (c: Client, channelId: string) => c.get(`/api/v1/channels/${channelId}/templates`);

// ───────────── Pembacaan DB & penjaga kebocoran ─────────────
export const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
export const keyOf = (r: { name: string; language: string }) => `${r.name}|${r.language}`;

/** Nilai parameter SENTINEL: tidak boleh muncul di audit_log (tanpa isi parameter) — pemindaian seluruh tabel audit. */
export const SENT = (n: number | string) => `NILAI-SENTINEL-T6-${n}`;
const SENT_LIKE = "%NILAI-SENTINEL-T6-%";
export const sentinelInAudit = async () => Number((await q("select count(*)::int n from audit_log a where a::text like $1", [SENT_LIKE]))[0].n);

/** Pecahan rahasia uji (token akses Meta, app secret) dan penanda header; tidak boleh ada di respons API maupun audit_log. */
export const SECRET_FRAGMENTS = ["uji-access-token-sintetis", "uji-app-secret-sintetis", "uji-verify-token-sintetis", "Bearer "];
export const leaked = (value: unknown): string[] => { const s = JSON.stringify(value) ?? ""; return SECRET_FRAGMENTS.filter((f) => s.includes(f)); };
export const secretInAudit = async () => {
  let n = 0;
  for (const f of SECRET_FRAGMENTS) n += Number((await q("select count(*)::int n from audit_log a where a::text like $1", [`%${f}%`]))[0].n);
  return n;
};
