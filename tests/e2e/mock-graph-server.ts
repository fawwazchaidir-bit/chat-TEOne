/**
 * Mock Meta Graph API untuk E2E (SIMULASI — BUKAN Meta). Berjalan sebagai proses terpisah agar server aplikasi (next start) dapat memanggilnya
 * lewat META_GRAPH_BASE_URL. Port kontrol (JSON) dipakai spec untuk membuktikan "tepat satu panggilan kirim" dan memprogram perilaku.
 * G4I-11: proses yang sama juga menjadi MOCK PENYEDIA AI (kompatibel-OpenAI `POST /v1/chat/completions`, SIMULASI — BUKAN OpenRouter/model nyata) di E2E_AI_PORT.
 * Jawaban diprogram spec lewat antrean `/ai-script` (FIFO); tanpa skrip, mock menjawab eskalasi `default` yang JELAS bertanda tiruan (gagal-aman, tidak mengarang jawaban).
 * Isi percakapan (karangan sintetis) tidak disimpan: mock hanya mencatat potongan pesan pelanggan terakhir dan BUKTI MINIMISASI DATA dari sisi penerima (nomor telepon berformat, penanda penyamaran,
 * wa_id, catatan internal jadwal; lihat tests/e2e/ai-mock-detect.ts), sehingga spec dapat membuktikan apa yang TIDAK sampai ke provider.
 */
import http from "node:http";
import { MockGraph, type SendMode, type SmbMode } from "../helpers/mock-graph";
import { inspectAiRequest } from "./ai-mock-detect";
import { E2E_AI_API_KEY, E2E_AI_PORT, E2E_CTL_PORT, E2E_ENV, E2E_G4_CUSTOMER, E2E_GRAPH_PORT } from "./env";

const mock = new MockGraph();
mock.token = E2E_ENV.META_ACCESS_TOKEN;

/**
 * ID pesan yang dikembalikan MockGraph = `wamid.mock.<sendCount>`. `/reset` TIDAK mengembalikan hitungan ke 0 (monoton lintas reset; lihat handler `/reset`), sehingga ID spec yang berjalan sesudah reset
 * tidak pernah sama dengan ID pesan spec lama yang sudah tersimpan di database (batas unik provider_message_id). `sendBase` = hitungan kirim pada saat reset terakhir; panggilan ke-i (urut dari 0)
 * sejak reset menerima ID `wamid.mock.<sendBase + i + 1>`, yaitu ID yang SAMA dengan yang dikembalikan mock kepada aplikasi (spec g3 memakai ID dari daftar ini untuk webhook status).
 */
let sendBase = 0;
/** Tahap 6 PR A: `template` = objek template APA ADANYA dari badan POST /messages bertipe template ({ name, language: { code }, components }); null untuk pesan bukan-template. Nilai parameter hanya data sintetis spec. */
type SendBody = { to?: string; type?: string; text?: { body?: string }; template?: unknown };
const sends = () => mock.sends().map((c, i) => {
  const j = c.json as SendBody | undefined;
  return { wamid: `wamid.mock.${sendBase + i + 1}`, to: j?.to ?? null, type: j?.type ?? null, text: j?.text?.body ?? null, template: j?.type === "template" ? (j.template ?? null) : null };
});

/** Mock penyedia AI: antrean jawaban terprogram + catatan panggilan (tanpa isi lengkap prompt). */
const aiQueue: string[] = [];
const aiCalls: { n: number; model: string; messages: number; lastUser: string; bearerOk: boolean; sawPhone: boolean; sawRedaction: boolean; sawWaId: boolean; sawInternalNote: boolean }[] = [];
const AI_DEFAULT = JSON.stringify({ keputusan: "eskalasi", alasan: "default", ringkasan: "SIMULASI: mock AI tanpa skrip untuk panggilan ini", data: {} });
function startAiMock() {
  return new Promise<http.Server>((resolve) => {
    const srv = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const raw = Buffer.concat(chunks).toString();
        const json = (code: number, body: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
        if (req.method !== "POST" || !(req.url ?? "").endsWith("/chat/completions")) return json(404, { error: { message: "tidak dikenal" } });
        if (req.headers.authorization !== `Bearer ${E2E_AI_API_KEY}`) return json(401, { error: { message: "kunci tidak sah" } });
        let body: { model?: string; messages?: { role: string; content: string }[] } = {};
        try { body = JSON.parse(raw); } catch { return json(400, { error: { message: "bukan JSON" } }); }
        const msgs = body.messages ?? [];
        const lastUser = [...msgs].reverse().find((m) => m.role === "user")?.content ?? "";
        aiCalls.push({ n: aiCalls.length + 1, model: String(body.model ?? ""), messages: msgs.length, lastUser: lastUser.slice(0, 200), bearerOk: true, ...inspectAiRequest(raw, body, { waIds: [E2E_G4_CUSTOMER] }) });
        const content = aiQueue.shift() ?? AI_DEFAULT;
        return json(200, { id: `mock-ai-${aiCalls.length}`, model: body.model ?? "mock/model", provider: "MockAI (simulasi)", choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }], usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120, cost: 0 } });
      });
    });
    srv.listen(E2E_AI_PORT, "127.0.0.1", () => resolve(srv));
  });
}

