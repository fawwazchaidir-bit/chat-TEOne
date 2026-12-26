/**
 * @tahap-4 Simulator AI (butir 13; ADR-0026): bukti STATIS isolasi + kode keputusan yang sama dengan pipeline nyata. Pelengkap tes integrasi (sidik jari seluruh tabel).
 * Hasil = TERBUKTI SIMULASI (analisis sumber).
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PERMISSION_META } from "@/modules/roles-permissions/registry";

const root = join(import.meta.dirname, "../..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, ""); // tanpa komentar: hanya kode yang diperiksa
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(join(root, dir))) {
    const rel = `${dir}/${n}`;
    if (statSync(join(root, rel)).isDirectory()) walk(rel, out);
    else if (/\.(ts|tsx)$/.test(n)) out.push(rel);
  }
  return out;
}
const SIM_FILES = walk("src/modules/ai-simulator");
const DECIDE = "src/modules/automation/ai-decide.ts";

/** Pengirim WhatsApp, mesin status AI, eskalasi/notifikasi, job, label/pipeline/follow-up: TIDAK boleh disebut sama sekali di kode simulator maupun mesin keputusan. */
const FORBIDDEN_IDENTIFIERS = [
  "executeSend", "sendOutbound", "sendTemplateToStaff", "postMessage", "setAiState", "escalateFromJob", "sendIntro", "notifyTeamOfEscalation", "sweepSilentConversations",
  "createAiReplyJob", "createSimJob", "runAutomationJob", "runDueAutomationJobs", "handleCustomerMessage", "holdForAdmin", "cancelJob",
  "applyLabel", "moveItem", "createFollowUp", "writeOutbox", "enqueueOutbox",
  // Tahap 6 (ADR-0044): kirim template manual dan sinkron/daftar template Meta — simulator dan mesin keputusan tidak boleh menyentuhnya (hanya DITAMBAH; daftar lama utuh).
  "sendTemplateToConversation", "syncTemplates", "listMessageTemplates",
];
const FORBIDDEN_TABLES = ["messages", "conversations", "automationJobs", "aiEscalations", "aiEscalationNotifications", "conversationTeamAccess", "killSwitches", "outbox", "conversationLabels", "pipelineItems", "labelRules"];

