/**
 * @tahap-6 PR R2 / P115-4 — KARAKTERISASI klaim kalimat di halaman pengaturan: "teks FU-n yang Anda simpan LANGSUNG berlaku untuk langkah FU-n tim ini yang belum dikirim, termasuk yang sudah dijadwalkan sebelumnya"
 * (`liveTextNote` di src/components/follow-up-settings.tsx). SIMULASI: PostgreSQL nyata + MockGraph lokal; BUKAN bukti Meta nyata. Data SINTETIS bertanda CONTOH; nomor pelanggan `1555…` dari helper.
 *
 * SENGAJA BUKAN tes reproduksi: perilaku server memang sudah demikian di `main` (teks aktif dibaca runner di titik komit, `runner.ts` evaluate/processStep; `texts.ts` getActiveTexts), jadi tes ini LULUS di `main` dan
 * sesudah perbaikan. Tujuannya mengikat kalimat di layar ke perilaku nyata lewat LAYANAN yang sama dengan yang dipanggil tombol "Simpan sebagai versi baru" (`saveFollowUpText`, bukan SQL): bila kelak teks disalin ke
 * jadwal saat dibuat, atau langkah memakai versi lama, tes ini gagal dan kalimat di halaman WAJIB diubah bersamanya. Tes lama `tahap6-followup-runner.test.ts` ("teks yang dikirim = versi AKTIF saat titik komit") memakai
 * SQL (`addFuText`), jadi belum mencakup jalur layanan, FU-2 yang dibaca pada gilirannya sendiri, dan "yang sudah terkirim tidak berubah".
 * Tes kedua mengikat KONDISI tampilan (`active && enabled` pada `listFollowUpTeams`) ke kondisi efektif runner (`isTeamFollowUpReady().enabled`), termasuk tim nonaktif yang `enabled`-nya masih true.
 */
import { afterEach, describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { isTeamFollowUpReady, saveFollowUpText } from "@/modules/follow-up/texts";
import { listFollowUpTeams } from "@/modules/follow-up/view";
import { removeClock } from "../helpers/clock";
import { ownerQuery } from "../helpers/db";
import { q } from "../helpers/tahap6";
import { auditHasNoChatText, dueOf, fuMessages, fuWorld, makeSuperCtx, runAt, seedRepliedConversation, stepIdOf, stepsOf, useFuHarness } from "../helpers/tahap6-followup";

describe("@tahap-6 P115-4 teks FU yang disimpan lewat layanan LANGSUNG dipakai langkah yang belum dikirim (dasar kalimat di halaman pengaturan) — karakterisasi, SIMULASI", () => {
  const { mock } = useFuHarness();
  afterEach(() => { removeClock(); });
  const LONG = 120_000;
  const bodies = async (conv: string) => (await fuMessages(conv)).map((m) => m.body);

  it("FU-1 belum jatuh tempo ⇒ teks baru dipakai; FU-2 ⇒ teks yang disimpan SESUDAH FU-1 terkirim dipakai; versi yang lebih baru kemudian TIDAK mengubah pesan yang sudah terkirim", async () => {
    const w = await fuWorld({ mockGraph: mock }); const ctx = await makeSuperCtx();
    const s = await seedRepliedConversation(w); // jadwal lahir lewat penjadwal NYATA; teks versi 1 dari makeTeamReady
    expect(s.scheduleId, `seed tanpa jadwal (alasan: ${s.scheduleReason})`).toBeTruthy();
    const scheduleId = s.scheduleId as string;
    const steps = await stepsOf(scheduleId);
    const T1 = "Halo, kami ingin memastikan pertanyaan Anda sudah terjawab. (CONTOH FU-1 versi dua)";
    const T2 = "Jika masih ada yang ingin ditanyakan, silakan balas pesan ini. (CONTOH FU-2 versi dua)";
    const T1B = "Halo, kami ingin memastikan pertanyaan Anda sudah terjawab. (CONTOH FU-1 versi tiga)";
    const v1 = await saveFollowUpText(ctx, { teamId: w.teamA, step: 1, body: T1 }); // lewat layanan (yang dipanggil tombol), bukan SQL
    expect(v1.versionNo).toBe(2);
    expect(await runAt(dueOf(steps, 1))).toMatchObject({ claimed: 1, sent: 1 });
    expect(await bodies(s.conversationId), "FU-1 yang sudah terjadwal sebelum teks disimpan memakai teks baru").toEqual([T1]);
    const v2 = await saveFollowUpText(ctx, { teamId: w.teamA, step: 2, body: T2 }); // sesudah FU-1 terkirim, sebelum FU-2 jatuh tempo
    expect(v2.versionNo).toBe(2);
    expect(await runAt(dueOf(steps, 2))).toMatchObject({ claimed: 1, sent: 1 });
    expect(await bodies(s.conversationId), "FU-2 dibaca pada gilirannya sendiri").toEqual([T1, T2]);
    await saveFollowUpText(ctx, { teamId: w.teamA, step: 1, body: T1B }); // sesudah terkirim
    expect(await bodies(s.conversationId), "pesan yang sudah terkirim tidak berubah").toEqual([T1, T2]);
    const textId = async (step: 1 | 2) => (await q("select text_version_id from follow_up_steps where id = $1", [await stepIdOf(scheduleId, step)]))[0].text_version_id as string;
    expect(await textId(1)).toBe(v1.id);
    expect(await textId(2)).toBe(v2.id);
    expect(await auditHasNoChatText([T1, T2, T1B], { allActions: true })).toBe(true);
  }, LONG);

  it("kondisi tampilan = kondisi runner: (active && enabled) pada `listFollowUpTeams` == `isTeamFollowUpReady().enabled` untuk tim diaktifkan, belum diaktifkan, dan nonaktif-tetapi-diaktifkan (`enabled` mentah tetap true)", async () => {
    const w = await fuWorld({ mockGraph: mock }); const ctx = await makeSuperCtx();
    // teamA: aktif + diaktifkan (makeTeamReady); teamB: aktif + BELUM diaktifkan (Hotline sengaja tidak siap); teamK: diaktifkan lalu DINONAKTIFKAN lewat SQL (teams.is_active = false)
    await ownerQuery("update teams set is_active = false where id = $1", [w.teamK]);
    const view = await listFollowUpTeams(ctx);
    const ids = [w.teamA, w.teamB, w.teamK];
    const got = Object.fromEntries(view.filter((t) => ids.includes(t.teamId)).map((t) => [t.teamId, t.active && t.enabled]));
    expect(got).toEqual({ [w.teamA]: true, [w.teamB]: false, [w.teamK]: false });
    for (const id of ids) expect(got[id], id).toBe((await isTeamFollowUpReady(getDb(), id)).enabled);
    expect(view.find((t) => t.teamId === w.teamK), "saksi: `enabled` mentah tetap true ⇒ tampilan harus menguji `active` juga").toMatchObject({ active: false, enabled: true });
  });
});
