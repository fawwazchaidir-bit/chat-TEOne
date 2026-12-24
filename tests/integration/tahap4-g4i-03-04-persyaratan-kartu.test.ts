/**
 * @tahap-4 G4I-03 — jalur ISI kolom persyaratan Kartu Program (tinjauan PR2-01, ADR-0039 §8). Sebelum perbaikan ini tidak ada kode aplikasi yang menulis `program_card_versions.requirements`
 * (impor kartu hanya menyimpan `source_text`), sehingga `sertakan_persyaratan` selalu berujung eskalasi `di_luar_knowledge` pada kartu hasil impor. Kini kolom itu diisi lewat editor kartu (API PATCH),
 * diwarisi saat draf baru dibuat dari versi terbit, dan diwarisi saat impor ulang membuat versi baru. Data SINTETIS ("CONTOH"); tanpa AI, tanpa Meta, tanpa jaringan.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { ownerQuery, resetDb } from "../helpers/db";
import { loginFull, makeChannel, makeRole, makeUser } from "../helpers/fixtures";
import { enableFlag } from "../helpers/inbox";

afterAll(closeDb);
beforeEach(resetDb);

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
type R = { status: number; body: any }; // eslint-disable-line @typescript-eslint/no-explicit-any

async function world() {
  await enableFlag("ai_agents");
  await makeChannel("Admisi — contoh", "Admisi");
  const role = await makeRole("Peran Kartu", [{ permission: "programcard.manage", scopeAll: true }, { permission: "programcard.publish", scopeAll: true }]);
  return loginFull(await makeUser({ roleIds: [role.id], name: "Pengelola kartu" }));
}
const card = (versi = "1.0", extra = "") =>
  `# [KARTU PROGRAM] CONTOH-REQ — Program Fiktif\n\nKode program: CONTOH-REQ | Tipe: TERJADWAL | Aturan harga: LANGSUNG\nVersi ${versi} | Diperbarui 29 Nov 2026 | Tinjau ulang 29 Mei 2027 | Pemilik: Tim Uji\n\n1. FAKTA\n- Fakta fiktif.${extra}\n\n2. SYARAT PESERTA\n- Persyaratan pendidikan: eskalasi. Jangan menyatakan boleh atau tidak sebelum diperiksa tim.\n`;
type Client = Awaited<ReturnType<typeof loginFull>>;
const importCard = (c: Client, text: string): Promise<R> => c.post("/api/v1/program-card-imports", { text, fileName: "kartu-contoh.md", dryRun: false });
const reqOf = async () => (await q("select version_no, status, requirements from program_card_versions order by version_no")) as Array<{ version_no: number; status: string; requirements: string | null }>;

describe("@tahap-4 G4I-03 persyaratan kartu: jalur tulis kolom `requirements` (PR2-01)", () => {
  it("kartu hasil impor punya kolom persyaratan KOSONG (impor hanya membawa source_text); editor kartu (PATCH) mengisinya; getCard mengembalikannya", async () => {
    const w = await world();
    expect((await importCard(w, card())).body).toMatchObject({ applied: true, action: "kartu_baru" });
    expect(await reqOf()).toEqual([{ version_no: 1, status: "draft", requirements: null }]);
    const id = (await q("select id from program_cards"))[0].id as string;
    const r = await w.patch(`/api/v1/program-cards/${id}`, { requirements: "  KTP\nIjazah SMA  " });
    expect(r.status).toBe(200);
    expect(await reqOf()).toEqual([{ version_no: 1, status: "draft", requirements: "KTP\nIjazah SMA" }]);
    expect((await w.get(`/api/v1/program-cards/${id}`)).body.draft.requirements).toBe("KTP\nIjazah SMA");
  });
  it("kosong/null menghapus; lebih dari 2000 karakter ditolak; audit mencatat NAMA kolom tanpa isinya", async () => {
    const w = await world();
    await importCard(w, card());
    const id = (await q("select id from program_cards"))[0].id as string;
    expect((await w.patch(`/api/v1/program-cards/${id}`, { requirements: "RAHASIA-ISI-SYARAT" })).status).toBe(200);
    expect((await w.patch(`/api/v1/program-cards/${id}`, { requirements: "   " })).status).toBe(200);
    expect((await reqOf())[0]!.requirements).toBeNull();
    expect((await w.patch(`/api/v1/program-cards/${id}`, { requirements: "x".repeat(2001) })).status).toBe(400);
    expect((await w.patch(`/api/v1/program-cards/${id}`, { requirements: "RAHASIA-ISI-SYARAT" })).status).toBe(200);
    const audits = await q("select metadata from audit_log where action = 'programcard.updated' order by id");
    expect(audits.length).toBeGreaterThanOrEqual(3);
    expect(audits.some((a) => (a.metadata as { fields?: string[] }).fields?.includes("requirements"))).toBe(true);
    expect(JSON.stringify(audits)).not.toContain("RAHASIA-ISI-SYARAT");
  });
  it("draf BARU dari versi terbit mewarisi persyaratan; mengubah draf tanpa menyebut persyaratan tidak menghapusnya", async () => {
    const w = await world();
    await importCard(w, card());
    const id = (await q("select id from program_cards"))[0].id as string;
    await w.patch(`/api/v1/program-cards/${id}`, { requirements: "KTP dan ijazah SMA" });
    expect((await w.post(`/api/v1/program-cards/${id}/publish`)).status).toBe(200);
    expect((await w.patch(`/api/v1/program-cards/${id}`, { name: "Program Fiktif (ubah nama)" })).body.draftVersionNo).toBe(2);
    expect(await reqOf()).toEqual([{ version_no: 1, status: "terbit", requirements: "KTP dan ijazah SMA" }, { version_no: 2, status: "draft", requirements: "KTP dan ijazah SMA" }]);
    await w.patch(`/api/v1/program-cards/${id}`, { sourceText: "Isi diubah." });
    expect((await reqOf())[1]!.requirements).toBe("KTP dan ijazah SMA");
  });
  it("impor ulang yang MEMBUAT versi baru mewarisi persyaratan versi terakhir; impor yang hanya memperbarui draf tidak menyentuhnya", async () => {
    const w = await world();
    await importCard(w, card("1.0"));
    const id = (await q("select id from program_cards"))[0].id as string;
    await w.patch(`/api/v1/program-cards/${id}`, { requirements: "KTP dan ijazah SMA" });
    expect((await importCard(w, card("1.1", "\n- Tambahan."))).body).toMatchObject({ action: "draft_diperbarui", versionNo: 1 });
    expect((await reqOf())[0]!.requirements).toBe("KTP dan ijazah SMA");
    expect((await w.post(`/api/v1/program-cards/${id}/publish`)).status).toBe(200);
    expect((await importCard(w, card("1.2", "\n- Tambahan lagi."))).body).toMatchObject({ action: "versi_baru", versionNo: 2 });
    expect(await reqOf()).toEqual([{ version_no: 1, status: "terbit", requirements: "KTP dan ijazah SMA" }, { version_no: 2, status: "draft", requirements: "KTP dan ijazah SMA" }]);
  });
  it("impor ulang yang akan mewarisi persyaratan MENGINGATKAN pemilik (pratinjau dan terapan); tanpa persyaratan tersimpan tidak ada peringatan", async () => {
    const w = await world();
    const peringatan = (r: R) => (r.body.warnings as string[]).some((x) => x.includes("Persyaratan untuk pelanggan"));
    expect(peringatan(await importCard(w, card("1.0")))).toBe(false);
    const id = (await q("select id from program_cards"))[0].id as string;
    expect(peringatan(await importCard(w, card("1.1", "\n- Tambahan.")))).toBe(false); // belum ada persyaratan tersimpan
    await w.patch(`/api/v1/program-cards/${id}`, { requirements: "KTP dan ijazah SMA" });
    const pratinjau = await w.post("/api/v1/program-card-imports", { text: card("1.2", "\n- Tambahan lagi."), fileName: "kartu-contoh.md", dryRun: true });
    expect(peringatan(pratinjau)).toBe(true);
    expect(peringatan(await importCard(w, card("1.2", "\n- Tambahan lagi.")))).toBe(true);
  });
  it("peringatan pewarisan juga muncul pada cabang `versi_baru` (kartu sudah terbit), baik pratinjau maupun terapan", async () => {
    const w = await world();
    const peringatan = (r: R) => (r.body.warnings as string[]).some((x) => x.includes("Persyaratan untuk pelanggan"));
    await importCard(w, card("1.0"));
    const id = (await q("select id from program_cards"))[0].id as string;
    await w.patch(`/api/v1/program-cards/${id}`, { requirements: "KTP dan ijazah SMA" });
    expect((await w.post(`/api/v1/program-cards/${id}/publish`)).status).toBe(200);
    const pratinjau = await w.post("/api/v1/program-card-imports", { text: card("1.1", "\n- Baru."), fileName: "kartu-contoh.md", dryRun: true });
    expect(pratinjau.body).toMatchObject({ applied: false, action: "versi_baru" });
    expect(peringatan(pratinjau)).toBe(true);
    const terapan = await importCard(w, card("1.1", "\n- Baru."));
    expect(terapan.body).toMatchObject({ applied: true, action: "versi_baru", versionNo: 2 });
    expect(peringatan(terapan)).toBe(true);
  });
  it("izin: tanpa programcard.manage PATCH ditolak (kolom persyaratan tidak membuka jalur baru)", async () => {
    const w = await world();
    await importCard(w, card());
    const id = (await q("select id from program_cards"))[0].id as string;
    const viewer = await loginFull(await makeUser({ roleIds: [(await makeRole("Peran lihat", [{ permission: "channel.view", scopeAll: true }])).id], name: "Pelihat" }));
    expect((await viewer.patch(`/api/v1/program-cards/${id}`, { requirements: "KTP" })).status).toBe(403);
  });
});
