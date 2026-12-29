/**
 * @tahap-6 PR C (S-6) — penanda "Fitur belum menyala" untuk izin TEMPLATE dan redaksi keterangannya PER FITUR (unit, murni tanpa database dan tanpa jaringan).
 *
 * Yang dikunci di sini:
 *  (1) registri: tepat tiga izin template (`template.view`, `template.sync`, `template.send`) bertanda `feature: template_whatsapp`, dua izin follow-up bertanda `follow_up`, 13 izin Tahap 5 bertanda `labels_pipelines`;
 *      `template_followup.manage` (cadangan, `available: false`) TANPA penanda; tidak ada izin yang `feature`-nya di luar kunci flag terdaftar; penanda hanyalah metadata (izin tidak berubah);
 *  (2) `withFeatureState`: flag `template_whatsapp` dihitung INDEPENDEN dari `follow_up` dan `labels_pipelines` (delapan kombinasi menyala/mati) dan gagal-tertutup;
 *  (3) kamus redaksi `components/feature-off-state.ts`: setiap fitur yang dipakai izin berpenanda punya redaksi sendiri; kalimat Tahap 5 tetap PERSIS; template/follow-up tidak lagi memakai klaim "inbox kosong"
 *      dan menyebut permukaan yang BENAR-BENAR ada (dikaitkan statis ke kode permukaannya); fitur tak dikenal ⇒ redaksi generik yang aman;
 *  (4) komponen: penanda dan keterangan editor izin memakai kamus itu (satu baris per fitur yang mati, jadi tetap benar bila beberapa fitur mati sekaligus); modul kamus murni (tanpa impor server).
 * Bukti perilaku dengan database nyata (API, flag lewat API Super Admin): tests/integration/tahap6-izin-template-penanda.test.ts. Tampilan di browser: tests/e2e/g5-peran-fitur.spec.ts. Data SINTETIS.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { FEATURE_OFF_STATE, FEATURE_OFF_STATE_GENERIC, featureOffState } from "@/components/feature-off-state";
import { featureOff } from "@/components/grant-initial";
import { FEATURE_FLAGS } from "@/modules/feature-flags";
import { withFeatureState } from "@/modules/roles-permissions/feature-state";
import { DEFAULT_ROLES, PERMISSIONS, PERMISSION_META, type PermissionMeta } from "@/modules/roles-permissions/registry";

const root = path.resolve(import.meta.dirname, "../..");
const read = (f: string) => readFileSync(path.join(root, f), "utf8");
const sorted = (a: string[]) => [...a].sort();
const all: readonly PermissionMeta[] = PERMISSIONS;
const keysOf = (feature: string) => sorted(all.filter((p) => p.feature === feature).map((p) => p.key));

const TPL = ["template.view", "template.sync", "template.send"];
const FU = ["followup.manage", "followup.control"];
const T5_COUNT = 13; // ADR-0012 §5 (sama dengan T5 di tests/unit/tahap5-g5-06-izin-fitur-units.test.ts)
/** Kalimat Tahap 5 sebelum S-6 (dikunci tests/integration/tahap5-g5-06-izin-fitur-belum-menyala.test.ts bagian (d)); harus tetap PERSIS. */
const KALIMAT_LAMA_TAHAP_5 = 'API fiturnya menjawab 404, halaman fiturnya menampilkan "Fitur ini mati", dan tampilan terkait di inbox kosong';

