import { Pressable, View } from 'react-native';
import { Icon, Text, useDarkSide, useTheme } from '@/ui';
import { Crest } from './clubsParts';

export interface ScoreSide {
  name: string;
  logo: string | null;
  /** A short line under the name (its place in the table). */
  note?: string | null;
  onPress?: () => void;
}

/** The black card at the top of a match: when or which minute, the two teams, and the score between them. */
export function Scoreboard({ top, live, home, away, score, foot, label }: { /** The minute, the day and time, or "Full time". */ top: string; live?: boolean; home: ScoreSide; away: ScoreSide; /** Null before there is one. */ score: string | null; foot?: (string | null | undefined)[]; /** What a screen reader says for the score. */ label: string }) {
  const t = useTheme();
  const d = useDarkSide().colors;
  const lines = (foot ?? []).filter(Boolean) as string[];
  const team = (x: ScoreSide) => (
    <Pressable disabled={!x.onPress} onPress={x.onPress} accessibilityRole={x.onPress ? 'link' : undefined} accessibilityLabel={[x.name, x.note].filter(Boolean).join(', ')} style={{ flex: 1, minWidth: 0, alignItems: 'center', gap: 6 }}>
      {x.logo ? <Crest uri={x.logo} size={44} /> : null}
      <Text weight="bold" center numberOfLines={2} style={{ color: t.colors.onHeader }}>{x.name}</Text>
      {x.note ? <Text variant="caption" center style={{ color: d.textMuted }}>{x.note}</Text> : null}
    </Pressable>
  );
  return (
    <View testID="scoreboard" style={{ borderRadius: 20, borderWidth: 1, borderColor: t.name === 'dark' ? t.colors.border : t.colors.header, backgroundColor: t.colors.header, padding: t.space[4], gap: t.space[4] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
        {live ? <View aria-hidden testID="scoreboard-live" style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: d.danger }} /> : null}
        <Text weight="bold" center style={{ color: live ? d.danger : t.colors.onHeader }}>{top}</Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
        {team(home)}
        <View accessible accessibilityLabel={label} style={{ minWidth: 96, alignItems: 'center' }}>
          {score ? <Text variant="display" weight="bold" tabular maxFontSizeMultiplier={1.2} style={{ color: t.colors.onHeader }}>{score}</Text> : <Icon name="clock" size={26} color={d.textMuted} />}
        </View>
        {team(away)}
      </View>
      {lines.length ? <View>{lines.map((x) => <Text key={x} variant="caption" center style={{ color: d.textMuted }}>{x}</Text>)}</View> : null}
    </View>
  );
}