describe("@tahap-4 simulator: isolasi statis", () => {
  it("modul ai-simulator tidak memuat tulisan DB langsung (insert/update/delete/execute mentah/transaction) kecuali audit lewat writeAudit", () => {
    expect(SIM_FILES.length).toBeGreaterThanOrEqual(2);
    for (const f of SIM_FILES) {
      const code = strip(read(f));
      expect(code, `${f}: .insert(`).not.toMatch(/\.insert\s*\(/);
      expect(code, `${f}: .update(`).not.toMatch(/\.update\s*\(/);
      expect(code, `${f}: .delete(`).not.toMatch(/\.delete\s*\(/);
      expect(code, `${f}: .execute(`).not.toMatch(/\.execute\s*\(/);
      expect(code, `${f}: .transaction(`).not.toMatch(/\.transaction\s*\(/);
      expect(code, `${f}: sql mentah`).not.toMatch(/\bsql\s*`[^`]*\b(insert|update|delete|truncate)\b/i);
    }
  });

  it("satu-satunya tulisan simulator = writeAudit('ai_simulator.run'); keluaran audit tidak membawa isi chat (hanya penanda, versi, jumlah giliran, id run)", () => {
    const code = strip(read("src/modules/ai-simulator/service.ts"));
    expect(code.match(/writeAudit\(/g) ?? []).toHaveLength(1);
    expect(code).toContain('action: "ai_simulator.run"');
    const metaLine = code.match(/metadata:\s*\{[^}]*\}/)![0];
    expect(metaLine).toBe("metadata: { target: input.target, versionNo: rt.versionNo, outcome, turns: turns.length, ...extra }"); // hanya penanda, versi, jumlah giliran
    const extras = [...code.matchAll(/await audit\("[a-z_]+",\s*(\{[^}]*\})\)/g)].map((m) => m[1]!);
    expect(extras.length).toBeGreaterThanOrEqual(4);
    for (const e of extras) expect(e, e).not.toMatch(/content|text|ringkasan|summary|intro|turns\b(?!\.length)/); // tanpa isi chat/ringkasan/pengantar
  });

  it("simulator dan mesin keputusan tidak menyebut pengirim WhatsApp, mesin status AI, eskalasi/notifikasi nyata, job, label/pipeline/follow-up", () => {
    for (const f of [...SIM_FILES, DECIDE, "src/modules/automation/escalation-route.ts"]) {
      const code = strip(read(f));
      for (const id of FORBIDDEN_IDENTIFIERS) expect(code, `${f} memuat ${id}`).not.toMatch(new RegExp(`\\b${id}\\b`));
    }
  });

  it("simulator dan mesin keputusan tidak mengimpor tabel percakapan/pesan/job/eskalasi/kill switch/label/pipeline", () => {
    for (const f of [...SIM_FILES, DECIDE]) {
      const code = strip(read(f));
      const importsSchema = [...code.matchAll(/import\s*\{([^}]*)\}\s*from\s*"@\/db\/schema"/g)].flatMap((m) => m[1]!.split(",").map((x) => x.trim()));
      for (const t of FORBIDDEN_TABLES) expect(importsSchema, `${f} mengimpor tabel ${t}`).not.toContain(t);
    }
  });

  it("simulator tidak mengimpor modul pengirim/penerima efek: conversations-messages, whatsapp-adapter, kill-switch, labels, pipelines, inbox, barrel automation", () => {
    for (const f of SIM_FILES) {
      const code = strip(read(f));
      for (const m of ["conversations-messages", "whatsapp-adapter", "kill-switch", "labels", "pipelines", "inbox", "reports"]) expect(code, `${f} mengimpor ${m}`).not.toContain(`@/modules/${m}`);
      expect(code, `${f}: barrel automation`).not.toMatch(/from\s+"@\/modules\/automation"/); // barrel mendaftarkan subscriber; hanya berkas murni yang diimpor
      for (const imp of code.matchAll(/from\s+"(@\/modules\/automation\/[^"]+)"/g)) expect(["ai-context", "ai-decide", "escalation-route", "escalation-summary"], `${f}: ${imp[1]}`).toContain(imp[1]!.split("/").pop());
    }
  });

  it("mesin keputusan murni: ai-decide.ts hanya menulis lewat runCompletion (ai_runs); tanpa insert/update/delete/transaction langsung", () => {
    const code = strip(read(DECIDE));
    for (const re of [/\.insert\s*\(/, /\.update\s*\(/, /\.delete\s*\(/, /\.execute\s*\(/, /\.transaction\s*\(/, /getDb\s*\(/]) expect(code).not.toMatch(re);
    expect(code.match(/runCompletion\(/g) ?? []).toHaveLength(1);
  });

  it("pemetaan eskalasi (escalation-route.ts) murni: tanpa akses DB/IO, hanya impor tipe/konstanta ai-agents", () => {
    const code = strip(read("src/modules/automation/escalation-route.ts"));
    expect(code).not.toMatch(/@\/db|getDb|drizzle-orm|fetch\(|process\.env/);
  });

  it("modul ai-simulator hanya diimpor dari src/app dan src/components (tidak oleh modul lain: tidak ada jalur dari pipeline/otomatisasi ke simulator)", () => {
    const hits: string[] = [];
    for (const f of walk("src/modules")) if (!f.startsWith("src/modules/ai-simulator/") && /@\/modules\/ai-simulator/.test(read(f))) hits.push(f);
    expect(hits).toEqual([]);
  });
});

describe("@tahap-4 simulator: kode yang SAMA dengan pipeline nyata", () => {
  it("simulator memanggil decideReply (bukan salinan) tepat sekali dengan purpose 'simulasi'; pipeline nyata dengan purpose 'jawab'; keduanya memakai buildContext(FromTurns) yang sama", () => {
    const sim = strip(read("src/modules/ai-simulator/service.ts"));
    expect(sim.match(/decideReply\(/g) ?? []).toHaveLength(1);
    expect(sim).toMatch(/decideReply\(\{[^}]*purpose:\s*"simulasi"/);
    expect(sim).toMatch(/buildContextFromTurns\(/);
    expect(sim).not.toMatch(/guardAnswer|guardFinal|guardComposed|parseModelOutput|renderBrief|runCompletion|resolveModel/); // tidak ada logika keputusan sendiri
    const real = strip(read("src/modules/automation/ai-reply.ts"));
    expect(real.match(/decideReply\(/g) ?? []).toHaveLength(1);
    expect(real).toMatch(/decideReply\(\{[^}]*purpose:\s*"jawab"/);
    expect(strip(read("src/modules/automation/ai-context.ts"))).toMatch(/return buildContextFromTurns\(rt, turns, now(?:, \{ facts(?:, returning)?(?:, gate)? \})?\)/); // pipeline nyata merakit lewat fungsi yang sama
  });

  it("simulator memakai pemetaan eskalasi yang SAMA dengan pipeline (escalationReasonFor/targetTeamId dari escalation-route.ts; tidak ada salinan)", () => {
    const sim = strip(read("src/modules/ai-simulator/service.ts"));
    expect(sim).toMatch(/escalationReasonFor/);
    expect(sim).toMatch(/targetTeamId/);
    expect(sim).toMatch(/renderIntro\(/);
    expect(sim).toMatch(/buildSummary\(/);
    for (const f of ["src/modules/automation/escalation.ts", "src/modules/automation/ai-reply.ts"]) {
      const code = strip(read(f));
      expect(code, f).not.toMatch(/function targetTeamId|function escalationReasonFor/); // definisi tunggal di escalation-route.ts
    }
    expect(strip(read("src/modules/automation/escalation-route.ts"))).toMatch(/export function escalationReasonFor/);
  });
});

describe("@tahap-4 simulator: izin, flag, API, UI", () => {
  it("`ai.simulator` tersedia, GLOBAL (tidak per channel; ADR-0027), dapat didelegasikan; layanan memeriksa flag ai_agents dan izin sebelum apa pun", () => {
    expect(PERMISSION_META["ai.simulator"]).toMatchObject({ available: true, channelScoped: false });
    expect((PERMISSION_META["ai.simulator"] as { superAdminOnlyGrant?: boolean }).superAdminOnlyGrant).toBeUndefined();
    const code = strip(read("src/modules/ai-simulator/service.ts"));
    expect(code).toMatch(/async function gate\(ctx: Ctx\)\s*\{\s*await requireFeature\("ai_agents"\);\s*[\s\S]*?ctx\.perms\.can\("ai\.simulator"\)[\s\S]*?throw forbidden\(\)/);
    expect(code.match(/await gate\(ctx\)/g) ?? []).toHaveLength(3); // setiap pintu masuk publik: runSimulation + listSimulatable + getSimulatorQuota (ADR-0027)
    expect(code.indexOf("await gate(ctx);", code.indexOf("export async function runSimulation"))).toBeLessThan(code.indexOf("loadAgentRuntime("));
  });

  it("API: hanya apiFull (sesi lengkap + CSRF), skema zod ketat (.strict), batas giliran/karakter, hanya mengimpor modul ai-simulator", () => {
    const code = strip(read("src/app/api/v1/ai-simulator/route.ts"));
    expect(code).toMatch(/apiFull/);
    expect(code).not.toMatch(/apiPublic|apiSession/);
    expect((code.match(/\.strict\(\)/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(code).toMatch(/SIM_MAX_TURNS/);
    for (const imp of code.matchAll(/from\s+"(@\/modules\/[^"]+)"/g)) expect(imp[1]).toBe("@/modules/ai-simulator");
  });

  it("UI: halaman memeriksa flag + izin; panel menampilkan penanda SIMULASI, tombol ulangi, peringatan data pelanggan asli; tidak memanggil API selain /api/v1/ai-simulator", () => {
    const page = strip(read("src/app/(app)/simulator/page.tsx"));
    expect(page).toMatch(/isFeatureEnabled\("ai_agents"\)/);
    expect(page).toMatch(/can\("ai\.simulator"\)/);
    const raw = read("src/components/simulator-panel.tsx");
    expect(raw).toContain("SIMULASI");
    expect(raw).toContain("Ulangi kasus yang sama");
    expect(raw).toMatch(/Jangan tempel data pelanggan asli/);
    expect([...raw.matchAll(/"\/api\/[^"]+"/g)].map((m) => m[0])).toEqual(['"/api/v1/ai-simulator"']);
    expect(read("src/app/(app)/layout.tsx")).toMatch(/\["\/simulator", "Simulator AI", seeSimulator\]/);
  });
});
