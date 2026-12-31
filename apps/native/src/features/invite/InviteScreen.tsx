import { pageStretch } from '@/ui/PullRefresh';
import { ApiError } from '@enhakkore/api-client';
import { BRAND_GROUND, appRouteFor, formatInZone, formatMoney, inviteAnswer, inviteCalls, inviteCard, inviteFaces, invitedPage, type InviteCard, type InviteTarget, type Money } from '@enhakkore/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn, FadeInUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { client } from '@/core/api';
import { errorMessage } from '@/core/errors';
import { resolveImage, sized } from '@/core/images';
import { isReady } from '@/core/links';
import { useSession } from '@/core/session/SessionProvider';
import { AvatarStack, Button, Icon, Text, ThemeProvider, useTheme } from '@/ui';
import { GradientFill } from '@/ui/ImageScrim';
import { BrandMark } from '@/ui/Logo';
import { useReducedMotion } from '@/ui/motion';
import { dropInvite, keepInvite } from './pending';
import { Loader } from '@/ui/Loader';

/** The app screen about the same thing, with the code kept for the password sheet, or null where the app has none. */
export function invitedRoute(target: InviteTarget): string | null {
  const route = appRouteFor(`https://theenhakkore.com${invitedPage({ ...target, code: null })}`);
  if (!route || !isReady(route)) return null;
  return target.code ? `${route}?invite=${encodeURIComponent(target.code)}` : route;
}

/** Black in every theme, like the opening, so the cover carries the colour. */
export function InviteScreen({ target }: { target: InviteTarget | null }) {
  return (
    <ThemeProvider fixed={{ id: 'monochrome', mode: 'dark' }}>
      <Invitation target={target} />
    </ThemeProvider>
  );
}

/**
 * The invitation card. Everyone who opens an invitation sees it first, signed in or not, and decides
 * here. Joining without an account creates one and comes straight back. It shows only what the
 * server gives this viewer, and says "you're in" only once the server has.
 */
