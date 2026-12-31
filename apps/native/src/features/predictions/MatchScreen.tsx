import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { errorMessage } from '@/core/errors';
import { Button, Card, Text, useTheme } from '@/ui';
import { DetailFrame } from './clubsParts';
import { kickoff, matchPhase, scoreLine, useMatch } from './data';
import { StatusPill } from './parts';
import { usePredictionsChat } from './PredictionsScreen';
import { Scoreboard } from './Scoreboard';
import { Loader } from '@/ui/Loader';

/**
 * One match: the score (live while it is played), and each of the team's
 * predictions on it with the reasoning and the result. No odds, bookmakers or
 * booking codes (see data.ts).
 */
export function MatchScreen({ id }: { id: string }) {
  const t = useTheme();
  const { t: tr, i18n } = useTranslation();
  const query = useMatch(id);
  const chat = usePredictionsChat();
  const locale = i18n.language === 'sw' ? 'sw-TZ' : 'en-GB';
  const match = query.data?.match;
  const phase = match ? matchPhase(match) : 'scheduled';

  return (
    <DetailFrame title={match?.league.name ?? tr('football.title')} onRefresh={query.refetch} testID="prediction-match">
      {!query.data || !match ? (
        query.isError ? (
          <Card>
            <Text>{errorMessage(query.error)}</Text>
            <Button label={tr('common.retry')} variant="secondary" onPress={() => void query.refetch()} />
          </Card>
        ) : (
          <Loader style={{ marginTop: t.space[8] }} color={t.colors.primary} accessibilityLabel={tr('common.loading')} />
        )
      ) : (
        <>
          <Scoreboard
            live={phase === 'live'}
            top={phase === 'live' ? tr('predictions.liveNow') : phase === 'finished' ? tr('predictions.fullTime') : kickoff(match.kickoffAt, locale)}
            home={match.home}
            away={match.away}
            score={scoreLine(match)}
            foot={[match.league.round, phase === 'scheduled' ? null : kickoff(match.kickoffAt, locale), match.venue]}
            label={`${match.home.name} ${scoreLine(match) ?? '–'} ${match.away.name}`}
          />
          <Text variant="heading" weight="bold" accessibilityRole="header">{tr('predictions.ourPredictions')}</Text>
          {query.data.selections.map((s) => (
            <Card key={s.id}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: t.space[2] }}>
                <View style={{ flex: 1 }}>
                  <Text variant="caption" tone="muted">{s.marketLabel}</Text>
                  <Text variant="heading" weight="bold">{s.label}</Text>
                </View>
                <StatusPill status={s.status} />
              </View>
              {s.analysis ? <Text style={{ lineHeight: 21 }}>{s.analysis}</Text> : null}
            </Card>
          ))}
          <Text variant="caption" tone="muted">{tr('predictions.disclaimer')}</Text>
          <Button label={tr('predictions.discuss')} icon="message-circle" variant="secondary" loading={chat.busy} onPress={() => void chat.open()} />
        </>
      )}
    </DetailFrame>
  );
}
