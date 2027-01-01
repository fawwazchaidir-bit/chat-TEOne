import { AI_USAGE_NOTICE, type AiUsagePage, type Seg } from "./ai-usage-notice-text";

/**
 * Banner "pemakaian sumber oleh AI" (ADR-0052). Tanpa state dan tanpa pembacaan flag: `aiAnswersOn` berasal dari SERVER (`page.tsx` memanggil `isFeatureEnabled("ai_answers")`), sehingga banner
 * mengikuti nilai flag saat halaman dimuat. Menyala = penjelasan SYARAT, bukan bukti AI sedang menjawab; teksnya ada di `ai-usage-notice-text.ts` (diuji unit).
 */
function Part({ seg }: { seg: Seg }) {
  if (typeof seg === "string") return <>{seg}</>;
  if ("b" in seg) return <strong>{seg.b}</strong>;
  if ("i" in seg) return <em>{seg.i}</em>;
  return <code className="mono">{seg.code}</code>;
}

export function AiUsageNotice({ page, aiAnswersOn }: { page: AiUsagePage; aiAnswersOn: boolean }) {
  const segs = AI_USAGE_NOTICE[page][aiAnswersOn ? "menyala" : "mati"];
  return (
    <div className="notice info" role="status">
      {segs.map((seg, i) => <Part key={i} seg={seg} />)}
    </div>
  );
}
