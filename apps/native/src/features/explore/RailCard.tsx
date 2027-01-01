import type { ExploreCard } from '@enhakkore/api-client';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import { FavouriteButton, GradientFill, Icon, ImageWithFallback, PressableScale, Text, useTheme, type IconName } from '@/ui';
import { SideStretch } from '@/ui/SideStretch';
import { countKey, type CampaignCard } from '../voting/data';
import { VoteArt } from '../voting/memberParts';

/** One picture card in a row, already in the member's language. */
export interface RailItem {
  key: string;
  title: string;
  image: string | null;
  /** Drawn instead of a photo when there is none. */
  art?: ReactNode;
  /** The day it happens (or closes), for the badge. */
  date?: string | null;
  line?: string;
  /** Where it is, on its own (event posters). */
  place?: string;
  lineIcon?: IconName;
  count?: string;
  /** What opening it leads to, or that it is full or closed. */
  action?: string;
  /** Full or closed: said plainly, not as something to press. */
  quiet?: boolean;
  onPress: () => void;
  save?: { on: boolean; toggle: () => void };
}

const EDGE = 16;
const GAP = 10;
export const RAIL_HEIGHT = 188;
/** Two cards and about a third of the next. */
export function railCardWidth(screen: number): number {
  return Math.round(Math.min(220, (screen - EDGE - 2 * GAP) / 2.32));
}