function Invitation({ target }: { target: InviteTarget | null }) {
  const { t: tr } = useTranslation();
  const t = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const { status } = useSession();
  const member = status === 'signedIn';
  const calls = target ? inviteCalls(target) : null;
  // The answer depends on who asks, so signing in asks again.
  const query = useQuery({
    queryKey: ['invite', target?.kind, target?.slug, target?.code, member],
    queryFn: () => client.get<Record<string, unknown>>(calls!.read),
    enabled: !!calls,
    retry: (count, e) => count < 2 && !(e instanceof ApiError && e.status === 404),
  });
  const [answer, setAnswer] = useState<ReturnType<typeof inviteAnswer> | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  /** A verified guild is one per game: the server asks before it moves somebody. */
  const [moving, setMoving] = useState(false);

  const leave = () => {
    dropInvite();
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };
  const toAccount = (href: '/(auth)' | '/(auth)/sign-up') => {
    if (target) keepInvite(target);
    router.replace('/(auth)');
    if (href !== '/(auth)') router.push(href);
  };

  if (!target || (query.isError && !query.data)) {
    const gone = !target || (query.error instanceof ApiError && query.error.status === 404);
    return (
      <Ground picture={null}>
        <Text variant="title" center accessibilityRole="header">
          {tr(gone ? 'invite.gone' : 'invite.offline')}
        </Text>
        <Text center>{gone ? tr(member || !target ? 'invite.goneBody' : 'invite.goneSignedOut') : errorMessage(query.error)}</Text>
        <View style={{ gap: t.space[2], marginTop: t.space[4], alignSelf: 'stretch' }}>
          {!gone ? <Button label={tr('common.retry')} size="lg" onPress={() => void query.refetch()} /> : !member && target ? <Button label={tr('auth.signIn')} size="lg" onPress={() => toAccount('/(auth)')} /> : null}
          <Button label={tr('invite.notNow')} variant="secondary" onPress={leave} />
        </View>
      </Ground>
    );
  }
  if (!query.data || !calls) {
    return (
      <Ground picture={null}>
        <Loader color={t.colors.text} accessibilityLabel={tr('invite.opening')} />
      </Ground>
    );
  }

  const card = inviteCard(target, query.data);
  const state = answer?.state ?? card.state;
  const page = invitedRoute(target);
  const open = (href: string) => router.replace(href as never);

  const join = async () => {
    if (!calls.join || busy) return;
    setBusy(true);
    setNote(null);
    try {
      const reply = await client.post<Record<string, unknown>>(calls.join.path, { ...calls.join.body, ...(moving ? { confirmTransfer: true } : {}) });
      setAnswer(inviteAnswer(reply));
      for (const key of ['activity', 'community', 'chats', 'gaming', 'me']) void qc.invalidateQueries({ queryKey: [key] });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'transfer_needed') setMoving(true);
      setNote(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const details = (first: boolean) => (page ? <Button label={tr('invite.details')} size="lg" variant={first ? 'primary' : 'secondary'} onPress={() => open(page)} testID="invite-details" /> : null);
  let actions: ReactNode;
  if (state === 'in' || state === 'waiting') {
    const done = state === 'in';
    actions = (
      <View accessibilityLiveRegion="polite" style={{ gap: t.space[3], alignSelf: 'stretch', alignItems: 'center' }} testID={`invite-${state}`}>
        <View aria-hidden style={{ width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? t.colors.success : t.colors.surfaceRaised }}>
          <Icon name={done ? 'check' : 'clock'} size={30} color={done ? t.colors.onStatus : t.colors.textMuted} strokeWidth={done ? 3 : 2} />
        </View>
        <Text variant="heading" center>{tr(done ? 'invite.in' : 'invite.waiting')}</Text>
        {done ? null : <Text center>{answer?.message ?? tr('invite.waitingBody')}</Text>}
        <View style={{ gap: t.space[2], alignSelf: 'stretch' }}>
          {answer?.chatId ? <Button label={tr('invite.chat')} size="lg" onPress={() => open(`/chats/group/${answer.chatId}`)} testID="invite-chat" /> : null}
          {details(!answer?.chatId)}
          {page || answer?.chatId ? null : <Button label={tr('common.done')} size="lg" onPress={leave} />}
        </View>
      </View>
    );
  } else {
    actions = (
      <View style={{ gap: t.space[2], alignSelf: 'stretch' }}>
        {state !== 'open' ? (
          <>
            <Text center>{tr(`invite.${state}`)}</Text>
            {/* Signed-out people cannot open the page itself in the app. */}
            {member ? details(true) : <Button label={tr('auth.signIn')} size="lg" onPress={() => toAccount('/(auth)')} />}
          </>
        ) : !member ? (
          <>
            <Button label={tr('invite.createAccount')} size="lg" onPress={() => toAccount('/(auth)/sign-up')} testID="invite-create-account" />
            <Button label={tr('invite.signIn')} variant="secondary" onPress={() => toAccount('/(auth)')} testID="invite-sign-in" />
          </>
        ) : card.action === 'tickets' ? (
          <Button label={tr('invite.action.tickets')} size="lg" onPress={() => page && open(page)} testID="invite-join" />
        ) : (
          <Button label={tr(moving ? 'invite.move' : `invite.action.${card.action}`)} size="lg" loading={busy} onPress={() => void join()} testID="invite-join" />
        )}
        {note ? <Text center accessibilityLiveRegion="polite" testID="invite-note">{note}</Text> : null}
        {note && target.code && !moving ? details(false) : null}
        <Button label={tr('invite.notNow')} variant="ghost" onPress={leave} testID="invite-not-now" />
      </View>
    );
  }

  return (
    <Ground picture={card.picture}>
      <View testID="invitation" style={{ alignSelf: 'stretch', alignItems: 'center', gap: t.space[2] }}>
        <Text variant="label" center>{tr('invite.invited')}</Text>
        <Text variant="display" center accessibilityRole="header" testID="invite-title">{card.title}</Text>
        <Facts card={card} />
        {inviteFaces(card).length || card.count ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: t.space[2], marginTop: t.space[2] }}>
            <AvatarStack people={inviteFaces(card).map((p, i) => ({ id: String(i), name: p.name, uri: p.picture }))} max={5} size={32} backdrop={BRAND_GROUND} />
            {card.count ? <Text variant="label">{tr(`invite.${card.counts}`, { count: card.count })}</Text> : null}
          </View>
        ) : null}
      </View>
      <View style={{ height: t.space[4] }} />
      {actions}
    </Ground>
  );
}

