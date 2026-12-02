/**
 * Peringatan eskalasi AI gagal dirutekan (Tahap 4 butir 12; ADR-0024) untuk banner Super Admin. Berada di modul `ai-agents` (bukan `automation`) agar layout aplikasi
 * TIDAK mengimpor barrel `automation`: barrel itu mendaftarkan subscriber pesan pelanggan pada saat dimuat, dan memuatnya dari bundel layout mendaftarkannya pada salinan
 * registri yang salah (jalur webhook tidak pernah memanggilnya). Dijaga tes `tahap4-struktur-units`.
 */
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";

/** Eskalasi yang GAGAL dirutekan dan masih menunggu manusia (AI Off 'eskalasi' pada versi yang sama, belum ada balasan admin/HP sejak eskalasi). */
export async function countFailedEscalations(): Promise<number> {
  const [r] = (await getDb().execute(sql`
    SELECT count(*)::int AS n FROM ai_escalations e JOIN conversations c ON c.id = e.conversation_id
    WHERE e.kind = 'eskalasi' AND e.routed = false AND c.ai_status = 'off' AND c.ai_off_reason = 'eskalasi' AND c.ai_version = e.ai_version_after
      AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.direction = 'keluar' AND m.source IN ('te_one','whatsapp_business_app') AND m.received_at >= e.created_at)`)).rows as { n: number }[];
  return r?.n ?? 0;
}
