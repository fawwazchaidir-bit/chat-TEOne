/**
 * Tahap 5 — G5-06 (unit, murni tanpa database): izin yang fiturnya dibungkus feature flag ditandai "Fitur belum menyala" di UI peran selama flag mati.
 * Yang dikunci di sini: metadata `feature` pada registri (13 izin Tahap 5 dengan flag labels_pipelines, cocok dengan docs/tahap-5/daftar-hak-akses.md; sejak PR B2 / P108-6 ditambah dua izin follow-up dengan flag follow_up;
 * sejak PR C / S-6 ditambah tiga izin template dengan flag template_whatsapp), penurunan keadaan flag
 * (`withFeatureState`, gagal-tertutup), predikat UI (`featureOff`), dan bahwa penanda TIDAK mengubah izin (field lama utuh; registri tidak dimutasi).
 * Bukti perilaku dengan database nyata (API, 404 server): tests/integration/tahap5-g5-06-izin-fitur-belum-menyala.test.ts. Data SINTETIS.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { featureOff } from "@/components/grant-initial";
import { FEATURE_FLAGS } from "@/modules/feature-flags";
import { withFeatureState } from "@/modules/roles-permissions/feature-state";
import { PERMISSIONS, PERMISSION_META, type PermissionMeta } from "@/modules/roles-permissions/registry";

const root = path.resolve(import.meta.dirname, "../..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");

/** 13 izin Tahap 5 menurut ADR-0012 §5 dan docs/tahap-5/daftar-hak-akses.md (sama dengan T5 di tests/unit/tahap5-units.test.ts). */
const T5 = ["label.view", "label.apply", "label.manage", "labelrule.view", "labelrule.manage", "labelrule.simulate", "pipeline.view", "pipeline.create", "pipeline.update", "pipeline.archive", "pipeline.manage", "report.view", "data.export"];
/** Tahap 6 PR B2 (P108-6; ADR-0048): dua izin follow-up bertanda `feature: follow_up` (flag terpisah dari Tahap 5). */
const FU = ["followup.manage", "followup.control"];
/** Tahap 6 PR C (S-6): tiga izin template bertanda `feature: template_whatsapp` (flag terpisah dari Tahap 5 dan dari follow_up). */
const TPL = ["template.view", "template.sync", "template.send"];
const all: readonly PermissionMeta[] = PERMISSIONS;
const sorted = (a: string[]) => [...a].sort();

