"use client";
/** Pengaturan notifikasi eskalasi ke staf (D-42; ADR-0025): konfigurasi organisasi (Super Admin) dan penerima per tim (`team.manage`). Nomor staf selalu tersamar. */
import { useState } from "react";
import { Feedback, useAction } from "./client";

const REASONS: [string, string][] = [["lead_b2b", "Lead kelompok/lembaga (wajib)"], ["keluhan", "Keluhan (wajib)"], ["minta_manusia", "Minta berbicara dengan manusia"], ["komersial", "Diskon/nego/cicilan/refund"], ["waitlist", "Tidak ada jadwal terbuka"], ["bantuan_pendaftaran", "Bantuan pendaftaran"], ["di_luar_knowledge", "Di luar knowledge"], ["tanya_identitas", "Bertanya bot/AI"], ["batas_balasan_ai", "Batas balasan AI"], ["haccp_akhir", "Akhir alur HACCP dapur"], ["default", "Alasan lain"]];
const REQUIRED = new Set(["lead_b2b", "keluhan"]);

export function EscalationNotifyForm({ channels, channelId, template, language, reasons, canEdit }: { channels: { id: string; name: string }[]; channelId: string | null; template: string | null; language: string; reasons: string[]; canEdit: boolean }) {
  const a = useAction();
  const [f, setF] = useState({ channelId: channelId ?? "", template: template ?? "", language, reasons });
  const configured = !!channelId && !!template;
  return (
    <form className="card" onSubmit={(e) => { e.preventDefault(); void a.run("PATCH", "/api/v1/org-settings", { escalationNotifyChannelId: f.channelId || null, escalationNotifyTemplate: f.template.trim() || null, escalationNotifyLanguage: f.language, escalationNotifyReasons: f.reasons }, { success: "Pengaturan notifikasi eskalasi disimpan." }); }}>
      <h3>Notifikasi eskalasi ke staf tim (D-42) {configured ? <span className="badge ok">Dikonfigurasi</span> : <span className="badge bad">BELUM dikonfigurasi</span>}</h3>
      <p className="small muted">Wajib sebelum AI dinyalakan untuk pelanggan nyata: staf tim tujuan diberi tahu lewat WhatsApp (pesan template resmi) saat ada eskalasi. Isi pesan hanya alasan, nama tim, dan referensi pendek — <strong>tanpa nama/nomor pelanggan dan tanpa isi chat</strong>. Di staging/non-production hanya terkirim ke daftar penerima uji.</p>
      <div className="row">
        <div><label htmlFor="enc">Channel pengirim</label><select id="enc" disabled={!canEdit} value={f.channelId} onChange={(e) => setF({ ...f, channelId: e.target.value })}><option value="">— belum dipilih —</option>{channels.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select><div className="small muted">Nomor WhatsApp resmi yang mengirim notifikasi (bukan Admisi/Hotline sebelum Tahap 9).</div></div>
        <div><label htmlFor="ent">Nama template Meta</label><input id="ent" disabled={!canEdit} value={f.template} placeholder="eskalasi_tim" pattern="[a-z0-9_]{1,100}" onChange={(e) => setF({ ...f, template: e.target.value })} /><div className="small muted">Template kategori utility yang SUDAH disetujui Meta, 3 variabel badan: {"{{1}}"} alasan, {"{{2}}"} tim, {"{{3}}"} referensi.</div></div>
        <div><label htmlFor="enl">Kode bahasa template</label><input id="enl" disabled={!canEdit} value={f.language} pattern="[a-z]{2}(_[A-Z]{2})?" onChange={(e) => setF({ ...f, language: e.target.value })} /></div>
      </div>
      <fieldset><legend className="small">Alasan eskalasi yang diberitahukan</legend>
        {REASONS.map(([k, l]) => <label key={k} className="check"><input type="checkbox" disabled={!canEdit || REQUIRED.has(k)} checked={f.reasons.includes(k)} onChange={(e) => setF({ ...f, reasons: e.target.checked ? [...f.reasons, k] : f.reasons.filter((x) => x !== k) })} /> {l}</label>)}
      </fieldset>
      <Feedback error={a.error} ok={a.ok} />
      {canEdit ? <p><button type="submit" disabled={a.pending}>Simpan notifikasi eskalasi</button></p> : <p className="small muted">Hanya Super Admin yang dapat mengubah.</p>}
    </form>
  );
}

export type NotifyContactLite = { id: string; label: string; number: string; active: boolean };
export function NotifyContactsPanel({ teamId, contacts }: { teamId: string; contacts: NotifyContactLite[] }) {
  const a = useAction();
  const [f, setF] = useState({ label: "", number: "" });
  return (
    <div style={{ marginTop: ".6rem" }}>
      <strong>Penerima notifikasi eskalasi (WhatsApp)</strong>
      <p className="small muted">Nomor dengan kode negara (mis. 62812…). Staf menerima pesan template saat ada eskalasi untuk tim ini. Nomor ditampilkan tersamar dan tidak dapat dihapus, hanya dinonaktifkan.</p>
      {contacts.length === 0 && <div className="small muted">Belum ada penerima. <strong>Tanpa penerima, eskalasi lead/keluhan memunculkan peringatan.</strong></div>}
      <ul className="small" style={{ margin: ".2rem 0 .4rem 1rem", padding: 0 }}>
        {contacts.map((c) => (
          <li key={c.id}>{c.label} · {c.number} {c.active ? "" : <span className="muted">(nonaktif)</span>}{" "}
            <button type="button" className="secondary auto" disabled={a.pending} onClick={() => void a.run("PATCH", `/api/v1/teams/${teamId}/notify-contacts/${c.id}`, { active: !c.active })}>{c.active ? "Nonaktifkan" : "Aktifkan"}</button></li>
        ))}
      </ul>
      <div className="row">
        <div><label htmlFor={`ncl-${teamId}`}>Nama staf</label><input id={`ncl-${teamId}`} maxLength={80} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} /></div>
        <div><label htmlFor={`ncn-${teamId}`}>Nomor WhatsApp</label><input id={`ncn-${teamId}`} inputMode="tel" autoComplete="off" value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} /></div>
      </div>
      <Feedback error={a.error} ok={a.ok} />
      <p><button type="button" className="auto" disabled={a.pending || !f.label.trim() || !f.number.trim()} onClick={() => void a.run("POST", `/api/v1/teams/${teamId}/notify-contacts`, f, { success: "Penerima ditambahkan.", onOk: () => setF({ label: "", number: "" }) })}>Tambah penerima</button></p>
    </div>
  );
}
