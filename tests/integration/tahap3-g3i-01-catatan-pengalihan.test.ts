/**
 * @tahap-3 G3I-01 / ADR-0029 — catatan pengalihan keluar dari audit log (privasi; UU PDP/D-18). SIMULASI (mock Graph).
 * Teks bebas catatan pengalihan = data percakapan (conversation_notes), BUKAN data audit append-only.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "@/db/client";
import { resetEnvCacheForTests } from "@/lib/env";
import { resetAccessCacheForTests } from "@/modules/conversations-messages";
import { MockGraph } from "../helpers/mock-graph";
import { ownerQuery, resetDb } from "../helpers/db";
import { CUSTOMER2, PHONE_HOT, convId, inbound, inboxWorld } from "../helpers/inbox";

const mock = new MockGraph();
let prevBase: string | undefined;
beforeAll(async () => { await mock.start(); prevBase = process.env.META_GRAPH_BASE_URL; process.env.META_GRAPH_BASE_URL = mock.url; resetEnvCacheForTests(); });
afterAll(async () => { process.env.META_GRAPH_BASE_URL = prevBase; resetEnvCacheForTests(); await mock.stop(); await closeDb(); });
beforeEach(async () => { await resetDb(); mock.reset(); resetAccessCacheForTests(); });

const q = async (sql: string, p: unknown[] = []) => (await ownerQuery(sql, p)).rows;
const MARK = "PENANDA-UNIK-CATATAN-PENGALIHAN-7731";

async function strayWorld() {
  const w = await inboxWorld();
  await inbound({ phone: PHONE_HOT, from: CUSTOMER2, text: "pesan lead nyasar" });
  const conv = await convId(w.chB.id, CUSTOMER2);
  return { w, conv };
}

describe("@tahap-3 G3I-01 catatan pengalihan: bukan data audit", () => {
  it("penanda unik di catatan pengalihan TIDAK muncul di seluruh audit_log; audit hanya memuat noteLength; teks ada di conversation_notes (percakapan itu, penulis = pelaku)", async () => {
    const { w, conv } = await strayWorld();
    const b = await w.login(w.adminB);
    const r = await b.post(`/api/v1/conversations/${conv}/transfer`, { teamId: w.teamA, strayLead: true, note: `  ${MARK}  `, expectedVersion: 0 });
    expect(r.status).toBe(200);
    // seluruh audit_log (semua kolom) tidak memuat teks catatan, di mana pun
    expect(JSON.stringify(await q("select * from audit_log"))).not.toContain(MARK);
    const [tr] = await q("select metadata from audit_log where action = 'conversation.transferred' and object_id = $1", [conv]);
    expect(tr!.metadata).toEqual({ fromTeamId: null, toTeamId: w.teamA, strayLead: true, noteLength: MARK.length, version: 1 });
    // tidak ada entri audit terpisah untuk catatan ini (satu aksi = satu entri)
    expect(await q("select 1 from audit_log where action = 'conversation.note_added' and object_id = $1", [conv])).toHaveLength(0);
    // teks (setelah trim) tersimpan sebagai catatan internal percakapan itu saja
    expect(await q("select conversation_id, channel_id, author_id, body from conversation_notes")).toEqual([{ conversation_id: conv, channel_id: w.chB.id, author_id: w.adminB.id, body: MARK }]);
    // tidak pernah menjadi pesan / tidak mengirim apa pun ke pelanggan
    expect(mock.calls).toHaveLength(0);
    expect((await q("select count(*)::int n from messages where direction = 'keluar'"))[0]!.n).toBe(0);
  });

  it("tanpa catatan atau hanya spasi: 0 baris catatan, noteLength 0", async () => {
    const { w, conv } = await strayWorld();
    const b = await w.login(w.adminB);
    expect((await b.post(`/api/v1/conversations/${conv}/transfer`, { teamId: w.teamA, note: "   ", expectedVersion: 0 })).status).toBe(200);
    expect(await q("select 1 from conversation_notes")).toHaveLength(0);
    const [tr] = await q("select metadata from audit_log where action = 'conversation.transferred' and object_id = $1", [conv]); // audit append-only: tidak ikut direset antar test
    expect(tr!.metadata).toMatchObject({ noteLength: 0 });
    expect(tr!.metadata).not.toHaveProperty("note");
  });

  it("tim tujuan membaca catatan di percakapan yang dialihkan; pengguna tim lain tanpa akses ke percakapan itu tidak dapat membacanya (404) dan tidak menemukannya", async () => {
    const { w, conv } = await strayWorld();
    const b = await w.login(w.adminB), a = await w.login(w.adminA), a2 = await w.login(w.adminA2), viewer = await w.login(w.viewer);
    // sebelum pengalihan: tim tujuan tidak punya akses sama sekali
    expect((await a.get(`/api/v1/conversations/${conv}/messages`)).status).toBe(404);
    await b.post(`/api/v1/conversations/${conv}/transfer`, { teamId: w.teamA, note: MARK, expectedVersion: 0 });
    for (const who of [a, a2]) { // seluruh anggota tim tujuan
      const res = await who.get(`/api/v1/conversations/${conv}/messages`);
      expect(res.status).toBe(200);
      expect(res.body.notes.map((n: { body: string }) => n.body)).toEqual([MARK]);
    }
    // pelihat Admisi (bukan anggota tim tujuan, tidak punya cakupan Hotline): tidak ada akses → 404, tidak muncul di daftar maupun pencarian
    expect((await viewer.get(`/api/v1/conversations/${conv}/messages`)).status).toBe(404);
    expect((await viewer.get(`/api/v1/conversations/${conv}`)).status).toBe(404);
    expect(JSON.stringify((await viewer.get("/api/v1/inbox/conversations")).body)).not.toContain(MARK);
    // panel aktivitas tidak membawa teks catatan dari audit (hanya aksi/pelaku/hasil/waktu)
    const detail = await a.get(`/api/v1/conversations/${conv}`);
    expect(detail.status).toBe(200);
    expect(JSON.stringify(detail.body.activity)).not.toContain(MARK);
    expect(detail.body.activity.some((x: { action: string }) => x.action === "conversation.transferred")).toBe(true);
  });

  it("pengalihan GAGAL (versi kedaluwarsa / tim sama / tim tidak valid): 0 baris catatan dan 0 audit sukses; versi tidak berubah", async () => {
    const { w, conv } = await strayWorld();
    const b = await w.login(w.adminB);
    expect((await b.post(`/api/v1/conversations/${conv}/transfer`, { teamId: w.teamA, note: MARK, expectedVersion: 7 })).status).toBe(409); // versi kedaluwarsa
    expect((await b.post(`/api/v1/conversations/${conv}/transfer`, { teamId: "00000000-0000-4000-8000-000000000000", note: MARK, expectedVersion: 0 })).body.error.code).toBe("TEAM_INVALID");
    expect(await q("select 1 from conversation_notes")).toHaveLength(0);
    expect(await q("select 1 from audit_log where action = 'conversation.transferred' and result = 'success' and object_id = $1", [conv])).toHaveLength(0);
    expect(JSON.stringify(await q("select * from audit_log"))).not.toContain(MARK); // juga tidak di entri konflik/penolakan
    expect((await q("select assign_version v, team_id from conversations where id = $1", [conv]))[0]).toMatchObject({ v: 0 });
    expect(await q("select 1 from conversation_team_access where conversation_id = $1", [conv])).toHaveLength(0);
  });
});
