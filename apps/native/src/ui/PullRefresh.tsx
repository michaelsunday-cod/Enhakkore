import type { ReactNode } from 'react';
import { Platform, RefreshControl, StyleSheet, View, type RefreshControlProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { FadeIn, FadeOut, ReduceMotion } from 'react-native-reanimated';
import { WeaveSpinner } from './Loader';
import { useTheme } from './theme';

/** The logo's size, and where its middle sits: above the content on iPhone, on the phone's own disc on Android. */
const SIZE = { ios: 28, android: 24 };
const IOS_ROOM = 60;
/** Android rests its 40-point disc 24 points below the top of the list. */
const ANDROID_DISC = { top: 24, size: 40 };

export interface PullRefreshProps extends Omit<RefreshControlProps, 'children'> {
  children?: ReactNode;
}

/**
 * Pull to refresh with the logo in place of the phone's spinner: `<ScrollView refreshControl={<PullRefresh {...pull} />}>`.
 * The pull itself stays the phone's own, so it feels and scrolls as every other app does; only
 * the drawing is ours. On iPhone the logo waits above the page and shows as it is pulled down. On
 * Android it sits on the phone's own round disc, which slides in empty and is filled as it starts.
 */
export function PullRefresh({ tintColor, colors, progressBackgroundColor, style, children, ...rest }: PullRefreshProps) {
  const t = useTheme();
  const refreshing = !!rest.refreshing;
  const ink = (tintColor ?? colors?.[0] ?? t.colors.text) as string;
  const disc = progressBackgroundColor ?? t.colors.surfaceRaised;

  if (Platform.OS === 'ios') {
    return (
      <>
        <RefreshControl {...rest} tintColor="transparent" />
        {/* No height of its own, so the page is not made longer. */}
        <View pointerEvents="none" collapsable={false} style={styles.above} accessibilityElementsHidden>
          <View collapsable={false} style={styles.room}>
            <WeaveSpinner size={SIZE.ios} color={ink} running={refreshing} />
          </View>
        </View>
      </>
    );
  }

  // Elsewhere the list is this control's child, and the drawing goes over it.
  const box = StyleSheet.flatten(style as StyleProp<ViewStyle>);
  return (
    <View style={box}>
      {/* The phone always draws its own arc, so it is given the disc's colour. */}
      <RefreshControl {...rest} style={styles.fill} colors={[disc]} tintColor="transparent" progressBackgroundColor={disc}>
        {children as never}
      </RefreshControl>
      {refreshing ? (
        <Animated.View
          testID="pull-refresh-logo"
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          entering={FadeIn.duration(150).reduceMotion(ReduceMotion.System)}
          // The disc shrinks away as soon as the page is ready, so the logo leaves with it.
          exiting={FadeOut.duration(120).reduceMotion(ReduceMotion.System)}
          style={[styles.disc, { top: ANDROID_DISC.top + (rest.progressViewOffset ?? 0) }]}
        >
          <WeaveSpinner size={SIZE.android} color={ink} />
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flexGrow: 1, flexShrink: 1 },
  above: { position: 'absolute', top: 0, left: 0, right: 0, height: 0 },
  room: { position: 'absolute', left: 0, right: 0, top: -IOS_ROOM, height: IOS_ROOM, alignItems: 'center', justifyContent: 'center' },
  disc: { position: 'absolute', left: 0, right: 0, height: ANDROID_DISC.size, alignItems: 'center', justifyContent: 'center', zIndex: 10, elevation: 10 },
});