const zone = 'Africa/Dar_es_Salaam';
function day(iso: string, locale: string): { month: string; day: string; time: string } | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return {
    month: d.toLocaleDateString(locale, { month: 'short', timeZone: zone }),
    day: d.toLocaleDateString(locale, { day: 'numeric', timeZone: zone }),
    time: d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: zone }),
  };
}
/** "Sat 14 Mar, 19:00" */
export function longDay(iso: string, locale: string): string | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: zone })}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: zone })}`;
}
export const useLocale = () => (useTranslation().i18n.language === 'sw' ? 'sw-TZ' : 'en-GB');

/** An Explore card as a picture card. Only what the server sent. */
export function useRailItem() {
  const { t: tr } = useTranslation();
  const locale = useLocale();
  return (c: ExploreCard, onPress: () => void, save?: RailItem['save']): RailItem => {
    const when = c.startsAt ? day(c.startsAt, locale) : null;
    const where = c.global ? tr('explore.worldwide').replace(/^\P{L}+/u, '') : c.city || c.where || c.country || '';
    const over = c.registration === 'FULL' ? tr('explore.full') : c.registration === 'CLOSED' ? (c.type === 'EVENT' ? tr('explore.ended') : tr('explore.closed')) : null;
    return {
      key: `${c.type}:${c.id}`,
      title: c.title,
      image: c.image,
      date: c.startsAt,
      line: [when?.time, where].filter(Boolean).join(', '),
      lineIcon: c.global ? 'globe' : 'map-pin',
      place: where || undefined,
      count: c.count > 0 ? `${c.count.toLocaleString()} ${c.countLabel}` : undefined,
      action: over ?? (c.type === 'EVENT' ? tr('voting.view') : tr('community.join')),
      quiet: !!over,
      onPress,
      save,
    };
  };
}

export function useVoteItem() {
  const { t: tr } = useTranslation();
  const locale = useLocale();
  return (c: CampaignCard, onPress: () => void): RailItem => {
    const closes = day(c.closesAt, locale);
    return {
      key: `VOTE:${c.id}`,
      title: c.title,
      image: c.coverImage,
      art: c.byMember && !c.coverImage ? <VoteArt kind={c.kind} cover={null} width={220} /> : undefined,
      line: tr('voting.closes', { when: closes ? `${closes.day} ${closes.month}` : '' }),
      lineIcon: 'clock',
      count: tr(countKey(c), { count: c.candidates }),
      action: tr('voting.vote'),
      onPress,
    };
  };
}

export function RailCard({ item, width }: { item: RailItem; width: number }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const locale = useLocale();
  const when = item.date ? day(item.date, locale) : null;
  const white = t.colors.onImage;
  // Without a picture a dark page needs a lighter card with an edge, or the card disappears into it.
  const bare = t.name === 'dark' ? 0.3 : 0.9;
  const pictured = !!item.image || !!item.art;
  return (
    <View style={{ width, height: RAIL_HEIGHT }}>
      <PressableScale
        onPress={item.onPress}
        accessibilityRole="link"
        accessibilityLabel={[item.title, when ? `${when.day} ${when.month}` : null, item.line, item.count, item.quiet ? item.action : null].filter(Boolean).join('. ')}
        testID="explore-rail-card"
        scaleTo={t.motion.scale.card}
        style={{ width, height: RAIL_HEIGHT, borderRadius: 15, overflow: 'hidden', borderWidth: pictured ? 0 : 1, borderColor: t.colors.border }}
      >
        <ImageWithFallback uri={item.image} width={width} radius={0} fallback="gradient" recyclingKey={item.key} style={{ height: RAIL_HEIGHT }}>
          {item.art ? <View style={{ position: 'absolute', inset: 0 }}>{item.art}</View> : null}
          <GradientFill stops={[{ offset: 0, color: t.colors.scrim, opacity: pictured ? 0.25 : bare }, { offset: 0.34, color: t.colors.scrim, opacity: pictured ? 0.12 : bare }, { offset: 0.62, color: t.colors.scrim, opacity: 0.95 }, { offset: 1, color: t.colors.scrim, opacity: 1.15 }]} />
          <View style={{ flex: 1, justifyContent: 'flex-end', padding: 10, gap: 3 }}>
            <Text weight="bold" numberOfLines={2} maxFontSizeMultiplier={1.2} style={{ color: white, fontSize: 15, lineHeight: 18 }}>{item.title}</Text>
            {item.line ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Icon name={item.lineIcon ?? 'map-pin'} size={13} color={white} />
                <Text variant="caption" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ color: white, fontSize: 12.5, flexShrink: 1 }}>{item.line}</Text>
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6, minHeight: 30 }}>
              <Text variant="caption" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ color: white, fontSize: 12, flexShrink: 1 }}>{item.count ?? ''}</Text>
              {item.action ? (
                <View style={{ height: 29, borderRadius: 15, paddingHorizontal: item.quiet ? 0 : 12, justifyContent: 'center', borderWidth: item.quiet ? 0 : 1.2, borderColor: white }}>
                  <Text variant="caption" weight="bold" numberOfLines={1} maxFontSizeMultiplier={1.15} style={{ color: white, fontSize: 13 }}>{item.action}</Text>
                </View>
              ) : null}
            </View>
          </View>
          {when ? (
            <View style={{ position: 'absolute', left: 8, top: 8, width: 38, borderRadius: 9, overflow: 'hidden', backgroundColor: t.colors.onImage, alignItems: 'center' }}>
              <View style={{ alignSelf: 'stretch', alignItems: 'center', backgroundColor: t.colors.scrim }}>
                <Text maxFontSizeMultiplier={1} weight="semibold" style={{ color: white, fontSize: 11, lineHeight: 15 }}>{when.month}</Text>
              </View>
              <Text maxFontSizeMultiplier={1} weight="bold" style={{ color: t.name === 'dark' ? t.colors.background : t.colors.text, fontSize: 16, lineHeight: 21 }}>{when.day}</Text>
            </View>
          ) : null}
        </ImageWithFallback>
      </PressableScale>
      {item.save ? (
        <FavouriteButton variant="overlay" size="sm" saved={item.save.on} onToggle={item.save.toggle} label={item.save.on ? tr('explore.unsave', { title: item.title }) : tr('explore.save', { title: item.title })} testID="explore-save" style={{ position: 'absolute', right: 8, top: 8 }} />
      ) : null}
    </View>
  );
}

/** A row's name, with "View all" at its end. */
export function RailHead({ icon, title, onAll, testID }: { icon: IconName; title: string; onAll?: () => void; testID: string }) {
  const { t: tr } = useTranslation();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: EDGE, minHeight: 44 }}>
      <Icon name={icon} size={22} />
      <Text weight="bold" accessibilityRole="header" numberOfLines={1} style={{ flex: 1, fontSize: 19, lineHeight: 25 }}>{title}</Text>
      {onAll ? (
        <PressableScale onPress={onAll} accessibilityRole="button" accessibilityLabel={`${tr('explore.viewAll')}, ${title}`} testID={`${testID}-all`} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 }}>
          <Text variant="label" weight="semibold">{tr('explore.viewAll')}</Text>
          <Icon name="arrow-right" size={17} />
        </PressableScale>
      ) : null}
    </View>
  );
}

/** A named row: two cards and a third of the next, with everything behind "View all". */
export function RailRow({ icon, title, items, onAll, testID }: { icon: IconName; title: string; items: RailItem[]; onAll?: () => void; testID: string }) {
  const screen = useWindowDimensions().width;
  const width = railCardWidth(screen);
  if (!items.length) return null;
  return (
    <View testID={testID} style={{ gap: 6 }}>
      <RailHead icon={icon} title={title} onAll={onAll} testID={testID} />
      <SideStretch>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} decelerationRate="fast" snapToInterval={width + GAP} snapToAlignment="start" contentContainerStyle={{ paddingHorizontal: EDGE, gap: GAP }}>
        {items.map((item) => <RailCard key={item.key} item={item} width={width} />)}
      </ScrollView>
      </SideStretch>
    </View>
  );
}

/** The large pictures at the top, one at a time, with dots. */
export function Featured({ cards, onOpen }: { cards: ExploreCard[]; onOpen: (c: ExploreCard) => void }) {
  const t = useTheme();
  const locale = useLocale();
  const { t: tr } = useTranslation();
  const width = useWindowDimensions().width - EDGE * 2;
  const [at, setAt] = useState(0);
  useEffect(() => setAt((i) => Math.min(i, Math.max(0, cards.length - 1))), [cards.length]);
  const white = t.colors.onImage;
  if (!cards.length) return null;
  const tag = (icon: IconName, text: string): ReactNode => (
    <View style={{ position: 'absolute', left: 12, top: 12, maxWidth: '80%', flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 4, backgroundColor: t.colors.scrim }}>
      <Icon name={icon} size={15} color={white} />
      <Text variant="caption" weight="semibold" numberOfLines={1} style={{ color: white, flexShrink: 1 }}>{text}</Text>
    </View>
  );
  return (
    <View testID="explore-featured" style={{ gap: 9 }}>
      <SideStretch>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        snapToInterval={width + GAP}
        snapToAlignment="start"
        scrollEventThrottle={32}
        onScroll={(e) => setAt(Math.min(cards.length - 1, Math.max(0, Math.round(e.nativeEvent.contentOffset.x / (width + GAP)))))}
        contentContainerStyle={{ paddingHorizontal: EDGE, gap: GAP }}
      >
        {cards.map((c, i) => {
          const when = c.startsAt ? day(c.startsAt, locale) : null;
          const sub = c.summary || (when ? `${when.day} ${when.month}, ${when.time}` : c.recurring ? tr('explore.repeats') : c.category ?? '');
          const place = c.global ? tr('explore.worldwide').replace(/^\P{L}+/u, '') : c.city ?? c.country;
          return (
            <PressableScale key={c.id} onPress={() => onOpen(c)} accessibilityRole="link" accessibilityLabel={[c.title, sub, place].filter(Boolean).join('. ')} testID="explore-featured-card" scaleTo={t.motion.scale.card} style={{ width, height: 176, borderRadius: 18, overflow: 'hidden' }}>
              <ImageWithFallback uri={c.image} width={width} radius={0} priority={i === 0 ? 'high' : 'normal'} fallback="gradient" style={{ height: 176 }}>
                <GradientFill stops={[{ offset: 0.2, color: t.colors.scrim, opacity: 0 }, { offset: 0.62, color: t.colors.scrim, opacity: 0.8 }, { offset: 1, color: t.colors.scrim, opacity: 1.15 }]} />
                {place ? tag(c.global ? 'globe' : 'map-pin', place) : null}
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: 12, padding: 16 }}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text weight="bold" numberOfLines={2} maxFontSizeMultiplier={1.2} style={{ color: white, fontSize: 23, lineHeight: 28 }}>{c.title}</Text>
                    {sub ? <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ color: white, fontSize: 14, lineHeight: 19 }}>{sub}</Text> : null}
                  </View>
                  <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: white, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name="arrow-right" size={24} color={t.name === 'dark' ? t.colors.background : t.colors.text} />
                  </View>
                </View>
              </ImageWithFallback>
            </PressableScale>
          );
        })}
      </ScrollView>
      </SideStretch>
      {cards.length > 1 ? (
        <View aria-hidden style={{ flexDirection: 'row', justifyContent: 'center', gap: 7 }}>
          {cards.map((c, i) => <View key={c.id} style={{ width: i === at ? 18 : 6, height: 6, borderRadius: 3, backgroundColor: i === at ? t.colors.text : t.colors.borderStrong }} />)}
        </View>
      ) : null}
    </View>
  );
}
