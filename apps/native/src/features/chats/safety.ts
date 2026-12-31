import type { ChatMessage } from './engine';

/** Reasons offered when reporting a chat or message (the website offers the same five). */
export const CHAT_REPORT_REASONS = ['spam', 'harassment', 'sexual', 'hate', 'fake'] as const;

/** Someone else's message that reached the server and was not removed can be reported. */
export function canReport(m: ChatMessage): boolean {
  return !m.mine && !m.removed && !m.id.startsWith('local:') && m.state !== 'failed';
}

/** Only a message the server holds can be answered. */
export function canReply(m: ChatMessage): boolean {
  return !m.removed && m.state === 'sent' && !m.id.startsWith('local:');
}

/**
 * A group message's author can be blocked from the message only when the server named them. An author the
 * viewer may not see by name (age safety: "Member", no id) has nobody behind the label to block.
 */
export function canBlockAuthor(m: ChatMessage): boolean {
  return !m.mine && !!m.authorId;
}
