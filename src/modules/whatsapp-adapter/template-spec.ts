/**
 * Template WhatsApp (Tahap 6, PR A; ADR-0044): normalisasi daftar dari Meta, analisis "dapat dikirim dari TE One?", validasi nilai parameter,
 * pembangun komponen kirim, dan pratinjau. MURNI (tanpa DB/jaringan/impor server) — dipakai server DAN UI supaya pratinjau == yang dikirim.
 *
 * Bentuk data Meta: dokumentasi resmi (halaman Message Template API, Template Components, dibaca 26 Des 2026): `GET /{WABA-ID}/message_templates`
 * → `{ data: [{ id, name, language, status, category, parameter_format, components }], paging: { cursors: { after }, next } }`.
 * Komponen: BODY/HEADER/FOOTER/BUTTONS (+ CAROUSEL, LIMITED_TIME_OFFER). Variabel posisional `{{1}}`; bernama `{{nama}}` (parameter_format NAMED).
 *
 * YANG TIDAK DIDUKUNG (fail-closed → `supported = false`, tidak dapat dipilih/dikirim): parameter bernama, header selain TEXT (media/lokasi), tombol selain
 * QUICK_REPLY / PHONE_NUMBER / URL statis (URL dinamis, COPY_CODE, OTP, FLOW, MPM, CATALOG, ...), CAROUSEL, LIMITED_TIME_OFFER, kategori AUTHENTICATION,
 * komponen tak dikenal. Aturan karakter/panjang nilai parameter TIDAK tertulis di halaman Meta yang dibaca → batas di bawah adalah ASUMSI konservatif
 * (menolak, tidak pernah memotong atau mengisi pengganti).
 */

export const TEMPLATE_APPROVED = "APPROVED";
/** ASUMSI (konservatif, bukan batas Meta yang terverifikasi): panjang maksimum satu nilai parameter. Ditolak bila lebih — tidak dipotong. */
export const PARAM_MAX_LEN = 512;

export type ParamSpec = { header: number; body: number };
export type MetaTemplate = {
  metaId: string | null; name: string; language: string; category: string; status: string;
  parameterFormat: "POSITIONAL" | "NAMED"; components: Record<string, unknown>[];
};
export type TemplateAnalysis = { supported: boolean; reason: string | null; spec: ParamSpec };
export type ParamValues = { header: string[]; body: string[] };

const NAME_RE = /^[a-z0-9_]{1,512}$/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** Daftar dari Meta → entri bersih. Tidak pernah melempar; entri cacat dilewati dan dihitung. `nextCursor` hanya kursor `after` (URL `paging.next` TIDAK diikuti). */
export function normalizeTemplateList(raw: unknown): { templates: MetaTemplate[]; invalid: number; nextCursor: string | null; malformed: boolean } {
  const out: MetaTemplate[] = [];
  let invalid = 0;
  // Respons yang BUKAN objek dengan larik `data` (mis. 200 berbadan bukan-JSON dari proxy) = cacat, BUKAN daftar kosong: pemanggil wajib gagal-tertutup (jangan menandai template hilang).
  if (!isObj(raw) || !Array.isArray(raw.data)) return { templates: [], invalid: 0, nextCursor: null, malformed: true };
  const data = raw.data;
  for (const e of data) {
    if (!isObj(e)) { invalid++; continue; }
    const name = str(e.name), language = str(e.language), status = str(e.status), category = str(e.category);
    if (!name || !NAME_RE.test(name) || !language || language.length < 2 || language.length > 16 || !status || !category) { invalid++; continue; }
    const id = typeof e.id === "string" || typeof e.id === "number" ? String(e.id).slice(0, 64) : null;
    const pf = str(e.parameter_format) === "NAMED" ? "NAMED" : "POSITIONAL";
    const components = Array.isArray(e.components) ? e.components.filter(isObj) : [];
    out.push({ metaId: id, name, language, category: category.toUpperCase().slice(0, 40), status: status.toUpperCase().slice(0, 40), parameterFormat: pf, components });
  }
  const paging = isObj(raw) && isObj(raw.paging) ? raw.paging : null;
  const after = paging && isObj(paging.cursors) ? str(paging.cursors.after) : null;
  const hasNext = !!(paging && str(paging.next));
  // `paging.next` ada tetapi kursor `after` tidak dapat dipakai ⇒ daftar BELUM selesai dan tidak dapat dilanjutkan: cacat (fail-closed), BUKAN halaman terakhir.
  if (hasNext && !after) return { templates: out, invalid, nextCursor: null, malformed: true };
  return { templates: out, invalid, nextCursor: hasNext && after ? after.slice(0, 500) : null, malformed: false };
}

