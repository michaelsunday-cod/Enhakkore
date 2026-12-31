import { useState, type ReactNode } from 'react';
import { ScrollView, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from './Icon';
import { GradientFill } from './ImageScrim';
import { ImageWithFallback } from './ImageWithFallback';
import { PressableScale } from './PressableScale';
import { Text } from './Text';
import { useTheme } from './theme';

/*
 * The pieces every detail page is made of (an event, an activity, a place, a trip, a project):
 * a tall picture with round buttons on it, a rounded sheet that rides up over the picture,
 * plain fact rows, and one bar at the bottom with the one thing to do.
 */

/** A round button on a picture: white on a dark glass, so it reads on any photo and in both themes. */
export function HeroButton({ icon, label, onPress, on, testID }: { icon: IconName; label: string; onPress: () => void; /** Saved: the icon is filled in. */ on?: boolean; testID?: string }) {
  const t = useTheme();
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityState={on === undefined ? undefined : { selected: on }} hitSlop={4} testID={testID} style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.scrim }}>
      <Icon name={icon} size={21} color={on && icon === 'heart' ? t.colors.likeOnImage : t.colors.onImage} filled={on} />
    </PressableScale>
  );
}

/** How far the sheet rides up over the picture. */
export const PANEL_LIFT = 26;

/** The picture (or several, swiped sideways) at the top of a detail page. */
export function DetailHero({ images, label, height, left, right, children }: { images: (string | null | undefined)[]; /** What the pictures are of. */ label: string; height?: number; left?: ReactNode; right?: ReactNode; /** Words or a control over the picture's lower half. */ children?: ReactNode }) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const [at, setAt] = useState(0);
  const pictures = images.filter((x): x is string => !!x);
  const high = height ?? Math.round(Math.min(460, width * (pictures.length ? 1.02 : 0.6)));
  return (
    <View style={{ width: '100%', height: high, backgroundColor: t.colors.header, overflow: 'hidden' }} testID="detail-hero">
      {pictures.length > 1 ? (
        <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} scrollEventThrottle={32} onScroll={(e) => setAt(Math.max(0, Math.min(pictures.length - 1, Math.round(e.nativeEvent.contentOffset.x / Math.max(1, width)))))} testID="detail-hero-pictures">
          {pictures.map((uri, i) => <ImageWithFallback key={uri} uri={uri} width={width} radius={0} fallback="gradient" priority={i ? 'normal' : 'high'} label={i ? `${label} (${i + 1})` : label} style={{ width, height: high }} />)}
        </ScrollView>
      ) : (
        <ImageWithFallback uri={pictures[0]} width={width} radius={0} fallback="gradient" priority="high" label={label} style={{ width: '100%', height: high }} />
      )}
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 120 }}>
        <GradientFill stops={[{ offset: 0, color: t.colors.scrim, opacity: 0.7 }, { offset: 1, color: t.colors.scrim, opacity: 0 }]} />
      </View>
      {children ? (
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: t.space[4], paddingTop: 72, paddingBottom: PANEL_LIFT + t.space[4] }}>
          <GradientFill stops={[{ offset: 0, color: t.colors.scrim, opacity: 0 }, { offset: 0.5, color: t.colors.scrim, opacity: 0.8 }, { offset: 1, color: t.colors.scrim, opacity: 1.15 }]} />
          {children}
        </View>
      ) : null}
      {pictures.length > 1 ? (
        <View aria-hidden pointerEvents="none" style={{ position: 'absolute', left: t.space[4], bottom: PANEL_LIFT + 12, flexDirection: 'row', gap: 5 }}>
          {pictures.map((uri, i) => <View key={uri} style={{ width: Math.min(44, (width - 80) / pictures.length), height: 3, borderRadius: 2, backgroundColor: t.colors.onImage, opacity: i === at ? 1 : 0.45 }} />)}
        </View>
      ) : null}
      <SafeAreaView edges={['top']} pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: 0 }}>
        <View pointerEvents="box-none" style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: t.space[4], paddingTop: t.space[2] }}>
          <View style={{ flexDirection: 'row', gap: t.space[2] }}>{left}</View>
          <View style={{ flexDirection: 'row', gap: t.space[2] }}>{right}</View>
        </View>
      </SafeAreaView>
    </View>
  );
}

