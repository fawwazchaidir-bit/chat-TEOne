/**
 * Mesin KEPUTUSAN jawaban AI (Tahap 4 butir 10–11 + butir 13; ADR-0022/0023/0026). Satu-satunya tempat aplikasi memanggil model untuk menjawab: konteks → `runCompletion`
 * (penyamaran data + penjaga biaya) → pembacaan keputusan terstruktur → penjaga keluaran (nilai persis per KODE, gaya, perbaikan sekali) → brief/tautan oleh kode → pemeriksaan akhir.
 *
 * Dipakai oleh TIGA pemanggil dengan kode yang SAMA: pipeline nyata (`ai-reply.ts`, purpose "jawab"), simulator (`ai-simulator/service.ts`, purpose "simulasi"), dan harness set uji (butir 14, purpose "set_uji", boleh menimpa model). Fungsi ini TIDAK mengirim apa pun,
 * tidak menulis pesan/percakapan/job/eskalasi/label/pipeline, dan tidak memeriksa status percakapan: itu tanggung jawab pemanggil. Satu-satunya tulisan = catatan pemakaian `ai_runs`
 * (lewat `runCompletion`; wajib agar biaya terhitung). Hasilnya dikembalikan sebagai data; pemanggil yang memutuskan efeknya.
 */
import { getEnv } from "@/lib/env";
import { runCompletion, resolveModel, type AiProvider } from "@/modules/ai-agents";
import { closedBatchCodes, kodeSama, listBatchesByKode, listOfferableBatches, renderBrief, selectOfferable, validateRegistrationUrl, withoutBriefTemplate, type BatchRow } from "@/modules/program-cards";
import { pendingCustomerTexts, type AgentRuntime, type BuiltContext } from "./ai-context";
import { FIXABLE_RULES, isValidCustomerName, nameInCustomerText, parseModelOutput } from "./ai-output";
import { reconcileEscalationReason } from "./complaint-signals";
import { enforceEscalationForAnswer, upgradeWeakReason } from "./escalation-signals";
import { deriveCustomerFacts, mergeFacts, type CustomerFacts } from "./customer-facts";
import { composeGate, gateConfigured, salutationFor, type GateInfo } from "./gerbang";
import { buildScope, checkRegistrationStatus, guardAnswer, guardComposed, guardFinal } from "./output-guard";
import type { ModelSummaryData } from "./escalation-summary";
import type { OpenClaimRef } from "./card-commit-check";
import { containsRegistrationOpenClaim, openClaimBatchMentions } from "@/modules/shared/fact-text";

/** Batas teks pesan WhatsApp (`send.ts` memakai angka yang sama untuk balasan manual). */
const MAX_WA_TEXT = 4096;

