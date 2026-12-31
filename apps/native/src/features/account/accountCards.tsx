import type { GroupSummary, MemberPass } from '@enhakkore/api-client';
import type { PublicUser } from '@enhakkore/shared';
import { useQuery } from '@tanstack/react-query';
import { useRouter, type Href } from 'expo-router';
import { findCommunities } from '../explore/open';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { api } from '@/core/api';
import { passWhen } from '@/features/bookings/data';
import { useMyCards } from '@/features/gaming/data';
import { paths } from '@/features/gaming/logic';
import { Avatar, AvatarStack, Text, useTheme } from '@/ui';
import { absolute } from '../impact/data';
import type { CardInk, StackCard } from './CardStack';
import { useMyExperiences, type MyExperiences } from './records';

/** A pass still counts as the next one this long after it starts: someone may be on the way in. */
const JUST_STARTED = 12 * 3_600_000;

/**
 * The pass to show: the soonest that is still to come (or has just started), then one
 * already running (a trip), then one without a date. Only passes the server calls valid.
 */
export function nextPass(rows: MemberPass[], now = Date.now()): MemberPass | null {
  const valid = rows.filter((p) => p.status === 'VALID');
  const at = (p: MemberPass) => (p.startsAt ? +new Date(p.startsAt) : NaN);
  const coming = valid.filter((p) => at(p) >= now - JUST_STARTED).sort((a, b) => at(a) - at(b));
  const running = valid.filter((p) => at(p) < now - JUST_STARTED).sort((a, b) => at(b) - at(a));
  return coming[0] ?? running[0] ?? valid.find((p) => Number.isNaN(at(p))) ?? null;
}

/** The communities a member is in (not those still waiting for an answer), with the picture their chat has. */
export function joinedCommunities(rows: MyExperiences['communities'], chats: Pick<GroupSummary, 'href' | 'image'>[] = []): { id: string; name: string; uri: string | null }[] {
  const pictures = new Map(chats.map((c) => [c.href, c.image]));
  return rows.filter((c) => c.status !== 'PENDING').map((c) => ({ id: c.href, name: c.name, uri: absolute(pictures.get(c.href)) }));
}

function Line({ ink, width, height = 14 }: { ink: CardInk; width: `${number}%`; height?: number }) {
  return <View style={{ width, height, borderRadius: height / 2, backgroundColor: ink.line }} />;
}

/** Still loading: two quiet lines where the words will be. */
function Waiting({ ink }: { ink: CardInk }) {
  return (
    <View testID="card-waiting" style={{ gap: 12, paddingTop: 6 }}>
      <Line ink={ink} width="62%" height={20} />
      <Line ink={ink} width="40%" />
    </View>
  );
}

/** A bold line, a quiet one, and something at the foot of the card. */
function Words({ ink, title, sub, foot, extra }: { ink: CardInk; title: string; sub?: string | null; foot?: string | null; extra?: React.ReactNode }) {
  return (
    <>
      <Text variant="section" weight="bold" numberOfLines={extra ? 1 : 2} maxFontSizeMultiplier={1.3} style={{ color: ink.words }}>{title}</Text>
      {sub ? <Text variant="label" numberOfLines={2} maxFontSizeMultiplier={1.3} style={{ color: ink.quiet }}>{sub}</Text> : null}
      <View style={{ flex: 1 }} />
      {extra}
      {foot ? <Text variant="label" numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ color: ink.quiet }}>{foot}</Text> : null}
    </>
  );
}