const POSITIONAL_RE = /\{\{\s*(\d+)\s*\}\}/g;
const ANY_VAR_RE = /\{\{[^}]*\}\}/g;

/** Hitung variabel posisional pada satu teks: kembalikan jumlah, atau alasan bila penomoran tidak berurutan 1..N / ada variabel bukan angka. */
export function countPositional(text: string): { count: number } | { error: string } {
  const all = text.match(ANY_VAR_RE) ?? [];
  const nums = [...text.matchAll(POSITIONAL_RE)].map((m) => Number(m[1]));
  if (all.length !== nums.length) return { error: "variabel bukan angka (parameter bernama)" };
  const uniq = [...new Set(nums)].sort((a, b) => a - b);
  if (uniq.length !== nums.length) return { error: "variabel yang sama muncul lebih dari sekali" };
  for (let i = 0; i < uniq.length; i++) if (uniq[i] !== i + 1) return { error: "penomoran variabel tidak berurutan dari {{1}}" };
  return { count: uniq.length };
}

/** Dapat dikirim dari TE One? Fail-closed: apa pun yang tidak dikenali ⇒ tidak didukung. */
export function analyzeTemplate(t: Pick<MetaTemplate, "category" | "parameterFormat" | "components">): TemplateAnalysis {
  const spec: ParamSpec = { header: 0, body: 0 };
  const no = (reason: string): TemplateAnalysis => ({ supported: false, reason, spec });
  if (t.parameterFormat === "NAMED") return no("Parameter bernama ({{nama}}) belum didukung");
  if (t.category === "AUTHENTICATION") return no("Template autentikasi (OTP) tidak dikirim manual");
  let bodies = 0;
  for (const c of t.components) {
    const type = (str(c.type) ?? "").toUpperCase();
    if (type === "BODY") {
      bodies++;
      const text = str(c.text);
      if (text === null) return no("Komponen BODY tanpa teks");
      const n = countPositional(text);
      if ("error" in n) return no(`BODY: ${n.error}`);
      spec.body = n.count;
    } else if (type === "HEADER") {
      const format = (str(c.format) ?? "").toUpperCase();
      if (format !== "TEXT") return no(`Header ${format || "tanpa format"} (media/lokasi) belum didukung`);
      const n = countPositional(str(c.text) ?? "");
      if ("error" in n) return no(`HEADER: ${n.error}`);
      if (n.count > 1) return no("Header dengan lebih dari satu parameter tidak didukung");
      spec.header = n.count;
    } else if (type === "FOOTER") {
      if (/\{\{/.test(str(c.text) ?? "")) return no("Footer dengan variabel tidak didukung");
    } else if (type === "BUTTONS") {
      const buttons = Array.isArray(c.buttons) ? c.buttons : [];
      for (const b of buttons) {
        const bt = isObj(b) ? (str(b.type) ?? "").toUpperCase() : "";
        if (bt === "QUICK_REPLY" || bt === "PHONE_NUMBER") continue;
        if (bt === "URL" && isObj(b) && typeof b.url === "string" && !b.url.includes("{{")) continue;
        return no(`Tombol ${bt || "tak dikenal"}${bt === "URL" ? " dinamis" : ""} belum didukung`);
      }
    } else {
      return no(`Komponen ${type || "tak dikenal"} belum didukung`);
    }
  }
  if (bodies !== 1) return no("Template harus memiliki tepat satu komponen BODY");
  return { supported: true, reason: null, spec };
}

/** Satu nilai parameter yang sah, apa adanya (tanpa diubah). `null` = sah, selain itu alasan penolakan. */
export function paramProblem(v: unknown): string | null {
  if (typeof v !== "string" || v.trim() === "") return "kosong";
  if (v !== v.trim()) return "diawali/diakhiri spasi";
  if (/[\r\n\t]/.test(v)) return "berisi baris baru atau tab";
  if (/ {4,}/.test(v)) return "berisi 4 spasi berurutan atau lebih";
  // Karakter kontrol (mis. NUL; PostgreSQL menolaknya sebagai teks) dan karakter format tak terlihat (zero-width, dst.): ditolak, bukan dibuang.
  if (/[\p{Cc}\p{Cf}]/u.test(v)) return "berisi karakter kontrol atau karakter tak terlihat";
  if (v.length > PARAM_MAX_LEN) return `lebih dari ${PARAM_MAX_LEN} karakter`;
  return null;
}

/** Jumlah DAN isi parameter harus tepat sesuai spesifikasi. Tidak ada pengisi otomatis, tidak ada pemotongan. */
export function validateParamValues(spec: ParamSpec, values: { header?: unknown; body?: unknown }): { ok: true; values: ParamValues } | { ok: false; error: string } {
  const header = Array.isArray(values.header) ? values.header : values.header === undefined ? [] : null;
  const body = Array.isArray(values.body) ? values.body : values.body === undefined ? [] : null;
  if (!header || !body) return { ok: false, error: "Format parameter tidak valid" };
  if (header.length !== spec.header) return { ok: false, error: `Parameter header: dibutuhkan ${spec.header}, diterima ${header.length}` };
  if (body.length !== spec.body) return { ok: false, error: `Parameter isi: dibutuhkan ${spec.body}, diterima ${body.length}` };
  for (const [label, list] of [["header", header], ["isi", body]] as const) {
    for (let i = 0; i < list.length; i++) {
      const p = paramProblem(list[i]);
      if (p) return { ok: false, error: `Parameter ${label} {{${i + 1}}} ${p}` };
    }
  }
  return { ok: true, values: { header: header as string[], body: body as string[] } };
}

/** Komponen `components` untuk payload kirim (Cloud API). Hanya parameter teks posisional. */
export function buildSendComponents(spec: ParamSpec, v: ParamValues): unknown[] {
  const out: unknown[] = [];
  if (spec.header > 0) out.push({ type: "header", parameters: v.header.map((text) => ({ type: "text", text })) });
  if (spec.body > 0) out.push({ type: "body", parameters: v.body.map((text) => ({ type: "text", text })) });
  return out;
}

const fill = (text: string, values: string[]) => text.replace(POSITIONAL_RE, (_m, n: string) => values[Number(n) - 1] ?? "");

/** Pratinjau teks (header, isi, footer) dari komponen Meta + nilai. Teks yang sama disimpan sebagai `messages.body`. Tidak mengandung tombol. */
export function renderTemplatePreview(components: unknown[], v: ParamValues): { header: string | null; body: string; footer: string | null; text: string } {
  let header: string | null = null, body = "", footer: string | null = null;
  for (const c of components) {
    if (!isObj(c)) continue;
    const type = (str(c.type) ?? "").toUpperCase();
    const text = str(c.text);
    if (text === null) continue;
    if (type === "HEADER") header = fill(text, v.header);
    else if (type === "BODY") body = fill(text, v.body);
    else if (type === "FOOTER") footer = text;
  }
  return { header, body, footer, text: [header, body, footer].filter((x): x is string => !!x).join("\n") };
}

/** Tombol statis (hanya untuk pratinjau teks bantu): label tiap tombol. */
export function templateButtonLabels(components: unknown[]): string[] {
  const out: string[] = [];
  for (const c of components) {
    if (!isObj(c) || (str(c.type) ?? "").toUpperCase() !== "BUTTONS" || !Array.isArray(c.buttons)) continue;
    for (const b of c.buttons) if (isObj(b) && typeof b.text === "string") out.push(b.text.slice(0, 40));
  }
  return out;
}
