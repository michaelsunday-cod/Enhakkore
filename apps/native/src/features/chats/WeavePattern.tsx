import { MARK_VIEWBOX, WEAVE_LINES } from '@enhakkore/shared';
import { memo, useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, G, Path, Pattern, Rect } from 'react-native-svg';
import { useTheme } from '@/ui';

const LINES = WEAVE_LINES.join('');
/** One repeat of the pattern, in points: two marks, one a half step along and down. */
const TILE = 148;
const MARK = 46;
const SCALE = MARK / Number(MARK_VIEWBOX.split(' ')[2]);

/** The Weave as thin lines behind the messages: drawn once, very faint, never moving. */
export const WeavePattern = memo(function WeavePattern() {
  const t = useTheme();
  const id = `weave${useId().replace(/[^A-Za-z0-9_-]/g, '')}`;
  const mark = (x: number, y: number, turn: number) => (
    <G transform={`translate(${x} ${y}) scale(${SCALE}) rotate(${turn} 50 50)`}>
      <Path d={LINES} fill="none" stroke={t.colors.text} strokeWidth={3.2} strokeLinecap="round" />
    </G>
  );
  return (
    <View aria-hidden pointerEvents="none" testID="chat-pattern" style={[StyleSheet.absoluteFill, { opacity: t.name === 'dark' ? 0.06 : 0.055 }]}>
      <Svg width="100%" height="100%" accessible={false}>
        <Defs>
          <Pattern id={id} x={0} y={0} width={TILE} height={TILE} patternUnits="userSpaceOnUse">
            {mark(14, 12, -12)}
            {mark(14 + TILE / 2, 12 + TILE / 2, 14)}
          </Pattern>
        </Defs>
        <Rect x={0} y={0} width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
});