export type DecideInput = {
  rt: AgentRuntime;
  ctx: BuiltContext;
  provider?: AiProvider;
  now: Date;
  purpose: "jawab" | "simulasi" | "set_uji";
  /**
   * Menimpa model agent untuk SATU keputusan (jawaban dan perbaikan gayanya memakai model yang sama). HANYA sah untuk purpose "set_uji" (harness set uji butir 14, model pembanding): pipeline nyata
   * dan simulator selalu memakai model agent. ID tidak sah ⇒ galat (BUKAN diam-diam jatuh ke model bawaan — hasil uji akan salah label). ID model berasal dari operator, bukan dari kode.
   */
  model?: string;
  /**
   * Jadwal di memori (paket jadwal FIKTIF dari lembar uji) sebagai pengganti pembacaan `program_batches`: HANYA purpose "set_uji" (harness butir 14). Harus SAMA dengan yang dipakai membangun konteks
   * (`buildContextFromTurns(..., { offerRows })`) agar penjaga keluaran memeriksa terhadap jadwal yang benar-benar dilihat model. Tidak menulis apa pun.
   */
  offerRows?: readonly BatchRow[];
  /**
   * Teks riwayat dari lembar uji (catatan konteks "Riwayat"): pada pipeline nyata riwayat itu adalah giliran pelanggan sungguhan (ikut `ctx.turns`), tetapi harness hanya menempelkannya pada system prompt.
   * HANYA purpose "set_uji". Sejak D-55 (ADR-0044) diperlakukan SAMA dengan ketikan pelanggan di pipeline nyata: BUKAN sumber sah tanggal atau tempat pelaksanaan; hanya sumber kota ASAL dalam konteks asal.
   * Tidak dipakai untuk data pelanggan (nama/kota/kualifikasi).
   */
  extraCustomerTexts?: readonly string[];
  /**
   * Jam TERBARU (G4I-06 R1; ADR-0040 tambahan): dipakai untuk membaca ULANG baris jadwal sesudah panggilan perbaikan gaya (panggilan model kedua) agar cut-off yang lewat selama panggilan itu terdeteksi.
   * Pipeline nyata mengisinya dengan jam titik komit (`deps.now` bila ada, kalau tidak jam sistem); tanpa isi (simulator, harness set uji dengan tanggal tetap) ⇒ memakai `now`.
   */
  clock?: () => Date;
  /** Pengguna yang memicu (hanya simulator): dicatat pada `ai_runs.created_by` agar jatah simulator per pengguna dapat dihitung (ADR-0027). Pipeline nyata tidak mengisinya. */
  createdBy?: string | null;
  /** Dipanggil setelah setiap panggilan model dengan ID catatan pemakaian (pipeline nyata menyimpannya pada job). */
  onRun?: (patch: { runId?: string | null; repairRunId?: string | null }) => Promise<unknown>;
};
export type ServedInfo = { model: string | null; provider: string | null; promptTokens: number | null; completionTokens: number | null; costUsd: number | null; latencyMs: number } | null;
/** Panggilan perbaikan gaya (bila terjadi): ID catatan pemakaian + pemakaian yang dilayani (null bila panggilan perbaikan gagal ⇒ biaya TIDAK diketahui). Dipakai harness agar biaya/token/latensi perbaikan terhitung. */
export type RepairInfo = { runId: string | null; served: ServedInfo; /** Pemakaian panggilan perbaikan yang gagal tetapi sudah diproses/ditagih penyedia (jawaban kosong); null bila tidak ada data. */ failed?: ServedInfo };
export type Decided =
  | { kind: "jawab"; /** Kartu Program yang dipakai jawaban (program yang dinyatakan model): dinilai ulang di titik komit (G4I-06). */ card?: { cardId: string; versionNo: number } | null; /** G4R-02 (D-55): teks model menyatakan pendaftaran masih dibuka ⇒ status buka program/kode_batch/skema ini DIHITUNG ULANG di titik komit (`registrationClosedReason`). */ statusBuka?: OpenClaimRef | null; text: string; link: { kode: string; kodeBatch: string } | null; brief: { kode: string; kodeBatch: string | null } | null; runId: string | null; repairRunId: string | null; served: ServedInfo; repair?: RepairInfo | null; /** Data pelanggan TERVALIDASI dari jawaban ini (ADR-0036); pemanggil nyata menyimpannya, simulator/set uji tidak. */ facts?: CustomerFacts; /** Gerbang nama+kota (D-48): teks = permintaan resmi dari KODE (bukan teks model); pemanggil nyata menaikkan hitungan di transaksi yang sama dengan pencatatan pesan */ gate?: GateInfo }
  | { kind: "tahan"; reason: string; extra: Record<string, unknown>; model?: { data?: ModelSummaryData; ringkasan?: string }; runId: string | null; served: ServedInfo; /** Pemakaian panggilan jawaban yang GAGAL tetapi sudah diproses/ditagih penyedia (jawaban kosong); null bila tidak ada data. Bukan hasil model. */ failed?: ServedInfo; repair?: RepairInfo | null; /** Data pelanggan tervalidasi (bila ada) walau jawaban ditahan: nilai itu tetap diketik pelanggan. */ facts?: CustomerFacts }
  | { kind: "batas_biaya"; runId: string | null };

/** Model untuk keputusan ini: konfigurasi agent (bawaan) atau penimpaan eksplisit khusus `set_uji` (tervalidasi; tidak pernah jatuh diam-diam ke model lain). */
function pickModel(i: DecideInput): string {
  if (i.model === undefined) return resolveModel(i.rt.config.model);
  if (i.purpose !== "set_uji") throw new Error(`Penimpaan model hanya sah untuk purpose "set_uji" (purpose: ${i.purpose})`);
  const m = i.model.trim();
  if (!m || resolveModel(m) !== m) throw new Error("ID model penimpa tidak sah (kosong, terlalu panjang, atau karakter tidak diizinkan)");
  return m;
}

