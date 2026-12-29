import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";
import { E2E_ADMIN_URL, E2E_CUSTOMER, E2E_DB, E2E_FU_CUSTOMER_A, E2E_FU_CUSTOMER_B, E2E_G4_CUSTOMER, E2E_G7_CUSTOMER_A, E2E_G7_CUSTOMER_B, E2E_G7_CUSTOMER_C, E2E_ENV, E2E_OWNER_URL, E2E_PHONE_ID, E2E_SYNC_CHANNEL, E2E_SYNC_CUSTOMER, E2E_SYNC_PHONE_ID, E2E_SYNC_WABA, E2E_T6_CUSTOMER_A, E2E_T6_CUSTOMER_B, E2E_WABA, FIXTURE_FILE } from "./env";

export const E2E_SA = { email: "superadmin@e2e.contoh.test", name: "Super Admin E2E", password: "Sandi-E2E-Super-Admin-1" };
export const E2E_KEMITRAAN = { email: "kemitraan@e2e.contoh.test", name: "Penguji Kemitraan E2E", password: "Sandi-E2E-Kemitraan-Uji-1" };
export const E2E_HOTLINE = { email: "hotline@e2e.contoh.test", name: "Admin Hotline E2E", password: "Sandi-E2E-Hotline-Admin-1" };
// Tahap 3: dua admin inbox pada channel Kemitraan (untuk uji kerja bersama) dan satu pengguna kill switch (tanpa 2FA agar E2E tidak bergantung pada TOTP).
export const E2E_INBOX1 = { email: "inbox1@e2e.contoh.test", name: "Admin Inbox Satu", password: "Sandi-E2E-Inbox-Satu-1" };
export const E2E_INBOX2 = { email: "inbox2@e2e.contoh.test", name: "Admin Inbox Dua", password: "Sandi-E2E-Inbox-Dua-1" };
// S-12: Super Admin KHUSUS uji sinkronisasi (mendaftarkan 2FA-nya sendiri di spec); E2E_SA tetap milik G1 (urutan 2FA-nya tidak boleh terganggu).
export const E2E_SYNC_SA = { email: "syncsa@e2e.contoh.test", name: "Super Admin Sinkron E2E", password: "Sandi-E2E-Sinkron-Super-1" };
// Tahap 4 butir 3, 5, dan 6: pengelola Kartu Program, Jadwal Aktif, Knowledge, dan AI Agents (izin GLOBAL: kelola + terbitkan; agent.place berlaku semua channel).
export const E2E_KARTU = { email: "kartu@e2e.contoh.test", name: "Pengelola Kartu E2E", password: "Sandi-E2E-Kartu-Jadwal-1" };
// Tahap 5: pengelola label/pipeline/laporan dengan semua izin Tahap 5 di semua channel (+ audit) — dipakai spec G6.
export const E2E_PENGELOLA = { email: "pengelola@e2e.contoh.test", name: "Pengelola Tahap 5 E2E", password: "Sandi-E2E-Pengelola-T5-1" };
// G5-06: pengguna dengan izin kelola peran (GLOBAL) untuk membuka /peran dan memeriksa penanda "Fitur belum menyala" (bukan Super Admin: tanpa 2FA).
export const E2E_PERAN = { email: "peran@e2e.contoh.test", name: "Pengelola Peran E2E", password: "Sandi-E2E-Pengelola-Peran-1" };
export const E2E_KILLER = { email: "killswitch@e2e.contoh.test", name: "Pengendali Kill Switch E2E", password: "Sandi-E2E-Kill-Switch-1" };
// Tahap 6 PR A (ADR-0045): pengirim template (bukan Super Admin: tanpa 2FA) dengan izin template.view/sync/send HANYA pada channel Kemitraan, dipakai spec tahap6-template.spec.ts.
export const E2E_TEMPLATE = { email: "template@e2e.contoh.test", name: "Pengirim Template E2E", password: "Sandi-E2E-Template-T6-1" };
// Tahap 6 PR B2 (ADR-0048): pengelola follow-up (bukan Super Admin: tanpa 2FA) dengan followup.manage (GLOBAL) dan followup.control + chat.view HANYA pada channel Kemitraan, dipakai spec tahap6-followup-ui.spec.ts.
export const E2E_FOLLOWUP = { email: "followup@e2e.contoh.test", name: "Pengelola Follow-up E2E", password: "Sandi-E2E-Follow-Up-T6-1" };