describe("@tahap-5 G5-06 registri: metadata `feature` pada 13 izin Tahap 5 (+ dua izin follow-up sejak PR B2, + tiga izin template sejak PR C)", () => {
  it("tepat 13 izin Tahap 5 membawa feature = labels_pipelines (flag Tahap 5 yang terdaftar); satu-satunya izin lain yang punya `feature` adalah followup.manage/followup.control (flag follow_up, P108-6) dan template.view/sync/send (flag template_whatsapp, S-6)", () => {
    const flagged = all.filter((p) => p.feature === "labels_pipelines");
    expect(sorted(flagged.map((p) => p.key))).toEqual(sorted(T5));
    expect(FEATURE_FLAGS.find((f) => f.key === "labels_pipelines")).toMatchObject({ stage: 5 });
    // P108-6 (PR B2): izin follow-up bertanda flag follow_up; S-6 (PR C): izin template bertanda flag template_whatsapp; tidak ada izin berpenanda lain
    expect(sorted(all.filter((p) => p.feature !== undefined && p.feature !== "labels_pipelines").map((p) => p.key))).toEqual(sorted([...FU, ...TPL]));
    for (const k of FU) expect(PERMISSION_META[k], k).toMatchObject({ feature: "follow_up", available: true });
    for (const k of TPL) expect(PERMISSION_META[k], k).toMatchObject({ feature: "template_whatsapp", available: true });
    expect(FEATURE_FLAGS.find((f) => f.key === "follow_up")).toMatchObject({ stage: 6 });
    expect(FEATURE_FLAGS.find((f) => f.key === "template_whatsapp")).toMatchObject({ stage: 6 });
    // izin tahap/flag lain tidak ditandai (perintah pemilik hanya untuk Tahap 5): Tahap 1, Tahap 3, Tahap 4 (flag ai_agents), dan izin "Belum tersedia" Tahap 6
    for (const k of ["user.manage", "role.manage", "chat.view", "chat.assign", "agent.view", "agent.publish", "programcard.manage", "knowledge.manage", "ai.simulator", "ai.testset", "ai.audit", "template_followup.manage", "killswitch.manage"]) {
      expect(PERMISSION_META[k], k).toBeTruthy();
      expect(PERMISSION_META[k]!.feature, k).toBeUndefined();
    }
  });

  it("daftar izin berpenanda sama dengan kunci di docs/tahap-5/daftar-hak-akses.md (rujukan dokumen, bukan salinan di tes ini saja)", () => {
    const rows = [...read("docs/tahap-5/daftar-hak-akses.md").matchAll(/^\| `([a-z_.]+)` \|/gm)].map((m) => m[1]!);
    expect(rows).toHaveLength(13);
    expect(sorted(all.filter((p) => p.feature === "labels_pipelines").map((p) => p.key))).toEqual(sorted(rows));
  });

  it("TIDAK ada perubahan izin: ke-13 izin tetap tersedia, bercakupan channel, dapat didelegasikan (bukan khusus Super Admin); kunci tetap unik", () => {
    for (const k of T5) expect(PERMISSION_META[k], k).toMatchObject({ channelScoped: true, available: true });
    for (const k of T5) expect(PERMISSION_META[k]!.superAdminOnlyGrant, k).toBeUndefined();
    const keys = all.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("@tahap-5 G5-06 withFeatureState: keadaan flag dihitung dari data server dan gagal-tertutup", () => {
  it("flag MATI → semua izin Tahap 5 featureEnabled:false dan terdeteksi UI (featureOff); izin lain bentuknya persis sama dengan registri (tanpa field baru)", () => {
    const out = withFeatureState(all, new Map([["labels_pipelines", false]]));
    expect(out).toHaveLength(all.length);
    // follow_up dan template_whatsapp tidak ada di peta ⇒ gagal-tertutup mati ⇒ dua izin follow-up (P108-6) dan tiga izin template (S-6) ikut ditandai
    expect(sorted(out.filter(featureOff).map((p) => p.key))).toEqual(sorted([...T5, ...FU, ...TPL]));
    for (const p of out.filter((x) => x.feature)) expect(p.featureEnabled, p.key).toBe(false);
    for (const [i, p] of out.entries()) {
      if (!all[i]!.feature) { expect(p, p.key).toEqual(all[i]); expect("featureEnabled" in p, p.key).toBe(false); }
      else expect(p, p.key).toEqual({ ...all[i], featureEnabled: false }); // field lama utuh; hanya `featureEnabled` ditambahkan
    }
  });

  it("flag MENYALA → featureEnabled:true dan TIDAK ada penanda (featureOff false untuk semua)", () => {
    const out = withFeatureState(all, new Map([["labels_pipelines", true], ["follow_up", true], ["template_whatsapp", true]])); // template_whatsapp ikut dinyalakan: tanpa itu tiga izin template ditandai (gagal-tertutup)
    expect(out.filter(featureOff)).toEqual([]);
    for (const p of out.filter((x) => x.feature)) expect(p.featureEnabled, p.key).toBe(true);
  });

  it("gagal-tertutup: keadaan flag tidak diketahui (peta kosong / flag lain saja) dianggap MATI — penanda tidak pernah menyatakan fitur 'menyala' tanpa bukti", () => {
    // peta kosong: semua izin berpenanda ditandai; peta berisi follow_up dan template_whatsapp menyala (tanpa labels_pipelines): hanya izin Tahap 5 yang ditandai
    for (const [m, marked] of [[new Map<string, boolean>(), [...T5, ...FU, ...TPL]], [new Map([["inbox", true], ["ai_agents", true], ["follow_up", true], ["template_whatsapp", true]]), T5]] as const) {
      expect(sorted(withFeatureState(all, m).filter(featureOff).map((p) => p.key))).toEqual(sorted([...marked]));
    }
  });

  it("murni: tidak memutasi registri dan tidak membagi objek dengan registri (memanggilnya berulang tidak membocorkan `featureEnabled` ke PERMISSIONS)", () => {
    const before = JSON.stringify(PERMISSIONS);
    const a = withFeatureState(all, new Map([["labels_pipelines", false]]));
    withFeatureState(all, new Map([["labels_pipelines", true]]));
    expect(JSON.stringify(PERMISSIONS)).toBe(before);
    expect(JSON.stringify(PERMISSIONS)).not.toContain("featureEnabled");
    for (const [i, p] of a.entries()) expect(p, p.key).not.toBe(all[i]);
  });
});

describe("@tahap-6 P108-6 izin follow-up: penanda mengikuti flag follow_up, BUKAN flag Tahap 5", () => {
  it("flag follow_up mati ⇒ followup.manage/followup.control featureEnabled:false (ditandai) walau labels_pipelines menyala; follow_up menyala ⇒ tanpa penanda walau labels_pipelines mati; field lama utuh", () => {
    const fuMarked = (m: Map<string, boolean>) => sorted(withFeatureState(all, m).filter(featureOff).filter((p) => p.feature === "follow_up").map((p) => p.key));
    expect(fuMarked(new Map([["labels_pipelines", true], ["follow_up", false]]))).toEqual(sorted(FU));
    expect(fuMarked(new Map([["labels_pipelines", false], ["follow_up", true]]))).toEqual([]);
    for (const k of FU) {
      const meta = PERMISSION_META[k]!;
      expect(withFeatureState(all, new Map([["follow_up", false]])).find((p) => p.key === k), k).toEqual({ ...meta, featureEnabled: false }); // hanya `featureEnabled` ditambahkan
    }
    // izin follow-up tetap dapat didelegasikan seperti sebelumnya (penanda bukan perubahan izin): global = tidak bercakupan channel; kendali per chat = bercakupan channel
    expect(PERMISSION_META["followup.manage"]).toMatchObject({ channelScoped: false, available: true });
    expect(PERMISSION_META["followup.control"]).toMatchObject({ channelScoped: true, available: true });
    expect(PERMISSION_META["followup.manage"]!.superAdminOnlyGrant).toBeUndefined();
    expect(PERMISSION_META["followup.control"]!.superAdminOnlyGrant).toBeUndefined();
  });
});

describe("@tahap-5 G5-06 featureOff: predikat penanda di UI peran", () => {
  it("hanya true bila izin punya `feature` DAN server menyatakan featureEnabled === false; tanpa keterangan dari server klien tidak menebak", () => {
    expect(featureOff({ feature: "labels_pipelines", featureEnabled: false })).toBe(true);
    expect(featureOff({ feature: "labels_pipelines", featureEnabled: true })).toBe(false);
    expect(featureOff({ feature: "labels_pipelines" })).toBe(false);        // tidak ada keterangan dari server → tidak ada penanda (tidak menebak)
    expect(featureOff({ featureEnabled: false })).toBe(false);              // bukan izin berfitur-flag
    expect(featureOff({})).toBe(false);
  });
});
