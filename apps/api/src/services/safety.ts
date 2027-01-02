import { env } from '../env';
import { prisma } from '../lib/prisma';

/**
 * Sexual content is not allowed in communities and groups.
 *
 * Text and links are checked against a list of explicit words and adult
 * sites. Photos are not checked automatically (the owner decided not to pay
 * for an outside service): they rely on member reports. Anything caught is not delivered straight away: it is held for a
 * moderator in the review queue (surface CHAT_MESSAGE, services/contentScreening.ts)
 * and reaches the chat only if a moderator approves it. The sender is told it is
 * waiting for review; the chat shows nothing. Nobody is removed from a chat or a
 * community automatically: removals are a moderator's decision. Each catch is
 * kept in the moderation history (recordFilterCatch).
 */

const ADULT_SITES = /\b(pornhub|xvideos|xnxx|xhamster|redtube|youporn|brazzers|onlyfans|chaturbate|stripchat|spankbang|eporner|porntrex|rule34|fansly|livejasmin|bongacams)\b/i;
const EXPLICIT = /\b(porn\w*|xxx|nsfw|nudes?|send nudes|sex ?tape|sex videos?|dick ?pics?|blow ?jobs?|pussy|boobs pics?|hentai|camgirls?|ngono|picha za uchi|video za ngono|kutombana|kufirana|malaya)\b/i;

export function sexualText(text: string): string | null {
  const t = text.normalize('NFKC');
  if (ADULT_SITES.test(t)) return 'SEXUAL_LINK';
  if (EXPLICIT.test(t)) return 'SEXUAL_TEXT';
  return null;
}

/**
 * Keeps a safety-filter catch in the moderation history (the team's Safety view). History only: it
 * sends no warning, counts toward nothing and removes nobody. The held message itself waits in the
 * review queue.
 */
export async function recordFilterCatch(input: { userId: string; conversationId: string; reason: string }) {
  await prisma.moderationStrike.create({ data: { userId: input.userId, conversationId: input.conversationId, reason: input.reason } });
}

/* ------------------------------------------------------------------ */
/* Links and files in communities and groups                           */
/* ------------------------------------------------------------------ */

const OWN_SITES = /^(?:www\.)?(?:theenhakkore\.com|enhakkore-one\.vercel\.app|enhakkore\.com)$/i;
const TLDS = 'com|net|org|io|co|me|ly|gg|xyz|app|dev|info|biz|tv|link|site|online|club|shop|store|live|top|pro|ru|cn|uk|us|in|tz|ke|ug|rw|ng|za|be|to|cc|ws|vip|bit|cam|chat|click|fun|life|tk|ml|ga|cf|gq';
const URL_LIKE = new RegExp(`(?:https?:\\/\\/|www\\.)[^\\s]+|\\b[a-z0-9][a-z0-9-]{0,62}(?:\\.[a-z0-9-]{1,63})*\\.(?:${TLDS})\\b(?:\\/[^\\s]*)?`, 'gi');

/**
 * Outside web links in a message (communities and groups do not allow them:
 * they are how scams, malware and adult sites get in). Links to Enhakkore
 * itself and in-app paths such as /activities/... are fine.
 */
export function outsideLink(text: string): string | null {
  for (const match of text.match(URL_LIKE) ?? []) {
    const host = match.replace(/^https?:\/\//i, '').split(/[/?#:]/)[0]!.toLowerCase();
    if (!OWN_SITES.test(host)) return match;
  }
  return null;
}

/** This API's own public address (Render supplies it), never just any site on the same hosting company. */
function ownApiHost(host: string): boolean {
  return [env.apiUrl, process.env.RENDER_EXTERNAL_URL].some((address) => {
    try {
      return !!address && new URL(address).host.toLowerCase() === host.toLowerCase();
    } catch {
      return false;
    }
  });
}

/**
 * Files in chats must be ones uploaded through Enhakkore (re-encoded and
 * checked on the way in), never pictures hot-linked from other sites. Anyone can
 * open an account with the same picture store or hosting company, and could then
 * skip the checks or see who opens a chat: only Enhakkore's own accounts count.
 */
export function uploadedFile(url: string, ownHost?: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    if (u.hostname === 'res.cloudinary.com') {
      const account = env.storage.cloudinary?.cloudName;
      // With no account connected nothing can have been uploaded there; only development samples use it then.
      return account ? u.pathname.split('/')[1] === account : !env.isProduction;
    }
    const ours = u.host === ownHost || OWN_SITES.test(u.hostname) || ownApiHost(u.host);
    return ours && (u.pathname.startsWith('/uploads/') || u.pathname.startsWith('/api/uploads/'));
  } catch {
    return false;
  }
}

/** Attachments only from Enhakkore's own storage, over https (plain http only for the API's own host outside production). */
export function ownAttachment(url: string, host: string | undefined): boolean {
  if (!uploadedFile(url, host)) return false;
  const parsed = new URL(url);
  return parsed.protocol === 'https:' || (!env.isProduction && parsed.host === host);
}
