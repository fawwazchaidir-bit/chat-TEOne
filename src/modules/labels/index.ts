/** Antarmuka publik modul labels (Tahap 5; ADR-0012/0013). Mengimpor modul ini MENDAFTARKAN subscriber pemrosesan label otomatis (sekali per proses). */
export { LABELS_FLAG, listLabels, createLabel, updateLabel, setLabelArchived, listConversationLabels, addConversationLabel, removeConversationLabel, listConversationLabelHistory, labelChipsFor, labelFilterSql, type LabelDto, type LabelChip, type ChatLabel } from "./service";
export { listRules, getRule, createRule, updateRule, setRuleActive, listRuleHistory, simulate, type RuleDto, type RuleInput, type SimResult } from "./rules";
export { handleCustomerMessageForLabels, processRun, reprocessRun, runPendingLabelRuns, listRuns, RUN_STATUS_LABEL, type RunStatus } from "./auto";
export { LITERAL_MATCH_NOTICE, evaluatePhrases, normalizeForMatch, normalizeName, cleanPhrases, REASON_LABEL } from "./text";