/**
 * Jejak baris jadwal yang membentuk scope/pilihan jawaban (G4I-06 R1): identitas (id, KODE, kode batch, skema), versi baris, dan nilai yang dapat terkirim (harga, DP, tautan, cut-off).
 * Urutan tidak berpengaruh. Penerbitan ulang tanpa perubahan isi menaikkan versi dan ikut dianggap berubah (konservatif; sama dengan penggantian versi terbit kartu).
 */
export function offerSignature(rows: readonly BatchRow[]): string {
  return JSON.stringify(rows.map((b) => [b.id, b.kode, b.batchCode, b.skema, b.version, b.priceText, b.dpText, b.registrationUrl, b.cutoffAt ? b.cutoffAt.getTime() : null]).sort((a, c) => String(a[0]).localeCompare(String(c[0]))));
}

/** Kalimat koreksi untuk perbaikan SATU kali (ditulis kode; tidak memuat isi pelanggan kecuali nama yang sudah tervalidasi pada sapaan). */
function correctionFor(rule: string, nama: string | null, known: CustomerFacts, sapaan: string, namaTanpaGelar: string | null = nama): string {
  // R70-05: sapaan yang ditetapkan KODE (sebutan pelanggan > tebakan model > Bapak/Ibu) dipakai sebagai petunjuk; kalimat dasar tidak berubah.
  if (rule === "sapaan_nama") return `menyebut nama pelanggan tanpa sapaan. Tulis ulang SATU objek JSON dengan isi yang sama, tetapi setiap kali menyebut nama pelanggan WAJIB didahului "Pak" atau "Bu" (mis. "Pak Andi", "Bu Rina"; bila jenis kelamin tidak jelas "Bapak/Ibu ${nama}"). Untuk nama ini gunakan "${sapaan} ${namaTanpaGelar ?? nama}"`;
  if (rule === "tanya_ulang") return `menanyakan kembali data pelanggan yang SUDAH diketahui atau yang sudah 2 kali diminta (${Object.keys(known).join(", ") || "-"}; nama dan kota tidak boleh diminta lagi bila gerbang selesai). Tulis ulang SATU objek JSON dengan isi yang sama, tanpa menanyakan data itu lagi; bila perlu bertanya, tanyakan SATU kelompok data lain yang belum diketahui, atau tanpa pertanyaan`;
  if (rule === "pertanyaan_bertumpuk") return `memuat pertanyaan yang meminta lebih dari satu kelompok data. Tulis ulang SATU objek JSON dengan isi yang sama, tetapi PALING BANYAK SATU pertanyaan yang meminta SATU kelompok data saja (nama + kota asal boleh bersama; jangan menambah jabatan, kualifikasi, tempat kerja, jumlah peserta, dll.)`;
  if (rule === "alamat_diumumkan") return `menyebut bahwa alamat akan disertakan/dikirim. Tulis ulang SATU objek JSON dengan isi yang sama tanpa menyebut alamat sama sekali (sistem yang menambahkan baris alamat); teks cukup menjawab bagian lain atau berisi satu pertanyaan lanjutan`;
  return `melanggar aturan gaya "${rule}". Tulis ulang SATU objek JSON dengan isi yang sama tetapi mematuhi batas gaya`;
}