/** The rounded sheet under the picture that holds the page. */
export function DetailPanel({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return <View style={[{ marginTop: -PANEL_LIFT, borderTopLeftRadius: PANEL_LIFT, borderTopRightRadius: PANEL_LIFT, backgroundColor: t.colors.background, padding: t.space[4], paddingTop: t.space[5], gap: t.space[4] }, style]}>{children}</View>;
}

/** One fact: a line icon, the fact in bold, a quiet second line, and perhaps a small button. */
export function FactRow({ icon, title, sub, trailing, testID }: { icon: IconName; title: ReactNode; sub?: ReactNode; trailing?: ReactNode; testID?: string }) {
  const t = useTheme();
  return (
    <View testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: 44 }}>
      <View aria-hidden style={sub ? { alignSelf: 'flex-start', paddingTop: 3 } : undefined}><Icon name={icon} size={22} /></View>
      <View style={{ flex: 1, minWidth: 0 }}>
        {typeof title === 'string' ? <Text weight="semibold">{title}</Text> : title}
        {typeof sub === 'string' ? <Text variant="caption" tone="muted">{sub}</Text> : sub}
      </View>
      {trailing}
    </View>
  );
}

/** The bar at the bottom of a page: what it costs (or a short line) on the left, the one thing to do on the right. */
export function FootBar({ title, note, children, testID }: { title?: string; note?: string; children?: ReactNode; testID?: string }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View testID={testID} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: t.space[4], paddingHorizontal: t.space[4], paddingTop: t.space[3], paddingBottom: t.space[3] + insets.bottom, backgroundColor: t.colors.surface, borderTopWidth: 1, borderTopColor: t.colors.border }}>
      {title || note ? (
        <View style={{ flexShrink: 1, minWidth: 0, maxWidth: children ? '42%' : '100%' }}>
          {title ? <Text weight="bold" numberOfLines={1} maxFontSizeMultiplier={1.3}>{title}</Text> : null}
          {note ? <Text variant="caption" tone="muted" numberOfLines={2} maxFontSizeMultiplier={1.3}>{note}</Text> : null}
        </View>
      ) : null}
      {children ? <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', gap: t.space[2] }}>{children}</View> : null}
    </View>
  );
}

/** Square buttons in a row, an icon over one word (Map, Call, Website, Save). At most four, so each stays easy to hit. */
export function QuickTiles({ items, testID }: { items: { key: string; icon: IconName; label: string; onPress: () => void; on?: boolean; tone?: 'danger'; testID?: string }[]; testID?: string }) {
  const t = useTheme();
  return (
    <View testID={testID} style={{ flexDirection: 'row', gap: t.space[2] }}>
      {items.map((x) => {
        const ink = x.tone === 'danger' ? t.colors.danger : t.colors.text;
        return (
          <PressableScale key={x.key} onPress={x.onPress} accessibilityRole="button" accessibilityLabel={x.label} accessibilityState={x.on === undefined ? undefined : { selected: x.on }} testID={x.testID} style={{ flex: 1, minWidth: 0, minHeight: 68, borderRadius: 14, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface, alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 4 }}>
            <Icon name={x.icon} size={22} color={x.on && x.icon === 'heart' ? t.colors.like : ink} filled={x.on} />
            <Text variant="caption" weight="semibold" numberOfLines={1} maxFontSizeMultiplier={1.15} style={{ color: ink }}>{x.label}</Text>
          </PressableScale>
        );
      })}
    </View>
  );
}