describe("@tahap-6 S-6 registri: penanda `feature` pada izin template (flag template_whatsapp), terpisah dari follow_up dan labels_pipelines", () => {
  it("tepat 3 izin template bertanda template_whatsapp, 2 izin follow-up bertanda follow_up, 13 izin Tahap 5 bertanda labels_pipelines; total 18 berpenanda", () => {
    expect(keysOf("template_whatsapp")).toEqual(sorted(TPL));
    expect(keysOf("follow_up")).toEqual(sorted(FU));
    expect(keysOf("labels_pipelines")).toHaveLength(T5_COUNT);
    expect(all.filter((p) => p.feature !== undefined)).toHaveLength(T5_COUNT + FU.length + TPL.length);
    expect(all.filter((p) => p.feature !== undefined)).toHaveLength(18);
  });

  it("template_followup.manage (izin cadangan, available:false) TANPA penanda: tidak ada fitur di baliknya, jadi 'Belum tersedia' ≠ 'Fitur belum menyala'", () => {
    const meta = PERMISSION_META["template_followup.manage"]!;
    expect(meta).toMatchObject({ channelScoped: true, available: false });
    expect(meta.feature).toBeUndefined();
    expect("feature" in meta).toBe(false);
    // dan setelah keadaan flag ditempelkan pun tidak mendapat `featureEnabled`
    const out = withFeatureState(all, new Map([["template_whatsapp", false]])).find((p) => p.key === "template_followup.manage")!;
    expect("featureEnabled" in out).toBe(false);
    expect(featureOff(out)).toBe(false);
  });

  it("tidak ada izin dengan `feature` di luar kunci flag yang terdaftar di feature-flags/index.ts", () => {
    const registered = new Set<string>(FEATURE_FLAGS.map((f) => f.key));
    for (const p of all) if (p.feature !== undefined) expect(registered.has(p.feature), `${p.key}: feature ${p.feature} terdaftar`).toBe(true);
    // kedua flag Tahap 6 adalah DUA kunci terpisah (masukan peninjauan PR #105)
    expect(FEATURE_FLAGS.find((f) => f.key === "template_whatsapp")).toMatchObject({ stage: 6 });
    expect(FEATURE_FLAGS.find((f) => f.key === "follow_up")).toMatchObject({ stage: 6 });
  });

  it("penanda hanyalah metadata UI: ketiga izin template tetap tersedia, bercakupan channel, dapat didelegasikan (bukan khusus Super Admin); bentuk metadata hanya bertambah field `feature`", () => {
    for (const k of TPL) {
      const meta = PERMISSION_META[k]!;
      expect(meta, k).toMatchObject({ channelScoped: true, available: true, feature: "template_whatsapp" });
      expect(meta.superAdminOnlyGrant, k).toBeUndefined();
      expect(Object.keys(meta).sort(), k).toEqual(["available", "channelScoped", "feature", "key", "label"]);
    }
    expect(new Set(all.map((p) => p.key)).size).toBe(all.length); // kunci tetap unik
    // registri statis (tidak dimutasi oleh penempelan keadaan flag)
    const before = JSON.stringify(PERMISSIONS);
    withFeatureState(all, new Map([["template_whatsapp", false]]));
    expect(JSON.stringify(PERMISSIONS)).toBe(before);
    expect(JSON.stringify(PERMISSIONS)).not.toContain("featureEnabled");
  });

  it("registri.ts memakai konstanta bernama (bukan string liar) dan komentar 'ditambahkan di PR C' sudah diganti", () => {
    const reg = read("src/modules/roles-permissions/registry.ts");
    expect(reg).toMatch(/const FLAG_TEMPLATE_WHATSAPP = "template_whatsapp" as const satisfies FeatureKey/);
    for (const k of TPL) expect(reg.match(new RegExp(`key: "${k.replace(".", "\\.")}"[^\\n]*`))?.[0] ?? "", k).toContain("feature: FLAG_TEMPLATE_WHATSAPP");
    expect(reg.match(/key: "template_followup\.manage"[^\n]*/)?.[0] ?? "").not.toContain("feature:");
    expect(reg).not.toMatch(/ditambahkan di PR C/);
    // satu-satunya string flag di berkas registri berada pada tiga deklarasi konstanta (tidak ada `feature: "..."` liar)
    expect(reg).not.toMatch(/feature: "/);
  });
});

describe("@tahap-6 S-6 feature-state: template_whatsapp dihitung INDEPENDEN dari follow_up dan labels_pipelines (gagal-tertutup)", () => {
  it("delapan kombinasi menyala/mati: izin yang ditandai = tepat izin milik flag yang MATI; featureEnabled tiap izin = nilai flag-nya sendiri", () => {
    const flags = ["labels_pipelines", "template_whatsapp", "follow_up"] as const;
    for (let mask = 0; mask < 8; mask++) {
      const state = new Map<string, boolean>(flags.map((f, i) => [f, ((mask >> i) & 1) === 1] as const));
      const out = withFeatureState(all, state);
      const expected = flags.filter((f) => state.get(f) === false).flatMap((f) => keysOf(f));
      expect(sorted(out.filter(featureOff).map((p) => p.key)), `kombinasi ${JSON.stringify([...state])}`).toEqual(sorted(expected));
      for (const p of out.filter((x) => x.feature)) expect(p.featureEnabled, `${p.key} @ ${JSON.stringify([...state])}`).toBe(state.get(p.feature!));
    }
  });

  it("gagal-tertutup: template_whatsapp tidak ada di peta (flag lain menyala semua) ⇒ tiga izin template tetap ditandai; nilai selain `true` persis ⇒ mati", () => {
    const others = new Map([["labels_pipelines", true], ["follow_up", true], ["inbox", true], ["whatsapp_connector", true]]);
    expect(sorted(withFeatureState(all, others).filter(featureOff).map((p) => p.key))).toEqual(sorted(TPL));
    // peta bertipe longgar: nilai bukan boolean true tidak dianggap menyala
    const loose = new Map<string, boolean>([["labels_pipelines", true], ["follow_up", true], ["template_whatsapp", undefined as unknown as boolean]]);
    expect(sorted(withFeatureState(all, loose).filter(featureOff).map((p) => p.key))).toEqual(sorted(TPL));
  });

  it("field lama izin template utuh; hanya `featureEnabled` yang ditambahkan", () => {
    const out = withFeatureState(all, new Map([["template_whatsapp", false]]));
    for (const k of TPL) expect(out.find((p) => p.key === k), k).toEqual({ ...PERMISSION_META[k], featureEnabled: false });
    const on = withFeatureState(all, new Map([["template_whatsapp", true]]));
    for (const k of TPL) expect(on.find((p) => p.key === k), k).toEqual({ ...PERMISSION_META[k], featureEnabled: true });
  });
});

describe("@tahap-6 S-6 kamus redaksi per fitur (components/feature-off-state.ts)", () => {
  it("setiap fitur yang dipakai izin berpenanda di registri punya redaksi SENDIRI di kamus (bukan generik), dan setiap kunci kamus adalah flag terdaftar", () => {
    const used = [...new Set(all.flatMap((p) => (p.feature ? [p.feature as string] : [])))];
    expect(sorted(used)).toEqual(sorted(["labels_pipelines", "template_whatsapp", "follow_up"]));
    for (const f of used) {
      expect(Object.prototype.hasOwnProperty.call(FEATURE_OFF_STATE, f), `kamus memuat ${f}`).toBe(true);
      expect(featureOffState(f), f).toBe(FEATURE_OFF_STATE[f]);
      expect(featureOffState(f), f).not.toBe(FEATURE_OFF_STATE_GENERIC);
      expect(featureOffState(f).trim().length, f).toBeGreaterThan(20);
    }
    const registered = new Set<string>(FEATURE_FLAGS.map((x) => x.key));
    for (const k of Object.keys(FEATURE_OFF_STATE)) expect(registered.has(k), `kunci kamus ${k} adalah flag terdaftar`).toBe(true);
    // satu redaksi per fitur: tidak ada dua fitur yang meminjam kalimat yang sama
    const texts = Object.values(FEATURE_OFF_STATE);
    expect(new Set(texts).size).toBe(texts.length);
  });

  it("labels_pipelines = kalimat lama PERSIS (tidak berubah oleh S-6)", () => {
    expect(featureOffState("labels_pipelines")).toBe(KALIMAT_LAMA_TAHAP_5);
  });

  it("template_whatsapp dan follow_up TIDAK memuat klaim 'inbox kosong'; menyebut 404 (API) dan \"Belum tersedia\" (permukaan nyatanya)", () => {
    for (const f of ["template_whatsapp", "follow_up"]) {
      const t = featureOffState(f);
      expect(t, f).not.toMatch(/kosong/i);
      expect(t, f).not.toContain("tampilan terkait");
      expect(t, f).toContain("API fiturnya menjawab 404");
      expect(t, f).toContain('"Belum tersedia"');
    }
    // template: permukaannya panel Template (halaman Channel) dan tab Template (komposer inbox); tidak ada halaman 'Fitur ini mati'
    expect(featureOffState("template_whatsapp")).toContain("panel Template di halaman Channel");
    expect(featureOffState("template_whatsapp")).toContain("tab Template di komposer inbox");
    expect(featureOffState("template_whatsapp")).not.toContain("Fitur ini mati");
    // follow-up: halaman /follow-up memang menampilkan 'Fitur ini mati' + 'Belum tersedia'; panel percakapan dan filter inbox 'Belum tersedia'
    expect(featureOffState("follow_up")).toContain('"Fitur ini mati"');
    expect(featureOffState("follow_up")).toContain("panel follow-up di percakapan");
    expect(featureOffState("follow_up")).toContain("filter follow-up di inbox");
  });

  it("klaim redaksi cocok dengan kode permukaannya (dibaca statis): halaman /follow-up, panel follow-up, chip filter inbox, panel template di Channel, tab Template di komposer, dan API 404", () => {
    // follow_up
    const page = read("src/app/(app)/follow-up/page.tsx");
    expect(page).toContain('isFeatureEnabled("follow_up")');
    expect(page).toContain("Fitur ini <strong>mati</strong>");
    expect(page).toContain("<NotAvailable");
    expect(read("src/components/follow-up-panel.tsx")).toMatch(/function Off\(\)[\s\S]*?<NotAvailable/);
    const inbox = read("src/components/inbox-app.tsx");
    expect(inbox).toContain('{followUp === "mati" ? " · Belum tersedia" : ""}'); // chip filter follow-up
    // template_whatsapp
    expect(read("src/components/template-sync-panel.tsx")).toMatch(/if \(!view\.available\) return <p[^\n]*<NotAvailable/); // panel Template di halaman Channel
    expect(inbox).toMatch(/\{templateOff && <button type="button"[^\n]*disabled[^\n]*<NotAvailable/); // tab Template di komposer
    expect(read("src/app/(app)/channel/page.tsx")).toContain('isFeatureEnabled("template_whatsapp")');
    // API: kedua flag menjawab 404 FEATURE_DISABLED (requireFeature)
    expect(read("src/modules/feature-flags/index.ts")).toContain('throw new AppError(404, "FEATURE_DISABLED"');
    expect(read("src/modules/templates/service.ts")).toContain('requireFeature("template_whatsapp")');
    expect(read("src/modules/follow-up/settings.ts")).toContain('requireFeature("follow_up")');
  });

  it("fitur tak dikenal ⇒ redaksi generik yang aman (hanya klaim yang berlaku untuk semua fitur berflag: API menjawab 404); kunci prototipe objek tidak bocor", () => {
    for (const f of [undefined, "", "fitur_tak_dikenal", "sample_feature", "constructor", "__proto__", "toString", "hasOwnProperty"]) {
      expect(featureOffState(f), String(f)).toBe(FEATURE_OFF_STATE_GENERIC);
    }
    expect(FEATURE_OFF_STATE_GENERIC).toContain("404");
    expect(FEATURE_OFF_STATE_GENERIC).not.toMatch(/kosong|Fitur ini mati|inbox/i);
    // generik tidak identik dengan redaksi fitur mana pun
    for (const t of Object.values(FEATURE_OFF_STATE)) expect(t).not.toBe(FEATURE_OFF_STATE_GENERIC);
  });
});

describe("@tahap-6 S-6 komponen: penanda dan keterangan editor izin memakai kamus per fitur", () => {
  it("modul kamus murni: tanpa impor modul server dan tanpa pembacaan flag (keadaan flag tetap dari server); kunci kamus hanyalah label tampilan", () => {
    const t = read("src/components/feature-off-state.ts");
    expect(t).not.toMatch(/@\/modules\//);
    expect(t).not.toMatch(/isFeatureEnabled|requireFeature|getDb|process\.env/);
    expect(t).not.toMatch(/^import /m); // tidak mengimpor apa pun
    expect(t).not.toMatch(/"use client"/); // modul biasa (boleh diimpor komponen klien dan diuji tanpa render)
  });

  it("admin-forms.tsx: FeatureOffBadge dan catatan GrantEditor memakai featureOffState(...); satu baris per fitur yang mati; kalimat tunggal lama sudah hilang", () => {
    const f = read("src/components/admin-forms.tsx");
    expect(f).toMatch(/import \{ featureOffState \} from "\.\/feature-off-state"/);
    expect(f).toContain("featureOffState(feature)"); // title penanda
    expect(f).toMatch(/offFeatures\.map\(\(f\) => <li key=\{f\}>[^\n]*featureOffState\(f\)/); // satu <li> per fitur mati
    expect(f).toContain("[...new Set(permissions.filter(featureOff).map((p) => p.feature!))]"); // hanya fitur yang benar-benar mati menurut server
    expect(f).not.toContain("FEATURE_OFF_STATE"); // konstanta satu-kalimat lama dihapus
    expect(f).not.toContain("tampilan terkait di inbox kosong"); // kalimat itu hanya milik labels_pipelines, di kamus
    // penanda tetap TEKS dan hanya muncul bila server menyatakan fitur mati
    expect(f).toMatch(/>Fitur belum menyala<\/span>/);
    expect(f).toContain("{featureOff(p) && <> <FeatureOffBadge feature={p.feature} /></>}");
  });

  it("gabungan: bila beberapa fitur mati sekaligus, setiap fitur mendapat baris dengan redaksinya sendiri dan template/follow-up tidak meminjam 'inbox kosong'", () => {
    // meniru turunan `offFeatures` di GrantEditor (murni): fitur unik dari izin yang ditandai server
    const lines = (state: Map<string, boolean>) => [...new Set(withFeatureState(all, state).filter(featureOff).map((p) => p.feature!))].map((f) => [f, featureOffState(f)] as const);
    const semuaMati = lines(new Map());
    expect(semuaMati.map(([f]) => f).sort()).toEqual(["follow_up", "labels_pipelines", "template_whatsapp"]);
    expect(semuaMati.filter(([, t]) => /inbox kosong/.test(t)).map(([f]) => f)).toEqual(["labels_pipelines"]);
    // labels menyala: baris labels hilang; kalimat 'inbox kosong' ikut hilang dari seluruh catatan
    const tanpaLabels = lines(new Map([["labels_pipelines", true]]));
    expect(tanpaLabels.map(([f]) => f).sort()).toEqual(["follow_up", "template_whatsapp"]);
    expect(tanpaLabels.some(([, t]) => /inbox kosong/.test(t))).toBe(false);
    // template menyala: hanya follow_up yang tersisa (independen)
    expect(lines(new Map([["labels_pipelines", true], ["template_whatsapp", true]])).map(([f]) => f)).toEqual(["follow_up"]);
    // semua menyala: tidak ada catatan sama sekali
    expect(lines(new Map([["labels_pipelines", true], ["template_whatsapp", true], ["follow_up", true]]))).toEqual([]);
  });
});

describe("@tahap-6 ADR-0049 default menolak: peran bawaan TIDAK memuat izin Tahap 6 (T6-O12)", () => {
  it("tidak ada grant `template.*`, `followup.*`, maupun `template_followup.manage` pada DEFAULT_ROLES; izin itu hanya diberikan eksplisit oleh pemilik", () => {
    const granted = DEFAULT_ROLES.flatMap((r) => r.grants.map((g) => `${r.name}:${g.permission}`));
    expect(granted.filter((g) => /:(template\.|followup\.|template_followup\.)/.test(g))).toEqual([]);
    expect(DEFAULT_ROLES.length, "daftar peran bawaan tidak kosong (penjaga tidak hampa)").toBeGreaterThan(0);
  });
});