function Facts({ card }: { card: InviteCard }) {
  const { t: tr } = useTranslation();
  const when = card.startsAt ? formatInZone(card.startsAt, card.zone, 'full') : null;
  const host = !card.host ? null : card.kind === 'guild' ? card.host : tr(card.kind === 'community' ? 'invite.partOf' : 'invite.hostedBy', { name: card.host });
  const lines = [when, card.repeats, card.place, host, card.price ? formatMoney(card.price as Money) : null, card.minAge ? tr('invite.ages', { age: card.minAge }) : null].filter(Boolean);
  return (
    <>
      {lines.map((line) => (
        <Text key={line} center>{line}</Text>
      ))}
    </>
  );
}

/** How many steps the sharp cover takes to melt into its blur (a real mask needs another native part). */
const STEPS = 20;

/** The cover over the whole screen, sharp at the top and melting into a dark blur where the words are. */
function Ground({ picture, children }: { picture: string | null; children: ReactNode }) {
  const t = useTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduce = useReducedMotion();
  const uri = resolveImage(picture);
  const tall = Math.round(height * 0.62);
  const step = Math.max(1, Math.round((height * 0.34) / STEPS));
  const solid = tall - step * STEPS;
  return (
    <View style={{ flex: 1, backgroundColor: BRAND_GROUND }}>
      {uri ? (
        <Animated.View aria-hidden entering={reduce ? undefined : FadeIn.duration(400)} style={[StyleSheet.absoluteFill, { pointerEvents: 'none', overflow: 'hidden' }]}>
          <Image source={sized(uri, 96)} blurRadius={18} style={{ position: 'absolute', left: -40, right: -40, top: -40, bottom: -40 }} contentFit="cover" />
          {Array.from({ length: STEPS + 1 }, (_, i) => {
            const top = i === 0 ? 0 : solid + (i - 1) * step;
            return (
              <View key={i} style={{ position: 'absolute', left: 0, right: 0, top, height: i === 0 ? solid : step, overflow: 'hidden', opacity: 1 - i / (STEPS + 1) }}>
                <Image source={sized(uri, width)} style={{ position: 'absolute', left: 0, top: -top, width, height: tall }} contentFit="cover" priority="high" />
              </View>
            );
          })}
          <GradientFill stops={[{ offset: 0, color: BRAND_GROUND, opacity: 0.15 }, { offset: 0.24, color: BRAND_GROUND, opacity: 0.3 }, { offset: 0.44, color: BRAND_GROUND, opacity: 0.72 }, { offset: 1, color: BRAND_GROUND, opacity: 0.82 }]} />
        </Animated.View>
      ) : null}
      <ScrollView refreshControl={pageStretch()} contentContainerStyle={{ flexGrow: 1, justifyContent: uri ? 'flex-end' : 'center', alignItems: 'center', paddingTop: uri ? height * 0.3 : insets.top + t.space[6], paddingBottom: insets.bottom + t.space[4], paddingHorizontal: t.space[5] }}>
        <Animated.View entering={reduce ? undefined : FadeInUp.duration(380)} style={{ width: '100%', maxWidth: 440, alignItems: 'center', gap: t.space[2] }}>
          {uri ? null : <View style={{ marginBottom: t.space[5] }}><BrandMark size={88} /></View>}
          {children}
        </Animated.View>
      </ScrollView>
    </View>
  );
}
