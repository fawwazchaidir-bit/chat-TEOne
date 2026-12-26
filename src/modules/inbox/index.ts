/** Antarmuka publik modul inbox (Tahap 3). */
export { listConversations, inboxNav, inboxChanges, markRead, markUnread, setPinned, searchConversationMessages, MESSAGE_SEARCH_MIN, getConversationDetail, listConversationMessages, type ListFilters, type ListItem, type MessageMatch } from "./list";
export { replyToConversation, sendTemplateToConversation, addNote, aiAction, assignConversation, transferConversation, setStrayLead, clearReview, type ReplyInput, type AiActionName, type SendTemplateInput, type SendTemplateResult } from "./actions";
export { listQuickReplies, createQuickReply, updateQuickReply, quickRepliesForConversation, QUICK_REPLY_VARIABLES, renderTemplate, validateTemplate } from "./quick-replies";
export { getAiHeaderStatus } from "./ai-serving";
export { AI_LABEL_BELUM_TERHUBUNG, AI_NOTE_BELUM_TERSEDIA, aiOriginBadge, describeAiHeader, describeAiServing, type AiHeaderInput, type AiOrigin, type AiServing, type AiServingInput, type AiServingState } from "./ai-status";
