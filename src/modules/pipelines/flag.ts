import { requireFeature } from "@/modules/feature-flags";

/** Pipeline, laporan, dan label berbagi satu flag Tahap 5 (default MATI; AGENTS.md §10.4). Flag mati ⇒ fitur seolah tidak ada (404). */
export const needPipelines = () => requireFeature("labels_pipelines");
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