export async function decideReply(i: DecideInput): Promise<Decided> {
  const { rt, ctx, now } = i;
  if (i.offerRows !== undefined && i.purpose !== "set_uji") throw new Error(`Jadwal penimpa hanya sah untuk purpose "set_uji" (purpose: ${i.purpose})`);
  if (i.extraCustomerTexts !== undefined && i.purpose !== "set_uji") throw new Error(`Teks riwayat tambahan hanya sah untuk purpose "set_uji" (purpose: ${i.purpose})`);
  const model = pickModel(i);
  const run = (messages: Array<{ role: "system" | "user" | "assistant"; content: string }>) => runCompletion({
    purpose: i.purpose, createdBy: i.createdBy ?? null, agentId: rt.agentId, agentVersionId: rt.versionId, sourceVersions: ctx.sourceVersions, provider: i.provider,
    request: { model, maxTokens: getEnv().AI_MAX_OUTPUT_TOKENS, temperature: 0.2, ...(getEnv().AI_REASONING_EFFORT ? { reasoningEffort: getEnv().AI_REASONING_EFFORT } : {}), messages },
  });
  // ── Panggilan model: penyamaran data + penjaga biaya terjadi di `runCompletion`; tidak ada percobaan ulang ──
  const out = await run([{ role: "system", content: ctx.system }, ...ctx.turns]);
  await i.onRun?.({ runId: out.runId });
  const served: ServedInfo = out.result.ok ? { model: out.result.servedModel, provider: out.result.servedProvider, promptTokens: out.result.usage.promptTokens, completionTokens: out.result.usage.completionTokens, costUsd: out.result.usage.costUsd, latencyMs: out.result.latencyMs } : null;
  const failed: ServedInfo = !out.result.ok && out.result.usage
    ? { model: out.result.servedModel ?? null, provider: out.result.servedProvider ?? null, promptTokens: out.result.usage.promptTokens, completionTokens: out.result.usage.completionTokens, costUsd: out.result.usage.costUsd, latencyMs: out.result.latencyMs }
    : null;
  let repair: RepairInfo | null = null;
  const customerTexts = ctx.turns.filter((t) => t.role === "user").map((t) => t.content);
  let derived: CustomerFacts = {};
  const hold = (reason: string, extra: Record<string, unknown> = {}, model?: { data?: ModelSummaryData; ringkasan?: string }): Decided => ({ kind: "tahan", reason, extra: { runId: out.runId, ...extra }, model, runId: out.runId, served, failed, repair, facts: derived });
  if (!out.result.ok) {
    if (out.result.category === "anggaran") return { kind: "batas_biaya", runId: out.runId };
    return hold(`galat_model:${out.result.category}`);
  }
  const decision = parseModelOutput(out.result.text);
  if (decision.kind === "tidak_valid") return hold(`keluaran_tidak_valid:${decision.detail}`);
  if (decision.kind === "eskalasi") derived = deriveCustomerFacts({ nama: decision.data.nama, kota: decision.data.kota, kualifikasi: decision.data.kualifikasi }, customerTexts);
  if (decision.kind === "eskalasi") {
    // U7-01 (ADR-0037): alasan "lemah" pilihan model dinaikkan KODE menjadi `keluhan` bila pesan pelanggan yang SEDANG dijawab (pesan beruntun, D-43) memuat penanda keluhan yang kuat; alasan prioritas tidak pernah ditimpa.
    // Alasan asli model dan ID penanda (bukan isi chat) dicatat di metadata audit (AGENTS §9). Simulator dan set uji memakai kode yang sama.
    const rec = reconcileEscalationReason(decision.alasan, pendingCustomerTexts(ctx.turns));
    // G4I-05 (ADR-0042): alasan "lemah" pilihan model dinaikkan KODE juga ke `lead_b2b` (kelompok/lembaga/≥ 5 peserta, D-20) atau `minta_manusia`; prioritas lead_b2b > keluhan (U7-01) > minta_manusia.
    const up = upgradeWeakReason(rec, pendingCustomerTexts(ctx.turns));
    const alasanKode = up.reason === "tidak_dikenal" ? "default" : up.reason;
    return hold(`eskalasi_model:${alasanKode}`, up.overridden ? { alasanModel: up.modelReason === "tidak_dikenal" ? "default" : up.modelReason, penandaKeluhan: up.signals.complaint, penandaEskalasi: up.ids } : {}, { data: decision.data, ringkasan: decision.ringkasan }); // ringkasan HANYA ke ai_escalations.summary (izin), tidak ke metadata audit (AGENTS §9)
  }

  if (decision.kind === "jawab") {
    // G4I-05 (ADR-0042): model memutuskan `jawab`, tetapi pesan yang SEDANG dijawab (hanya pesan LAYAK: bukan history, setelah batas aktivasi ulang, umur sah D-26) memuat penanda kuat (permintaan manusia, keluhan KUAT U7-01, kelompok/lembaga D-20)
    // ⇒ KODE mengeskalasi dengan alasan yang benar; jawaban model dibuang (tidak dicatat, tidak dikirim). Alasan asli model = "jawab" dan ID penanda (bukan isi chat) dicatat di audit (AGENTS §9); data pelanggan yang sah tetap disimpan ke memori.
    // Keputusan `jawab` tidak memuat blok data: yang sudah dihitung kode (jumlah peserta terbesar, apa adanya) dibawa ke ringkasan eskalasi (izin), selebihnya "belum diberikan" (batas jujur ADR-0042 §6).
    const forced = enforceEscalationForAnswer(pendingCustomerTexts(ctx.turns));
    if (forced) {
      derived = deriveCustomerFacts({ nama: decision.namaPelanggan, kota: decision.kotaPelanggan, kualifikasi: decision.kualifikasiPelanggan }, customerTexts);
      return hold(`eskalasi_model:${forced.reason}`, { alasanModel: "jawab", penandaKeluhan: forced.signals.complaint, penandaEskalasi: forced.ids }, forced.jumlahPeserta ? { data: { jumlahPeserta: forced.jumlahPeserta } } : undefined);
    }
  }

  // ── Gerbang nama+kota (D-48): pelanggan baru yang nama/kotanya belum lengkap dan permintaannya belum 2× ⇒ yang terkirim HANYA teks permintaan dari KODE; teks model dibuang (tanpa harga/tanggal/tautan/alamat/brief) ──
  const gateOn = !!ctx.gate && gateConfigured(rt.config);
  let tutup: ("nama" | "kota")[] = [];
  if (gateOn && decision.kind === "jawab") {
    const dg = deriveCustomerFacts({ nama: decision.namaPelanggan, kota: decision.kotaPelanggan, kualifikasi: decision.kualifikasiPelanggan }, customerTexts);
    derived = dg;
    const knownG = mergeFacts(ctx.facts, dg);
    const g = composeGate({ config: rt.config, known: knownG, requests: ctx.gate!.requests, customerTexts, tebakanSapaan: decision.sapaanPelanggan });
    if (g) {
      const gf = guardFinal(g.text, buildScope([], false)); // teks resmi tetap melewati penjaga akhir (bukan batas gaya model)
      if (!gf.ok) return hold(`gerbang:teks_ditolak:${gf.rule}`);
      return { kind: "jawab", text: g.text, link: null, brief: null, runId: out.runId, repairRunId: null, served, repair: null, facts: dg, gate: g.info };
    }
    if (!knownG.nama || !knownG.kota) tutup = [...(knownG.nama ? [] : ["nama" as const]), ...(knownG.kota ? [] : ["kota" as const])]; // gerbang selesai (2×): nama/kota tidak diminta lagi
  }

  // ── penjaga keluaran: nilai harga/tautan hanya dari baris terbuka KODE yang dinyatakan model ──
  const card = decision.program ? rt.cards.find((c) => c.kode.some((k) => kodeSama(k, decision.program!))) : undefined;
  const sampleOk = getEnv().APP_ENV !== "production";
  const offer = !card ? [] : i.offerRows ? selectOfferable(i.offerRows, decision.program!, now, { allowSample: sampleOk }) : await listOfferableBatches(decision.program!, now, { allowSample: sampleOk });
  const narrowTo = (rows: readonly BatchRow[]) => rows
    .filter((b) => !decision.kodeBatch || kodeSama(b.batchCode, decision.kodeBatch))
    .filter((b) => !decision.skema || (b.skema ?? "").trim().toLowerCase() === decision.skema.trim().toLowerCase());
  const narrowed = narrowTo(offer);
  const noPrice = card?.priceRule === "TANPA_HARGA";
  const scope = buildScope(narrowed, !!card && !noPrice);
  // Sapaan D-38: nama yang dinyatakan model harus sah dan benar-benar diketik pelanggan; bila tidak ⇒ tahan (jangan menebak nama dari nomor/profil).
  const nama = decision.namaPelanggan ?? null;
  if (nama) {
    if (!isValidCustomerName(nama)) return hold("sapaan:nama_tidak_sah");
    if (!nameInCustomerText(nama, customerTexts) && nama.toLowerCase() !== (ctx.facts.nama ?? "").toLowerCase()) return hold("sapaan:nama_bukan_dari_pelanggan"); // nama dari memori (sudah tervalidasi di giliran lalu) sah walau pesan aslinya lewat dari batas giliran
  }
  // U19P-01 (ADR-0036): data pelanggan yang diusulkan model disaring KODE (harus tampil di pesan pelanggan); yang sah ikut disimpan pemanggil nyata dan dipakai penjaga `tanya_ulang`.
  derived = deriveCustomerFacts({ nama, kota: decision.kotaPelanggan, kualifikasi: decision.kualifikasiPelanggan }, customerTexts);
  const known = mergeFacts(ctx.facts, derived);
  const namaCek = nama; // sapaan Pak/Bu ditegakkan untuk nama yang dinyatakan model pada giliran ini (prompt: isi nama_pelanggan setiap kali pelanggan sudah menyebut nama); nama memori saja tidak dipakai agar nama sepadan kata biasa ("Hari") tidak menahan jawaban jadwal
  // G4I-03 + D-55 (ADR-0044): fakta yang SAH untuk tanggal dan tempat pelaksanaan = baris terpilih (di `scope`), lokasi/nama Kartu Program yang dibahas, alamat kantor resmi. Tanggal dan kota yang DIKETIK
  // pelanggan (juga catatan "Riwayat" set uji) BUKAN sumber sah jadwal/lokasi: model tidak boleh membenarkan "5 Maret di Surabaya kan?" bila jadwal terbit berkata lain. Kota pelanggan (memori/ketikan) hanya
  // sah sebagai KOTA ASAL dalam konteks asal yang dapat dipastikan kode ("Pak Andi dari Kota Surabaya"); bila tidak pasti ⇒ ditahan.
  // Nama pelanggan dari memori (sah walau pesan aslinya lewat dari batas giliran) dikecualikan dari penjaga fakta bila disebut bersapaan ("Bu Mei"), agar nama yang kebetulan nama bulan/kota tidak ditahan; nama TIDAK menjadi sumber sah tanggal/tempat.
  // G4R-02 (D-55): status pendaftaran DIHITUNG KODE (dinilai `checkRegistrationStatus` di bawah): terbuka hanya bila model menyatakan program yang ada di kartu yang diizinkan DAN ada baris yang boleh ditawarkan (terbit, Buka, cut-off > waktu server) untuk
  // program/kode_batch/skema itu. Model yang tidak mengisi `program`, kartu yang tidak lagi ada di runtime, jadwal ditutup, atau cut-off lewat ⇒ "masih dibuka" ditahan.
  const pendaftaranTerbuka = !!card && narrowed.length > 0;
  const guardOpts = { nama: namaCek, known, tutup, sertakanAlamat: decision.sertakanAlamat, fakta: { customerOriginTexts: [...customerTexts, ...(i.extraCustomerTexts ?? [])], nama: known.nama ?? null, kartuLokasi: card?.lokasi ?? null, kartuNama: card?.nama ?? null, kartuTeks: card?.sourceText ? withoutBriefTemplate(card.sourceText) : null, alamatKantor: rt.config.alamatKantor, knownKota: known.kota ?? null } };
  let teks = decision.teks;
  let v = teks ? guardAnswer(teks, rt.config, scope, guardOpts) : ({ ok: true } as const);
  let repairRunId: string | null = null;
  if (!v.ok && FIXABLE_RULES.has(v.rule)) {
    // Perbaikan SATU kali untuk pelanggaran gaya: satu panggilan model lagi (penjaga biaya tetap berlaku); selain itu langsung eskalasi.
    const fix = await run([
      { role: "system", content: ctx.system }, ...ctx.turns, { role: "assistant", content: out.result.text },
      { role: "system", content: `KOREKSI SISTEM: jawaban di atas ${correctionFor(v.rule, namaCek, known, namaCek ? salutationFor(namaCek.replace(/^(?:pak|bapak|bpk|mas|bu|ibu|mbak|mba)\s+/i, ""), customerTexts, decision.sapaanPelanggan) : "Bapak/Ibu", namaCek ? namaCek.replace(/^(?:pak|bapak|bpk|mas|bu|ibu|mbak|mba)\s+/i, "") : null)}; jangan mengubah program, kode_batch, skema, atau pilihan tautan/brief.` },
    ]);
    repairRunId = fix.runId;
    repair = { runId: fix.runId, served: fix.result.ok ? { model: fix.result.servedModel, provider: fix.result.servedProvider, promptTokens: fix.result.usage.promptTokens, completionTokens: fix.result.usage.completionTokens, costUsd: fix.result.usage.costUsd, latencyMs: fix.result.latencyMs } : null };
    if (!fix.result.ok && fix.result.usage) repair.failed = { model: fix.result.servedModel ?? null, provider: fix.result.servedProvider ?? null, promptTokens: fix.result.usage.promptTokens, completionTokens: fix.result.usage.completionTokens, costUsd: fix.result.usage.costUsd, latencyMs: fix.result.latencyMs };
    await i.onRun?.({ repairRunId: fix.runId });
    if (fix.result.ok) {
      const d2 = parseModelOutput(fix.result.text);
      if (d2.kind === "jawab" && d2.teks) {
        const v2 = guardAnswer(d2.teks, rt.config, scope, guardOpts); // nama TERVERIFIKASI dari jawaban pertama tetap ditegakkan pada perbaikan
        if (v2.ok) { teks = d2.teks; v = v2; } else v = v2;
      }
    }
    // G4I-06 R1 (ADR-0040 tambahan): baris jadwal di atas dibaca SEBELUM panggilan perbaikan, sedangkan scope, `pick`, harga, tautan, dan cut-off dibentuk dari bacaan itu. Selama panggilan kedua
    // (hingga OPENROUTER_TIMEOUT_MS) pemilik dapat menutup/mengubah/menerbitkan ulang baris itu, atau cut-off lewat. Jawaban yang lolos dibaca ULANG pada keadaan terbaru: identitas, versi, harga, DP,
    // tautan, dan cut-off baris terpilih harus SAMA; kalau tidak ⇒ tahan (eskalasi) tanpa mengirim. Baris yang disuntik (`offerRows`, hanya set uji) tidak berubah di tengah jalan: tidak dibaca ulang.
    if (v.ok && card && !i.offerRows) {
      const terbaru = narrowTo(await listOfferableBatches(decision.program!, i.clock ? i.clock() : now, { allowSample: sampleOk }));
      if (offerSignature(terbaru) !== offerSignature(narrowed)) return hold("jadwal_berubah_saat_perbaikan", { program: decision.program, repairRunId });
    }
  }
  if (!v.ok) {
    // Model menulis persyaratan sendiri padahal kolom persyaratan kartu KOSONG: tidak ada sumber resmi ⇒ eskalasi di_luar_knowledge (sama dengan `sertakan_persyaratan` pada kolom kosong), bukan eskalasi default.
    if (v.rule === "persyaratan_dari_model" && card && !(card.persyaratan ?? "").trim()) return hold("persyaratan:kosong", { program: decision.program, ...(repairRunId ? { repairRunId } : {}) });
    return hold(`validasi:${v.rule}`, repairRunId ? { repairRunId } : {});
  }

  const pick = scope.valuesAllowed && narrowed.length === 1 ? narrowed[0]! : null;
  let finalText = teks;
  // Persyaratan resmi (G4I-03; D-48: persyaratan dulu, harga/tautan paling akhir ⇒ SEBELUM brief): disisipkan KODE dari kolom persyaratan Kartu Program aktif; model tidak pernah menulis isinya (penjaga menahan klaim persyaratan tulisan model). Kolom kosong ⇒ tahan → eskalasi di_luar_knowledge.
  if (decision.sertakanPersyaratan) {
    if (!card) return hold("persyaratan:program_tidak_diizinkan");
    const req = (card.persyaratan ?? "").replace(/\n{3,}/g, "\n\n").trim();
    if (!req) return hold("persyaratan:kosong", { program: decision.program });
    const pv = guardComposed(`Persyaratan: ${req}`, scope); // teks pemilik (kartu): aturan isi, bukan batas gaya
    if (!pv.ok) return hold(`persyaratan_validasi:${pv.rule}`, { program: decision.program });
    finalText = finalText ? `${finalText}\nPersyaratan: ${req}` : `Persyaratan: ${req}`;
  }
  let brief: { kode: string; kodeBatch: string | null } | null = null;
  if (decision.kirimBrief) {
    if (!card) return hold("brief:program_tidak_diizinkan");
    if (!noPrice && !pick) return hold(scope.ambiguous ? "brief:batch_ambigu" : "brief:jadwal_tidak_layak", { program: decision.program });
    // D-54/G4I-20: penanda `{… dari bagian N}` (kartu TOT) diisi dari teks Kartu Program aktif yang sama (versi terbit); data tidak ada ⇒ gagal ⇒ eskalasi.
    const r = renderBrief(card.brief, noPrice ? null : pick, { sourceText: card.sourceText });
    if (!r.ok) return hold(`brief:${r.reason}`, { program: decision.program });
    const bv = guardComposed(r.text, scope);
    if (!bv.ok) return hold(`brief_validasi:${bv.rule}`, { program: decision.program });
    finalText = finalText ? `${finalText}\n\n${r.text}` : r.text; // sesudah teks model dan (bila ada) baris persyaratan
    brief = { kode: card.kode[0] ?? decision.program!, kodeBatch: pick?.batchCode ?? null };
  }
  let link: { kode: string; kodeBatch: string } | null = null;
  if (decision.sertakanTautan) {
    if (!card) return hold("tautan:program_tidak_diizinkan");
    if (noPrice) return hold("tautan:tanpa_harga", { program: decision.program });
    if (!pick) return hold(scope.ambiguous ? "tautan:batch_ambigu" : "tautan:jadwal_tidak_layak", { program: decision.program });
    const url = pick.registrationUrl ? validateRegistrationUrl(pick.registrationUrl) : null;
    if (!url || !url.ok || !url.value) return hold("tautan:jadwal_tidak_layak", { program: decision.program });
    finalText = `${finalText}\nLink pendaftaran: ${url.value}`;
    link = { kode: pick.kode, kodeBatch: pick.batchCode };
  }
  // Alamat kantor resmi (ADR-0030): disisipkan KODE dari konfigurasi agent; model tidak pernah menulis/menerimanya. Tanpa alamat terkonfigurasi ⇒ tahan (eskalasi).
  if (decision.sertakanAlamat) {
    const alamat = rt.config.alamatKantor.trim();
    if (!alamat) return hold("alamat:belum_diatur");
    finalText = `${finalText}\nAlamat kantor: ${alamat}`;
  }
  // G4R-02 (D-55; ADR-0044 §4.2): pernyataan "masih dibuka" pada teks MODEL hanya bila status buka dihitung kode terbuka. Sesudah tautan/brief/persyaratan agar alasan yang lebih spesifik didahulukan.
  // P104-1 (ADR-0044 §10): status "terbuka" per PROGRAM tidak cukup bila teks menyebut kode batch yang tutup ("Pendaftaran batch B-1 masih dibuka." saat B-1 tutup, B-2 buka, `kode_batch` kosong). Kode batch program itu
  // yang tidak boleh ditawarkan dibaca dari SEMUA baris program (bukan hanya baris terbuka yang dilihat model) dan hanya bila teks memuat pernyataan buka dan program terbuka (selain itu aturan lama sudah menahan).
  if (teks) {
    const tutup = pendaftaranTerbuka && containsRegistrationOpenClaim(teks)
      ? closedBatchCodes(i.offerRows ?? await listBatchesByKode(decision.program!), decision.program!, i.clock ? i.clock() : now, { allowSample: sampleOk })
      : [];
    const st = checkRegistrationStatus(teks, pendaftaranTerbuka, tutup);
    if (!st.ok) return hold(`validasi:${st.rule}`, { ...(decision.program ? { program: decision.program } : {}), ...(st.detail ? { batchTutupDisebut: st.detail } : {}), ...(repairRunId ? { repairRunId } : {}) });
  }
  // Batas teks WhatsApp (4096): pesan yang melewatinya akan ditolak Meta tanpa eskalasi ⇒ tahan sekarang agar tereskalasi (mis. persyaratan panjang + brief + tautan).
  if (finalText.length > MAX_WA_TEXT) return hold("teks_terlalu_panjang", { panjang: finalText.length });
  // Pemeriksaan akhir atas SELURUH teks (nilai selain dari baris terpilih tidak boleh ada).
  const fin = guardFinal(finalText, scope);
  if (!fin.ok) return hold(`validasi_akhir:${fin.rule}`);
  // G4R-02: pernyataan buka yang lolos (status terbuka saat keputusan) dibawa ke titik komit untuk dihitung ulang pada keadaan terbaru (jadwal ditutup / cut-off lewat sesudah keputusan ⇒ tahan).
  // P104-1: kode batch YANG BOLEH ditawarkan namun disebut pada kalimat berpernyataan buka ikut dibawa ke titik komit (batch yang disebut harus masih buka walau `kode_batch` kosong dan batch lain tetap buka).
  const statusBuka: OpenClaimRef | null = teks && containsRegistrationOpenClaim(teks) && card
    ? { kode: decision.program!, kodeBatch: decision.kodeBatch ?? null, skema: decision.skema ?? null, disebut: openClaimBatchMentions(teks, offer.map((b) => b.batchCode).filter((c) => c.trim() !== "")) }
    : null;
  return { kind: "jawab", card: card ? { cardId: card.cardId, versionNo: card.versionNo } : null, statusBuka, text: finalText, link, brief, runId: out.runId, repairRunId, served, repair, facts: derived };
}
