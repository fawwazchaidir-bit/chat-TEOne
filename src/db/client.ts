import { Pool } from "pg";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./schema";
import { getEnv } from "@/lib/env";

export type Db = NodePgDatabase<typeof schema>;
/** Executor bisa berupa koneksi biasa atau transaksi. */
export type Executor = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];

const g = globalThis as unknown as { __teonePool?: Pool; __teoneDb?: Db };

function getPool(): Pool {
  if (!g.__teonePool) {
    g.__teonePool = new Pool({
      connectionString: getEnv().DATABASE_URL, // role `teone_app`: tanpa DDL, tanpa UPDATE/DELETE di audit_log
      max: 10,
      idleTimeoutMillis: 30_000,
      // Timezone sesi selalu UTC; zona waktu bisnis (Asia/Jakarta) diterapkan di lapisan tampilan.
      options: "-c timezone=UTC -c statement_timeout=15000",
    });
    g.__teonePool.on("error", (e) => console.error("pg pool error:", e.message));
  }
  return g.__teonePool;
}

export function getDb(): Db {
  if (!g.__teoneDb) g.__teoneDb = drizzle(getPool(), { schema });
  return g.__teoneDb;
}

export async function closeDb() {
  if (g.__teonePool) {
    await g.__teonePool.end();
    g.__teonePool = undefined;
    g.__teoneDb = undefined;
  }
}

/** Kode SQLSTATE kustom yang dilempar trigger database (lihat drizzle/0001_*). */
export const PG_ERR = {
  CHANNEL_LIMIT: "TE001", LAST_SUPER_ADMIN: "TE002", LIMIT_BELOW_ACTIVE: "TE003",
  // Tahap 4 (migrasi 0008): versi terbit tidak berubah · agent masih dipakai · penempatan tidak sah · aktivasi tanpa versi terbit · sumber agent pada versi non-draft
  VERSION_IMMUTABLE: "TE010", AGENT_IN_USE: "TE011", PLACEMENT_INVALID: "TE012", ACTIVE_NEEDS_PUBLISHED: "TE013", SOURCES_LOCKED: "TE014",
  // Tahap 4 (migrasi 0009, JADWAL AKTIF): versi baris naik tepat 1 · KODE program tidak berubah · hanya baris draft yang dapat dihapus. (TE015–TE018 = Tahap 5, di bawah.)
  BATCH_VERSION_BUMP: "TE020", BATCH_KODE_IMMUTABLE: "TE021", BATCH_ONLY_DRAFT_DELETE: "TE022",
  // Tahap 4 (migrasi 0010): data penawaran pada baris jadwal TERBIT tidak berubah selagi terbit; baris tutup tidak dibuka lagi tanpa terbit ulang.
  BATCH_TERBIT_LOCKED: "TE023",
  // Tahap 4 butir 7 (migrasi 0011): catatan pemakaian AI (`ai_runs`) hanya bertambah; satu-satunya perubahan sah = `berjalan` → `ok`/`gagal` sekali.
  AI_RUN_LOCKED: "TE030",
  // Tahap 4 butir 8 (migrasi 0012): catatan batas biaya (`ai_budget_trips`) tidak dihapus, identitasnya tidak berubah, ack/selesai diisi sekali.
  AI_BUDGET_TRIP_LOCKED: "TE031",
  AI_ESCALATION_LOCKED: "TE032",
  // Tahap 4 D-42 (migrasi 0016): catatan notifikasi eskalasi tidak dihapus, identitasnya tetap, status hanya maju.
  AI_ESCALATION_NOTIFICATION_LOCKED: "TE033",
  // Tahap 5 (migrasi 0021): label tertukar antarchannel · rujukan pipeline tidak sah · alasan gagal wajib/tidak sah · versi harus naik 1 (tidak menimpa diam-diam)
  LABEL_CHANNEL_MISMATCH: "TE015", PIPELINE_REF_INVALID: "TE016", FAIL_REASON_REQUIRED: "TE017", VERSION_BUMP_REQUIRED: "TE018",
} as const;

export function pgErrorCode(e: unknown): string | undefined {
  let cur: unknown = e;
  // drizzle membungkus error driver di `cause`
  for (let i = 0; i < 4 && cur; i++) {
    const code = (cur as { code?: string }).code;
    if (typeof code === "string") return code;
    cur = (cur as { cause?: unknown }).cause;
  }
  return undefined;
}
