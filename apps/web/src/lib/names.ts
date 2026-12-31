/**
 * Usernames are shown plain, as on Instagram and TikTok: "amina", never "@amina" (owner, 31 December 2026).
 * The server still writes "@amina" where it shows a username in place of a name, so the sign is taken
 * off here, once, for every screen. Only a whole username in a field that names a person is touched:
 * what people write (messages, captions, titles) stays exactly as they wrote it.
 * The app does the same in apps/native/src/core/names.ts; keep the two alike.
 */
const NAME_FIELDS = new Set(['name', 'author', 'host', 'hostName', 'organiserName', 'sender', 'senderName', 'displayName', 'label', 'by', 'addedBy', 'invitedBy', 'player', 'captain', 'winner']);
const HANDLE = /^@([\p{L}\p{N}._-]{1,40})$/u;

export const plainName = (name: string): string => name.replace(HANDLE, '$1');

export function plainNames<T>(data: T): T {
  if (Array.isArray(data)) {
    data.forEach(plainNames);
  } else if (data && typeof data === 'object') {
    const row = data as Record<string, unknown>;
    for (const key of Object.keys(row)) {
      const value = row[key];
      if (typeof value === 'string') {
        if (value.charCodeAt(0) === 64 && NAME_FIELDS.has(key)) row[key] = plainName(value);
      } else if (value && typeof value === 'object') plainNames(value);
    }
  }
  return data;
}
