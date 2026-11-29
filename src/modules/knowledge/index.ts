/**
 * Modul `knowledge` (Tahap 4, butir 5; ADR-0016). Antarmuka yang terdokumentasi — modul lain hanya boleh mengimpor dari berkas ini.
 * Teks langsung, TXT, PDF berbasis teks, DOCX; 6 status; versi draft → terbit; akses DUA ARAH; pencarian PostgreSQL FTS (ADR-0011).
 */
export { archiveSource, createSource, decodeBase64Strict, getSource, listAgentsBrief, listSources, markStuck, publishSource, searchForAgent, setSharedAccess, testSearch, updateSource } from "./service";
export type { ContentInput, CreateInput, KnowledgeHit, SourceListItem } from "./service";
export { ERROR_CATEGORIES, ERROR_TEXT, KINDS, MAX_CONTEXT_CHARS, MAX_FILE_BYTES, MAX_TEXT_CHARS, SCOPES, STATUSES } from "./limits";
export type { ErrorCategory, KnowledgeKind, KnowledgeScope, SourceStatus } from "./limits";
