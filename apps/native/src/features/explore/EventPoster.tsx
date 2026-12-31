import { useTranslation } from 'react-i18next';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import { FavouriteButton, GradientFill, Icon, ImageWithFallback, PressableScale, Text, useTheme, type IconName } from '@/ui';
import { SideStretch } from '@/ui/SideStretch';
import { RailHead, longDay, useLocale, type RailItem } from './RailCard';

/*
 * An event looks like an invitation, not like an activity card: one tall poster with its name, day and
 * place set in the middle, low over the picture (owner, 31 December 2026: "as the apple events card is").
 */

const EDGE = 16;
const GAP = 12;

/** One large poster and the edge of the next in a row; `small` where events are a guest on another tab. */
export function posterSize(screen: number, small = false): { width: number; height: number } {
  const width = Math.round(Math.min(small ? 260 : 340, screen * (small ? 0.58 : 0.76)));
  return { width, height: Math.round(width * 1.3) };
}

export function EventPoster({ item, width, height, testID = 'explore-event-card' }: { item: RailItem; width: number; height: number; testID?: string }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const locale = useLocale();
  const white = t.colors.onImage;
  const when = item.date ? longDay(item.date, locale) : null;
  const small = width < 270;
  // Without a picture a dark page needs a lighter card with an edge, or the card disappears into it.
  const bare = t.name === 'dark' ? 0.3 : 0.9;
  return (
    <View style={{ width, height }}>
      <PressableScale
        onPress={item.onPress}
        accessibilityRole="link"
        accessibilityLabel={[item.title, when, item.place, item.count, item.quiet ? item.action : null].filter(Boolean).join('. ')}
        testID={testID}
        scaleTo={t.motion.scale.card}
        style={{ width, height, borderRadius: 26, overflow: 'hidden', borderWidth: item.image ? 0 : 1, borderColor: t.colors.border }}
      >
        <ImageWithFallback uri={item.image} width={width} radius={0} fallback="gradient" recyclingKey={item.key} style={{ height }}>
          <GradientFill stops={[{ offset: 0, color: t.colors.scrim, opacity: item.image ? 0.2 : bare }, { offset: 0.3, color: t.colors.scrim, opacity: item.image ? 0 : bare }, { offset: 0.62, color: t.colors.scrim, opacity: 0.85 }, { offset: 1, color: t.colors.scrim, opacity: 1.25 }]} />
          <View style={{ flex: 1, justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: small ? 14 : 20, paddingBottom: small ? 16 : 22, gap: small ? 4 : 6 }}>
            <Text weight="bold" numberOfLines={3} maxFontSizeMultiplier={1.2} style={{ textAlign: 'center', color: white, fontSize: small ? 20 : 27, lineHeight: small ? 24 : 32 }}>{item.title}</Text>
            {when ? <Text weight="semibold" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ textAlign: 'center', color: white, fontSize: small ? 13 : 15 }}>{when}</Text> : null}
            {item.place ? <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ textAlign: 'center', color: white, fontSize: small ? 13 : 15 }}>{item.place}</Text> : null}
            {item.count ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 }}>
                <Icon name="users" size={14} color={white} />
                <Text variant="caption" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ color: white }}>{item.count}</Text>
              </View>
            ) : null}
          </View>
          {item.quiet && item.action ? (
            <View style={{ position: 'absolute', left: 12, top: 12, borderRadius: 14, paddingHorizontal: 11, height: 28, justifyContent: 'center', backgroundColor: t.colors.scrim }}>
              <Text variant="caption" weight="semibold" maxFontSizeMultiplier={1.15} style={{ color: white }}>{item.action}</Text>
            </View>
          ) : null}
        </ImageWithFallback>
      </PressableScale>
      {item.save ? (
        <FavouriteButton variant="overlay" size="sm" saved={item.save.on} onToggle={item.save.toggle} label={item.save.on ? tr('explore.unsave', { title: item.title }) : tr('explore.save', { title: item.title })} testID="explore-save" style={{ position: 'absolute', right: 10, top: 10 }} />
      ) : null}
    </View>
  );
}

/** A row of posters, the next one showing its edge. */
export function EventRow({ icon, title, items, onAll, small, testID }: { icon: IconName; title: string; items: RailItem[]; onAll?: () => void; small?: boolean; testID: string }) {
  const { width, height } = posterSize(useWindowDimensions().width, small);
  if (!items.length) return null;
  return (
    <View testID={testID} style={{ gap: 6 }}>
      <RailHead icon={icon} title={title} onAll={onAll} testID={testID} />
      <SideStretch>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} decelerationRate="fast" snapToInterval={width + GAP} snapToAlignment="start" contentContainerStyle={{ paddingHorizontal: EDGE, gap: GAP }}>
          {items.map((item) => <EventPoster key={item.key} item={item} width={width} height={height} />)}
        </ScrollView>
      </SideStretch>
    </View>
  );
}
