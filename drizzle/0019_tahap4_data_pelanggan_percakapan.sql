CREATE TABLE "conversation_customer_facts" (
	"conversation_id" uuid PRIMARY KEY NOT NULL,
	"nama" text,
	"kota" text,
	"kualifikasi" text,
	"gate_requests" smallint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversation_customer_facts_gate_requests" CHECK ("conversation_customer_facts"."gate_requests" BETWEEN 0 AND 2),
	CONSTRAINT "conversation_customer_facts_nama_len" CHECK ("conversation_customer_facts"."nama" IS NULL OR length("conversation_customer_facts"."nama") BETWEEN 1 AND 120),
	CONSTRAINT "conversation_customer_facts_kota_len" CHECK ("conversation_customer_facts"."kota" IS NULL OR length("conversation_customer_facts"."kota") BETWEEN 1 AND 60),
	CONSTRAINT "conversation_customer_facts_kualifikasi_len" CHECK ("conversation_customer_facts"."kualifikasi" IS NULL OR length("conversation_customer_facts"."kualifikasi") BETWEEN 1 AND 120)
);
--> statement-breakpoint
ALTER TABLE "conversation_customer_facts" ADD CONSTRAINT "conversation_customer_facts_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;