import { z } from "zod";
import { apiFull, readJson } from "@/lib/http";
import { SIM_MAX_CHARS, SIM_MAX_TURNS, getSimulatorQuota, listSimulatable, runSimulation } from "@/modules/ai-simulator";

// Simulator terisolasi (butir 13): GET = daftar agent + versi yang dapat disimulasikan + jatah simulator pengguna (ADR-0027); POST = satu simulasi (tanpa efek ke WhatsApp/status chat/label/pipeline/follow-up).
const body = z.object({
  agentId: z.uuid(),
  target: z.enum(["draft", "terbit"]),
  turns: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(SIM_MAX_CHARS * 2) }).strict()).min(1).max(SIM_MAX_TURNS),
}).strict();
export const GET = apiFull(async ({ ctx }) => ({ items: await listSimulatable(ctx), quota: await getSimulatorQuota(ctx) }));
export const POST = apiFull(async ({ req, ctx }) => ({ ...(await runSimulation(ctx, await readJson(req, body))) }));