/** The four cards at the top of My Account and how to load them again. */
export function useAccountCards(user: PublicUser | null): { cards: StackCard[]; reload: () => Promise<unknown> } {
  const { t: tr, i18n } = useTranslation();
  const t = useTheme();
  const router = useRouter();
  const go = (path: string) => router.push(path as Href);
  // The same lists as My passes, My gaming, My experiences and Chats, so what was saved shows at once.
  const passes = useQuery({ queryKey: ['bookings', 'passes'], queryFn: () => api.passes.mine() });
  const gaming = useMyCards();
  const mine = useMyExperiences();
  const chats = useQuery({ queryKey: ['chats', 'groups'], queryFn: () => api.chats.groups() });

  const loading = tr('common.loading');
  const failed = tr('me.cards.failed');
  /** Before there is anything to show: the lines, or a sentence if it could not load. */
  const unready = (query: { isError: boolean }) => ({
    summary: query.isError ? failed : loading,
    render: (ink: CardInk) => (query.isError ? <Text variant="label" maxFontSizeMultiplier={1.3} style={{ color: ink.quiet }}>{failed}</Text> : <Waiting ink={ink} />),
  });

  const username = user?.username || null;
  const place = [user?.city, user?.country].filter(Boolean).join(', ');
  const joined = user?.createdAt ? new Date(user.createdAt) : null;
  const since = joined && !Number.isNaN(+joined) ? tr('member.since', { date: joined.toLocaleDateString(i18n.language === 'sw' ? 'sw-TZ' : 'en-GB', { month: 'short', year: 'numeric' }) }) : null;
  const beneath = username ? user?.name ?? '' : tr('me.chooseUsername');
  const member: StackCard = {
    key: 'member',
    icon: 'user',
    title: tr('me.cards.member'),
    summary: [username ?? user?.name, beneath, place, since].filter(Boolean).join('. '),
    onPress: () => go(username ? `/members/${encodeURIComponent(username)}` : '/account/profile'),
    render: (ink) => (
      <>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
          <Avatar name={user?.name || username || ''} uri={absolute(user?.avatarUrl)} size={64} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text variant="section" weight="bold" numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ color: ink.words }}>{username ?? user?.name}</Text>
            <Text variant="label" numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ color: ink.quiet, textDecorationLine: username ? 'none' : 'underline' }}>{beneath}</Text>
          </View>
        </View>
        <View style={{ flex: 1 }} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: t.space[3] }}>
          <Text variant="caption" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ maxWidth: '100%', color: ink.words }}>{place}</Text>
          {since ? <Text variant="caption" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ color: ink.quiet }}>{since}</Text> : null}
        </View>
      </>
    ),
  };

  const pass = passes.data ? nextPass(passes.data.items) : null;
  const passTime = pass ? passWhen(pass.startsAt, i18n.language) : null;
  const passCard: StackCard = {
    key: 'pass',
    icon: 'ticket',
    title: tr('me.cards.pass'),
    ...(!passes.data
      ? { ...unready(passes), onPress: () => go('/account/passes') }
      : pass
        ? {
            summary: [pass.title, passTime, pass.location].filter(Boolean).join('. '),
            onPress: () => go(`/account/passes/${encodeURIComponent(pass.reference)}`),
            render: (ink: CardInk) => <Words ink={ink} title={pass.title} sub={passTime} foot={pass.location} />,
          }
        : {
            summary: `${tr('me.cards.noPass')}. ${tr('acct.experiences.find')}`,
            onPress: () => go('/'),
            render: (ink: CardInk) => <Words ink={ink} title={tr('me.cards.noPass')} extra={<Invite ink={ink} text={tr('acct.experiences.find')} />} />,
          }),
  };

  const game = gaming.data?.[0];
  const record = game ? tr('gaming.card.record', { w: game.record.wins, d: game.record.draws, l: game.record.losses }) : null;
  const gameLine = game ? [game.game.name, game.guild?.name].filter(Boolean).join(' · ') : null;
  const gamingCard: StackCard = {
    key: 'gaming',
    icon: 'gamepad-2',
    title: tr('me.cards.gaming'),
    ...(!gaming.data
      ? { ...unready(gaming), onPress: () => go(paths.me({ tab: 'cards' })) }
      : game
        ? {
            summary: [game.gameUsername, gameLine, record].filter(Boolean).join('. '),
            onPress: () => go(paths.me({ tab: 'cards' })),
            render: (ink: CardInk) => <Words ink={ink} title={game.gameUsername} sub={gameLine} foot={record} />,
          }
        : {
            summary: `${tr('gaming.me.noCards')} ${tr('gaming.createProfile')}`,
            onPress: () => go(paths.me({ tab: 'cards', newCard: true })),
            render: (ink: CardInk) => (
              <>
                <Text numberOfLines={2} maxFontSizeMultiplier={1.3} style={{ color: ink.words }}>{tr('gaming.me.noCards')}</Text>
                <View style={{ flex: 1 }} />
                <Invite ink={ink} text={tr('gaming.createProfile')} />
              </>
            ),
          }),
  };

  const joinedTo = mine.data ? joinedCommunities(mine.data.communities, chats.data?.items) : [];
  const names = joinedTo.slice(0, 3).map((c) => c.name).join(', ');
  const communities: StackCard = {
    key: 'communities',
    icon: 'users',
    title: tr('acct.experiences.communities'),
    ...(!mine.data
      ? { ...unready(mine), onPress: () => go('/account/experiences?tab=groups') }
      : joinedTo.length
        ? {
            summary: `${tr('me.cards.joined', { count: joinedTo.length })}. ${names}`,
            onPress: () => go('/account/experiences?tab=groups'),
            render: (ink: CardInk) => <Words ink={ink} title={tr('me.cards.joined', { count: joinedTo.length })} sub={names} extra={<AvatarStack people={joinedTo} max={5} size={32} backdrop={ink.ground} />} />,
          }
        : {
            summary: `${tr('acct.experiences.noCommunities')} ${tr('acct.experiences.findCommunity')}`,
            onPress: findCommunities,
            render: (ink: CardInk) => <Words ink={ink} title={tr('acct.experiences.noCommunities')} extra={<Invite ink={ink} text={tr('acct.experiences.findCommunity')} />} />,
          }),
  };

  return {
    cards: [member, passCard, gamingCard, communities],
    reload: () => Promise.all([passes.refetch(), gaming.refetch(), mine.refetch(), chats.refetch()]),
  };
}

/** The words of what pressing an empty card does. The whole card is the button. */
function Invite({ ink, text }: { ink: CardInk; text: string }) {
  return <Text weight="semibold" numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ color: ink.words, textDecorationLine: 'underline' }}>{text}</Text>;
}
