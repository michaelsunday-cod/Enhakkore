import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { client } from '@/core/api';
import { useSession } from '@/core/session/SessionProvider';
import { Button, Card, Text, useTheme } from '@/ui';
import { go, inviteKey, shortWhen, useGameInvite } from './data';
import { paths } from './logic';
import { Empty } from './parts';
import { ActionNote, Avatar, GamingPage, Hero, HeroText, Kicker, Loading, SignInNote, confirm, useAction } from './ui';

/** One gaming invitation: what a notice about it opens. Accept, decline or cancel it, and go to its chat. */
export function GameInviteScreen({ id }: { id: string }) {
  const t = useTheme();
  const { t: tr, i18n } = useTranslation();
  const qc = useQueryClient();
  const { status } = useSession();
  const query = useGameInvite(id, status === 'signedIn');
  const { busy, note, run } = useAction();
  const d = query.data;

  const act = async (what: 'accept' | 'decline' | 'cancel', done?: string) => {
    const r = await run(() => client.post<{ conversationId?: string | null }>(`/gaming/invites/${encodeURIComponent(id)}/${what}`, {}), done);
    // Someone else may have taken the last place: what is shown is brought up to date either way.
    await qc.invalidateQueries({ queryKey: inviteKey(id) });
    if (r && what === 'accept' && r.conversationId) {
      void qc.invalidateQueries({ queryKey: ['chats'] });
      go(paths.chat(r.conversationId));
    }
  };
  const cancel = async () => {
    if (await confirm(tr('gamingInvite.cancelTitle'), tr('gamingInvite.cancel'), tr('gamingInvite.keep'), true)) await act('cancel', tr('gamingInvite.cancelDone'));
  };

  return (
    <GamingPage title={tr('gamingInvite.title')} testID="gaming-invite" refresh={query.refetch}>
      {status === 'signedOut' ? (
        <SignInNote text={tr('gamingInvite.title')} />
      ) : (
        <Loading query={query} empty={<Empty text={tr('gamingInvite.missing')} />}>
          {() => {
            const x = d!;
            const open = x.status === 'OPEN';
            const answer = open && !x.isRequester && x.myResponse !== 'ACCEPTED';
            return (
              <>
                <Hero>
                  <Kicker>{tr(x.kind === 'NEARBY' ? 'gamingInvite.nearby' : 'gamingInvite.title')}</Kicker>
                  <HeroText variant="heading" weight="bold">{x.game}</HeroText>
                  <HeroText muted>{[x.platform, x.playStyle].filter(Boolean).join(' · ')}</HeroText>
                </Hero>
                <ActionNote note={note} />
                <Card>
                  {x.requester ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
                      <Avatar uri={x.requester.avatarUrl} name={x.requester.name} />
                      <Text weight="bold" style={{ flex: 1 }}>{x.isRequester ? tr('gamingInvite.yours') : tr('gamingInvite.asks', { name: x.requester.name })}</Text>
                    </View>
                  ) : null}
                  {x.message ? <Text>{x.message}</Text> : null}
                  {x.meetingArea ? <Text tone="muted">{tr('gamingInvite.area', { area: x.meetingArea })}</Text> : null}
                  <Text tone="muted">
                    {x.status === 'CANCELLED'
                      ? tr('gamingInvite.cancelled')
                      : x.status === 'EXPIRED'
                        ? tr('gamingInvite.ended')
                        : [x.slotsRemaining > 0 ? tr('gamingInvite.places', { left: x.slotsRemaining, total: x.slotsNeeded }) : tr('gamingInvite.full'), open ? tr('gamingInvite.until', { when: shortWhen(x.expiresAt, i18n.language) }) : null].filter(Boolean).join('. ')}
                  </Text>
                  {x.accepted.length ? <Text tone="muted">{tr('gamingInvite.playing', { names: x.accepted.map((p) => p.name).join(', ') })}</Text> : null}
                  {x.myResponse === 'DECLINED' ? <Text tone="muted">{tr('gamingInvite.declined')}</Text> : null}
                </Card>
                {x.conversationId ? <Button label={tr('gamingInvite.chat')} icon="message-circle" onPress={() => go(paths.chat(x.conversationId!))} testID="gaming-invite-chat" /> : null}
                {answer ? (
                  <View style={{ flexDirection: 'row', gap: t.space[2] }}>
                    {x.myResponse === 'DECLINED' ? null : <Button grow label={tr('gamingInvite.decline')} variant="dangerOutline" disabled={busy} onPress={() => void act('decline')} testID="gaming-invite-decline" />}
                    <Button grow label={tr('gamingInvite.accept')} variant="success" loading={busy} onPress={() => void act('accept')} testID="gaming-invite-accept" />
                  </View>
                ) : null}
                {x.isRequester && (open || x.status === 'FULL') ? <Button label={tr('gamingInvite.cancel')} variant="dangerOutline" disabled={busy} onPress={() => void cancel()} testID="gaming-invite-cancel" /> : null}
                <Text variant="caption" tone="muted">{tr('gamingInvite.safety')}</Text>
              </>
            );
          }}
        </Loading>
      )}
    </GamingPage>
  );
}
