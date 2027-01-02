"use client";
import { useEffect, useRef } from "react";
import { AI_USAGE_DETAIL, AI_USAGE_LEAD, AI_USAGE_NOTICE, AI_USAGE_SUMMARY_LABEL, type AiUsagePage, type Seg } from "./ai-usage-notice-text";

/**
 * Banner "pemakaian sumber oleh AI" (ADR-0052). Tanpa state React dan tanpa pembacaan flag: `aiAnswersOn` berasal dari SERVER (`page.tsx` memanggil `isFeatureEnabled("ai_answers")`), sehingga banner
 * mengikuti nilai flag saat halaman dimuat. Menyala = penjelasan SYARAT, bukan bukti AI sedang menjawab; teksnya ada di `ai-usage-notice-text.ts` (diuji unit).
 *
 * LIPAT UNTUK HP (keadaan menyala saja; keadaan mati tetap satu paragraf): kalimat utama (`AI_USAGE_LEAD`) SELALU terlihat di luar `<details>`; syarat rinci (`AI_USAGE_DETAIL`) ada di dalam `<details>`
 * di bawah `<summary>` "Syarat selengkapnya". Teks penuh tidak berubah sedikit pun (LEAD + DETAIL = teks lama; dikunci unit).
 *  • Server merender `<details open>` sehingga HTML awal memuat teks penuh dan keadaan awal sama di server dan di klien (tanpa ketidakcocokan hidrasi).
 *  • Sesudah mount, rincian MENGIKUTI lebar layar: terbuka di layar lebar (>= 641px), tertutup di layar sempit (HP), dan berubah mengikuti perubahan ukuran layar (mis. HP diputar) — HANYA selama pengguna belum
 *    mengklik ringkasan. Begitu pengguna membuka/menutup sendiri, pilihannya tidak pernah ditimpa lagi.
 *  • Supaya tidak berkedip (terbuka lalu menutup) di layar sempit sebelum skrip klien siap, `globals.css` menyembunyikan rincian di layar sempit sampai atribut `data-siap` dipasang oleh efek di bawah ini — HANYA bila skrip aktif
 *    (`@media (scripting: enabled)`), jadi pembaca tanpa skrip tetap melihat teks penuh. Batas: bila skrip aktif tetapi hidrasi gagal, rincian tetap tersembunyi di HP sampai halaman dimuat ulang (ADR-0053).
 *    Batas 641px di CSS HARUS sama dengan `LAYAR_LEBAR`.
 */
const LAYAR_LEBAR = "(min-width: 641px)";

function Part({ seg }: { seg: Seg }) {
  if (typeof seg === "string") return <>{seg}</>;
  if ("b" in seg) return <strong>{seg.b}</strong>;
  if ("i" in seg) return <em>{seg.i}</em>;
  return <code className="mono">{seg.code}</code>;
}

function Segs({ segs }: { segs: readonly Seg[] }) {
  return <>{segs.map((seg, i) => <Part key={i} seg={seg} />)}</>;
}

function NoticeMenyala({ page }: { page: AiUsagePage }) {
  const rinci = useRef<HTMLDetailsElement>(null);
  const diubahPengguna = useRef(false);
  useEffect(() => {
    const el = rinci.current;
    if (!el) return;
    const mq = window.matchMedia(LAYAR_LEBAR);
    const ikuti = () => { if (!diubahPengguna.current) el.open = mq.matches; };
    ikuti();
    el.dataset.siap = "";
    mq.addEventListener("change", ikuti);
    return () => mq.removeEventListener("change", ikuti);
  }, []);
  return (
    <div className="notice info" role="status">
      <Segs segs={AI_USAGE_LEAD[page]} />
      <details ref={rinci} className="ai-usage-rinci" open>
        <summary onClick={() => { diubahPengguna.current = true; }}>{AI_USAGE_SUMMARY_LABEL}</summary>
        <div><Segs segs={AI_USAGE_DETAIL[page]} /></div>
      </details>
    </div>
  );
}

export function AiUsageNotice({ page, aiAnswersOn }: { page: AiUsagePage; aiAnswersOn: boolean }) {
  if (aiAnswersOn) return <NoticeMenyala page={page} />;
  return (
    <div className="notice info" role="status">
      <Segs segs={AI_USAGE_NOTICE[page].mati} />
    </div>
  );
}
