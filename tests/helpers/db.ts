import { Client } from "pg";
import { TEST_OWNER_URL } from "../test-env";

/** Mengosongkan data uji lewat koneksi pemilik. audit_log TIDAK dikosongkan (append-only, bahkan TRUNCATE ditolak trigger). */
export async function resetDb() {
  const c = new Client({ connectionString: TEST_OWNER_URL });
  await c.connect();
  try {
    await c.query(`TRUNCATE users, roles, user_roles, role_grants, user_grants, sessions, recovery_codes, login_attempts,
      teams, team_members, channels, team_channels, feature_flag_overrides, kill_switches,
      contacts, contact_identities, conversations, messages, message_status_events, lead_sources, media,
      channel_connections, inbound_events, test_recipients, domain_outbox, quick_replies, automation_jobs,
      ai_agents, ai_agent_versions, ai_agent_version_sources, ai_channel_agents, program_cards, program_card_versions, program_card_agents,
      knowledge_sources, knowledge_source_versions, knowledge_source_agents, program_batches, ai_budget_trips,
      labels, conversation_labels, conversation_label_events, label_rules, label_rule_versions, label_auto_runs,
      pipelines, pipeline_statuses, pipeline_options, pipeline_items, pipeline_item_events, whatsapp_templates,
      follow_up_settings, follow_up_team_settings, follow_up_text_versions, follow_up_chat_controls, follow_up_schedules, follow_up_steps RESTART IDENTITY CASCADE`);
    // `org_settings` punya FK ke `channels` (notifikasi eskalasi, D-42): TRUNCATE ... CASCADE ikut mengosongkannya → semai ulang baris tunggal lalu kembalikan nilai bawaan.
    await c.query("INSERT INTO org_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING");
    await c.query(`UPDATE org_settings SET max_channels = 5, timezone = 'Asia/Jakarta', ai_reply_limit_per_hour = 20, escalation_notify_channel_id = NULL, escalation_notify_template = NULL,
      escalation_notify_language = 'id', escalation_notify_reasons = ARRAY['lead_b2b','keluhan']::text[] WHERE id = 1`);
  } finally {
    await c.end();
  }
}

/** Menjalankan SQL sebagai pemilik (untuk menyiapkan/memverifikasi kondisi yang tidak boleh dilakukan aplikasi). */
export async function ownerQuery(sql: string, params: unknown[] = []) {
  const c = new Client({ connectionString: TEST_OWNER_URL });
  await c.connect();
  try {
    return await c.query(sql, params);
  } finally {
    await c.end();
  }
}