/** Membuat database E2E dari nol, migrasi, seed contoh, Super Admin (lewat jalur bootstrap CLI), dan satu Admin Hotline. */
export async function prepareE2eDatabase() {
  const admin = new Client({ connectionString: E2E_ADMIN_URL });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${E2E_DB} WITH (FORCE)`);
  for (const [role, pw, extra] of [["teone_owner", "owner_test_pw", ""], ["teone_app", "app_test_pw", "NOSUPERUSER NOCREATEDB NOCREATEROLE"]] as const) {
    const ex = await admin.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role]);
    if (ex.rowCount === 0) await admin.query(`CREATE ROLE ${role} LOGIN PASSWORD '${pw}' ${extra}`);
    else await admin.query(`ALTER ROLE ${role} PASSWORD '${pw}'`);
  }
  await admin.query(`CREATE DATABASE ${E2E_DB} OWNER teone_owner`);
  await admin.end();
  const db = new Client({ connectionString: E2E_ADMIN_URL.replace(/\/[^/]*$/, `/${E2E_DB}`) });
  await db.connect();
  await db.query("REVOKE CREATE ON SCHEMA public FROM PUBLIC; ALTER SCHEMA public OWNER TO teone_owner; GRANT USAGE ON SCHEMA public TO teone_app;");
  await db.end();

  Object.assign(process.env, E2E_ENV);
  const { runMigrations } = await import("../../scripts/migrate");
  await runMigrations(E2E_OWNER_URL, { quiet: true });
  const { seedSample } = await import("../../scripts/seed-sample");
  await seedSample();
  const { bootstrapSuperAdmin } = await import("../../scripts/bootstrap-super-admin");
  await bootstrapSuperAdmin(E2E_SA);

  const { getDb, closeDb } = await import("../../src/db/client");
  const { users, roles, userRoles, channels } = await import("../../src/db/schema");
  const { hashPassword } = await import("../../src/modules/auth/password");
  const { eq } = await import("drizzle-orm");
  const d = getDb();
  const [u] = await d.insert(users).values({ email: E2E_HOTLINE.email, name: E2E_HOTLINE.name, passwordHash: await hashPassword(E2E_HOTLINE.password), mustChangePassword: false }).returning({ id: users.id });
  const [role] = await d.select({ id: roles.id }).from(roles).where(eq(roles.name, "Admin Hotline"));
  await d.insert(userRoles).values({ userId: u!.id, roleId: role!.id });
  const chs = await d.select({ id: channels.id, name: channels.name }).from(channels);
  // Tahap 2: flag nyala, koneksi channel Kemitraan terpetakan, penerima uji, dan penguji khusus integrasi.
  const { channelConnections, testRecipients, featureFlagOverrides, roleGrants } = await import("../../src/db/schema");
  const kem = chs.find((c) => c.name === "Kemitraan — contoh")!;
  await d.insert(featureFlagOverrides).values({ key: "whatsapp_connector", enabled: true });
  await d.insert(channelConnections).values({ channelId: kem.id, wabaId: E2E_WABA, phoneNumberId: E2E_PHONE_ID });
  await d.insert(testRecipients).values({ label: "Peserta uji E2E", identityValue: E2E_CUSTOMER });
  await d.insert(testRecipients).values({ label: "Peserta uji G4 E2E", identityValue: E2E_G4_CUSTOMER }); // G4I-11: spec golden-g4-ai.spec.ts
  // S-12: channel coexistence tersendiri + pemetaan + penerima uji. Flag `history_sync` SENGAJA tidak dinyalakan di sini (spec menyalakan lalu mematikannya).
  // Bootstrap CLI hanya berlaku SEKALI (Super Admin pertama); Super Admin kedua khusus uji dibuat langsung (tanpa 2FA: spec mendaftarkannya lewat UI).
  await d.insert(users).values({ email: E2E_SYNC_SA.email, name: E2E_SYNC_SA.name, passwordHash: await hashPassword(E2E_SYNC_SA.password), isSuperAdmin: true, mustChangePassword: false });
  const [syncCh] = await d.insert(channels).values({ name: E2E_SYNC_CHANNEL, functionLabel: "Kemitraan", integrationKind: "cloud_api_coexistence", environment: "development", isSample: true }).returning({ id: channels.id });
  await d.insert(channelConnections).values({ channelId: syncCh!.id, wabaId: E2E_SYNC_WABA, phoneNumberId: E2E_SYNC_PHONE_ID });
  await d.insert(testRecipients).values({ label: "Peserta uji sinkron E2E", identityValue: E2E_SYNC_CUSTOMER });
  const [tr] = await d.insert(roles).values({ name: "Penguji Integrasi E2E" }).returning({ id: roles.id });
  await d.insert(roleGrants).values([
    { roleId: tr!.id, permission: "channel.view", scopeAll: false, channelIds: [kem.id] },
    { roleId: tr!.id, permission: "channel.manage", scopeAll: false, channelIds: [kem.id] },
    { roleId: tr!.id, permission: "integration.test", scopeAll: true, channelIds: [] },
  ]);
  const [ku] = await d.insert(users).values({ email: E2E_KEMITRAAN.email, name: E2E_KEMITRAAN.name, passwordHash: await hashPassword(E2E_KEMITRAAN.password), mustChangePassword: false }).returning({ id: users.id });
  await d.insert(userRoles).values({ userId: ku!.id, roleId: tr!.id });

  // ── Tahap 3: tim, admin inbox, pengendali kill switch. Flag `inbox` & `ai_simulation` SENGAJA tidak dinyalakan di sini: G1/G2 memeriksa kondisi
  //    "fitur mati"; spec G3 menyalakannya sendiri (beforeAll) dan mematikannya kembali (afterAll). `ai_simulation` tidak pernah menyala di production. ──
  const { teams, teamChannels, teamMembers } = await import("../../src/db/schema");
  const [team] = await d.insert(teams).values({ name: "Tim Kemitraan E2E" }).returning({ id: teams.id });
  await d.insert(teamChannels).values({ teamId: team!.id, channelId: kem.id });
  await d.update(channels).set({ defaultTeamId: team!.id }).where(eq(channels.id, kem.id));
  const [ir] = await d.insert(roles).values({ name: "Admin Inbox E2E" }).returning({ id: roles.id });
  await d.insert(roleGrants).values(["channel.view", "chat.view", "chat.reply", "chat.note", "ai.toggle", "chat.assign", "chat.transfer", "quickreply.manage", "killswitch.channel"].map((permission) => ({ roleId: ir!.id, permission, scopeAll: false, channelIds: [kem.id] })));
  for (const u of [E2E_INBOX1, E2E_INBOX2]) {
    const [row] = await d.insert(users).values({ email: u.email, name: u.name, passwordHash: await hashPassword(u.password), mustChangePassword: false }).returning({ id: users.id });
    await d.insert(userRoles).values({ userId: row!.id, roleId: ir!.id });
    await d.insert(teamMembers).values({ teamId: team!.id, userId: row!.id });
  }
  const [kr] = await d.insert(roles).values({ name: "Pengendali Kill Switch E2E" }).returning({ id: roles.id });
  await d.insert(roleGrants).values([{ roleId: kr!.id, permission: "killswitch.manage", scopeAll: true, channelIds: [] }, { roleId: kr!.id, permission: "channel.view", scopeAll: false, channelIds: [kem.id] }]);
  const [kuser] = await d.insert(users).values({ email: E2E_KILLER.email, name: E2E_KILLER.name, passwordHash: await hashPassword(E2E_KILLER.password), mustChangePassword: false }).returning({ id: users.id });
  await d.insert(userRoles).values({ userId: kuser!.id, roleId: kr!.id });
  // Tahap 4 butir 3: flag `ai_agents` SENGAJA tidak dinyalakan di sini (G1/G2 memeriksa "fitur mati"); spec g4 menyalakannya sendiri dan mematikannya kembali.
  const [pr] = await d.insert(roles).values({ name: "Pengelola Kartu, Jadwal, Knowledge & Agent E2E" }).returning({ id: roles.id });
  await d.insert(roleGrants).values(["programcard.manage", "programcard.publish", "knowledge.manage", "knowledge.publish", "agent.view", "agent.manage", "agent.publish", "agent.place"].map((permission) => ({ roleId: pr!.id, permission, scopeAll: true, channelIds: [] })));
  const [pu] = await d.insert(users).values({ email: E2E_KARTU.email, name: E2E_KARTU.name, passwordHash: await hashPassword(E2E_KARTU.password), mustChangePassword: false }).returning({ id: users.id });
  await d.insert(userRoles).values({ userId: pu!.id, roleId: pr!.id });
  // ── Tahap 5: pengelola dengan semua izin Tahap 5 (semua channel). Flag `labels_pipelines` SENGAJA tidak dinyalakan di sini (spec G6 menyalakan lalu mematikannya). ──
  const [t5r] = await d.insert(roles).values({ name: "Pengelola Tahap 5 E2E" }).returning({ id: roles.id });
  await d.insert(roleGrants).values(["channel.view", "chat.view", "chat.reply", "chat.note", "audit.view", "label.view", "label.apply", "label.manage", "labelrule.view", "labelrule.manage", "labelrule.simulate", "pipeline.view", "pipeline.create", "pipeline.update", "pipeline.archive", "pipeline.manage", "report.view", "data.export"].map((permission) => ({ roleId: t5r!.id, permission, scopeAll: true, channelIds: [] as string[] })));
  const [t5u] = await d.insert(users).values({ email: E2E_PENGELOLA.email, name: E2E_PENGELOLA.name, passwordHash: await hashPassword(E2E_PENGELOLA.password), mustChangePassword: false }).returning({ id: users.id });
  await d.insert(userRoles).values({ userId: t5u!.id, roleId: t5r!.id });
  const [prr] = await d.insert(roles).values({ name: "Pengelola Peran E2E" }).returning({ id: roles.id });
  await d.insert(roleGrants).values([{ roleId: prr!.id, permission: "role.manage", scopeAll: true, channelIds: [] }, { roleId: prr!.id, permission: "channel.view", scopeAll: true, channelIds: [] }]);
  const [pru] = await d.insert(users).values({ email: E2E_PERAN.email, name: E2E_PERAN.name, passwordHash: await hashPassword(E2E_PERAN.password), mustChangePassword: false }).returning({ id: users.id });
  await d.insert(userRoles).values({ userId: pru!.id, roleId: prr!.id });
  // ── Tahap 6 PR A (ADR-0045): dua peserta uji khusus spec template + pengirim template dengan izin template.* pada channel Kemitraan saja. Flag `template_whatsapp` dan `follow_up` SENGAJA tidak dinyalakan di sini
  //    (default MATI; G1–G6 memeriksa "fitur mati"); spec tahap6-template menyalakan `template_whatsapp` SAJA sementara lalu mematikannya lagi (juga bila gagal); `follow_up` (follow-up otomatis) tidak pernah dinyalakan. Peran bawaan TIDAK diberi izin template (default menolak). ──
  await d.insert(testRecipients).values([{ label: "Peserta uji template A E2E", identityValue: E2E_T6_CUSTOMER_A }, { label: "Peserta uji template B E2E", identityValue: E2E_T6_CUSTOMER_B }]);
  const [t6r] = await d.insert(roles).values({ name: "Pengirim Template E2E" }).returning({ id: roles.id });
  await d.insert(roleGrants).values(["channel.view", "chat.view", "chat.reply", "template.view", "template.sync", "template.send"].map((permission) => ({ roleId: t6r!.id, permission, scopeAll: false, channelIds: [kem.id] })));
  const [t6u] = await d.insert(users).values({ email: E2E_TEMPLATE.email, name: E2E_TEMPLATE.name, passwordHash: await hashPassword(E2E_TEMPLATE.password), mustChangePassword: false }).returning({ id: users.id });
  await d.insert(userRoles).values({ userId: t6u!.id, roleId: t6r!.id });
  // ── Tahap 6 PR B2 (ADR-0048): pengelola follow-up + dua peserta uji khusus spec tahap6-followup-ui. Flag `follow_up` SENGAJA tidak dinyalakan di sini (default MATI; spec menyalakan lalu mematikannya lagi, juga bila gagal).
  //    `followup.manage` bukan izin bercakupan channel (cakupan semua channel); `followup.control` hanya pada channel Kemitraan. Peran bawaan TIDAK diberi izin follow-up (default menolak); admin inbox E2E (E2E_INBOX1) tanpa izin follow-up
  //    dipakai spec untuk memeriksa penolakan. ──
  await d.insert(testRecipients).values([{ label: "Peserta uji follow-up A E2E", identityValue: E2E_FU_CUSTOMER_A }, { label: "Peserta uji follow-up B E2E", identityValue: E2E_FU_CUSTOMER_B }]);
  const [fur] = await d.insert(roles).values({ name: "Pengelola Follow-up E2E" }).returning({ id: roles.id });
  await d.insert(roleGrants).values([
    { roleId: fur!.id, permission: "followup.manage", scopeAll: true, channelIds: [] as string[] },
    ...["channel.view", "chat.view", "followup.control"].map((permission) => ({ roleId: fur!.id, permission, scopeAll: false, channelIds: [kem.id] })),
  ]);
  const [fuu] = await d.insert(users).values({ email: E2E_FOLLOWUP.email, name: E2E_FOLLOWUP.name, passwordHash: await hashPassword(E2E_FOLLOWUP.password), mustChangePassword: false }).returning({ id: users.id });
  await d.insert(userRoles).values({ userId: fuu!.id, roleId: fur!.id });
  // ── Tahap 6 PR C (Golden G7 versi SIMULASI): tiga peserta uji khusus spec tahap6-g7-followup (kontrol positif, pelanggan membalas, AI dimatikan). Hanya penerima uji: TIDAK ada pengguna/peran/tim baru (spec memakai
  //    `inbox1` dan tim bawaan channel Kemitraan) dan flag `follow_up` tetap tidak dinyalakan di sini (default MATI; spec menyalakan lalu mematikannya lagi, juga bila gagal). ──
  await d.insert(testRecipients).values([
    { label: "Peserta uji G7 A E2E", identityValue: E2E_G7_CUSTOMER_A },
    { label: "Peserta uji G7 B E2E", identityValue: E2E_G7_CUSTOMER_B },
    { label: "Peserta uji G7 C E2E", identityValue: E2E_G7_CUSTOMER_C },
  ]);
  await closeDb();

  mkdirSync(path.dirname(FIXTURE_FILE), { recursive: true });
  writeFileSync(FIXTURE_FILE, JSON.stringify({ sa: E2E_SA, syncSa: E2E_SYNC_SA, hotline: E2E_HOTLINE, kemitraan: E2E_KEMITRAAN, inbox1: E2E_INBOX1, inbox2: E2E_INBOX2, killer: E2E_KILLER, kartu: E2E_KARTU, pengelola: E2E_PENGELOLA, peran: E2E_PERAN, template: E2E_TEMPLATE, followup: E2E_FOLLOWUP, channels: Object.fromEntries(chs.map((c) => [c.name, c.id])) }));
}

if (process.argv[1]?.endsWith("prepare-db.ts")) {
  prepareE2eDatabase().then(() => console.log("[e2e] database E2E siap")).catch((e) => { console.error("[e2e] gagal menyiapkan database:", e.message); process.exit(1); });
}