async function main() {
await mock.start(E2E_GRAPH_PORT);
const aiSrv = await startAiMock();
const ctl = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on("data", (c: Buffer) => chunks.push(c));
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://x");
    const out = (code: number, body: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    if (url.pathname === "/health") return out(200, { ok: true });
    if (url.pathname === "/sends") return out(200, sends());
    if (url.pathname === "/reset" && req.method === "POST") {
      // Hitungan kirim monoton lintas reset: `MockGraph.reset()` mengembalikannya ke 0, padahal ID pesan = `wamid.mock.<hitungan>` dan spec yang berjalan sesudah reset dapat memakai ID yang SUDAH tersimpan di database
      // (batas unik provider_message_id → galat pg:23505; terlihat pada jalankan penuh). Hitungan dipulihkan sesudah reset, dan `/sends` memakai `sendBase` yang sama (lihat atas).
      const keep = mock.sendCount;
      mock.reset();
      mock.sendCount = keep;
      sendBase = keep;
      mock.token = E2E_ENV.META_ACCESS_TOKEN;
      return out(200, { ok: true });
    }
    if (url.pathname === "/ai-calls") return out(200, aiCalls);
    if (url.pathname === "/ai-reset" && req.method === "POST") { aiQueue.length = 0; aiCalls.length = 0; return out(200, { ok: true }); }
    if (url.pathname === "/ai-script" && req.method === "POST") { const b = JSON.parse(Buffer.concat(chunks).toString() || "{}") as { content?: string[] }; aiQueue.push(...(b.content ?? [])); return out(200, { queued: aiQueue.length }); }
    if (url.pathname === "/mode" && req.method === "POST") { mock.sendMode = (JSON.parse(Buffer.concat(chunks).toString() || "{}").sendMode ?? "ok") as SendMode; return out(200, { ok: true }); }
    // S-12: bukti jumlah panggilan SMB App Data API (SIMULASI) + pemrograman perilakunya + pendaftaran nomor di mock agar pemetaan dapat "terverifikasi" (mode simulasi).
    if (url.pathname === "/smb-calls") return out(200, mock.smbCalls().map((c) => ({ path: c.path.replace(/\/\d+\//, "/<id>/"), syncType: (c.json as { sync_type?: string } | undefined)?.sync_type ?? null })));
    if (url.pathname === "/smb-mode" && req.method === "POST") { mock.smbMode = (JSON.parse(Buffer.concat(chunks).toString() || "{}").smbMode ?? "ok") as SmbMode; return out(200, { ok: true }); }
    // Tahap 6 PR A (SIMULASI; ADR-0044): daftar template per WABA (bentuk Meta apa adanya), ukuran halaman mock (untuk uji paging `after`; bawaan 100), dan bukti jumlah GET message_templates.
    if (url.pathname === "/templates-set" && req.method === "POST") {
      let b: { waba?: string; templates?: Record<string, unknown>[]; pageSize?: number } = {};
      try { b = JSON.parse(Buffer.concat(chunks).toString() || "{}"); } catch { return out(400, { error: "bukan JSON" }); }
      if (typeof b.waba !== "string" || !Array.isArray(b.templates)) return out(400, { error: "waba dan templates wajib" });
      mock.templates.set(b.waba, b.templates);
      mock.templatesPageSize = Number.isInteger(b.pageSize) && (b.pageSize as number) >= 1 ? (b.pageSize as number) : 100;
      return out(200, { ok: true, count: b.templates.length, pageSize: mock.templatesPageSize });
    }
    if (url.pathname === "/templates-clear" && req.method === "POST") { mock.templates.clear(); mock.templatesPageSize = 100; return out(200, { ok: true }); }
    if (url.pathname === "/template-calls") return out(200, mock.templateListCalls().map((c) => ({ path: c.path.replace(/\/\d+\//, "/<id>/") })));
    if (url.pathname === "/register" && req.method === "POST") {
      const b = JSON.parse(Buffer.concat(chunks).toString() || "{}") as { phoneId: string; wabaId: string; display: string };
      mock.phones.set(b.phoneId, { display: b.display, name: "Nomor Uji (mock)" }); mock.wabas.set(b.wabaId, [b.phoneId]); mock.subscribed.add(b.wabaId);
      return out(200, { ok: true });
    }
    return out(404, { error: "tidak dikenal" });
  });
});
ctl.listen(E2E_CTL_PORT, "127.0.0.1", () => console.log(`[e2e] mock Graph: ${E2E_GRAPH_PORT}, kontrol: ${E2E_CTL_PORT}`));
const stop = () => { ctl.close(); aiSrv.close(); void mock.stop().then(() => process.exit(0)); };
process.on("SIGTERM", stop); process.on("SIGINT", stop);
}
void main();
