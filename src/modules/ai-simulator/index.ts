/**
 * Modul `ai-simulator` (Tahap 4 butir 13; ADR-0026): simulator AI terisolasi. Terpisah dari `automation` agar dapat diimpor dari src/app tanpa memuat barrel
 * `automation` (yang mendaftarkan subscriber pesan pelanggan saat dimuat). Memakai kode keputusan yang sama (`decideReply`) dan TIDAK mengirim/mengubah apa pun.
 */
export { SIM_LABEL, SIM_MAX_CHARS, SIM_MAX_TURNS, getSimulatorQuota, listSimulatable, runSimulation } from "./service";
export type { SimulatorQuota } from "@/modules/ai-agents";
export type { SimDeps, SimInput, SimNotifyPlan, SimOutcome, SimResult, SimSource } from "./service";
