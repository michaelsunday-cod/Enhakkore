import { RECAP_REACTIONS, type Recap } from '@enhakkore/api-client';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { memo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import { sized } from '@/core/images';
import { Avatar } from '@/features/chats/Avatar';
import { GradientFill, Icon, PressableScale, Text, useTheme, type IconName } from '@/ui';
import { selection } from '@/ui/haptics';
import { SectionPager } from '@/ui/SectionPager';
import { absolute } from '../impact/data';
import { memberPath } from '../members/data';
import { useAgo, useRecapActions } from './actions';
import { videoPoster } from './data';
import { RecapCommentsSheet } from './RecapComments';

const HEART = RECAP_REACTIONS[0];
/** How far the shade behind the words reaches up into the photo before the first line. */
const FADE = 88;

export interface RecapReelProps {
  recap: Recap;
  width: number;
  height: number;
  /** The rounded card in the feed, or the whole screen. */
  full?: boolean;
  /** Room for the phone's own edges in full screen. */
  top?: number;
  bottom?: number;
  /** A tap on the picture (the card opens in full screen). */
  onOpen?: () => void;
  /** Swiped away to the right, past the first part (full screen). */
  onSwipeAway?: () => void;
  onRemoved?: () => void;
  /** The line at the bottom in full screen. */
  footer?: ReactNode;
}

/** One recap as a reel: its photos and videos edge to edge, with everything else on top. */
export const RecapReel = memo(function RecapReel({ recap, width, height, full = false, top = 0, bottom = 0, onOpen, onSwipeAway, onRemoved, footer }: RecapReelProps) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const ago = useAgo();
  const { state, react, share, menu, hasMenu, canRestore, hidden, note, who, sheet } = useRecapActions(recap, onRemoved);
  const [talking, setTalking] = useState(false);
  const [part, setPart] = useState(0);
  const [choosing, setChoosing] = useState(false);
  const progress = useSharedValue(0);
  const white = t.colors.onImage;
  const media = recap.media;
  const profile = memberPath(recap.author.username);
  const total = Object.values(state.reactions).reduce((a, b) => a + b, 0);
  const chosen = state.mine[0];

  const picture = (i: number) => {
    const item = media[i];
    const uri = item ? absolute(item.url)! : absolute(recap.activity.coverImage);
    const video = item?.kind === 'VIDEO';
    const shown = video && uri ? videoPoster(uri) : uri;
    return (
      <Pressable
        onPress={onOpen}
        disabled={!onOpen}
        accessible={!!onOpen}
        accessibilityRole="button"
        accessibilityLabel={tr('recaps.watch', { name: who })}
        testID={onOpen ? 'reel-open' : undefined}
        style={{ width, height, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.header }}
      >
        {shown ? <Image source={{ uri: sized(shown, width) }} style={StyleSheet.absoluteFill} contentFit="cover" recyclingKey={shown} transition={120} accessibilityIgnoresInvertColors /> : null}
        {video && uri ? (
          <PressableScale onPress={() => void WebBrowser.openBrowserAsync(uri)} accessibilityLabel={tr('recaps.playVideo')} testID="reel-play" style={{ width: 68, height: 68, borderRadius: 34, backgroundColor: t.colors.scrim, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="play" size={32} color={white} filled />
          </PressableScale>
        ) : null}
      </Pressable>
    );
  };
  const paged = media.length > 1 || !!onSwipeAway;

  return (
    <View testID="recap-reel" style={{ width, height, overflow: 'hidden', borderRadius: full ? 0 : 18, backgroundColor: t.colors.header }}>
      {paged ? (
        <SectionPager testID="reel-parts" index={part} onIndex={setPart} progress={progress} onPastStart={onSwipeAway} pages={Array.from({ length: Math.max(1, media.length) }, (_, i) => ({ key: String(i), render: () => picture(i) }))} />
      ) : (
        picture(0)
      )}
      <GradientFill style={{ bottom: undefined, height: top + 72 }} stops={[{ offset: 0, color: t.colors.scrim, opacity: 0.6 }, { offset: 1, color: t.colors.scrim, opacity: 0 }]} />

      {media.length > 1 ? (
        <View accessible accessibilityLabel={tr('recaps.part', { n: part + 1, total: media.length })} testID="reel-marks" style={{ position: 'absolute', left: 12, right: 12, top: top + 12, flexDirection: 'row', gap: 4 }}>
          {media.map((m, i) => <View key={m.url} style={{ flex: 1, height: 3, borderRadius: 2, backgroundColor: white, opacity: i <= part ? 1 : 0.4 }} />)}
        </View>
      ) : null}

      <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, paddingTop: FADE, paddingBottom: 16 + bottom, gap: 12 }}>
        {/* Tied to the words, not to the photo: it is already dark where the first line starts, however long the caption, even over a white photo. */}
        <GradientFill testID="reel-fade" style={{ bottom: undefined, height: FADE }} stops={[{ offset: 0, color: t.colors.scrim, opacity: 0 }, { offset: 0.5, color: t.colors.scrim, opacity: 0.32 }, { offset: 1, color: t.colors.scrim, opacity: 0.8 }]} />
        <GradientFill testID="reel-shade" style={{ top: FADE }} stops={[{ offset: 0, color: t.colors.scrim, opacity: 0.8 }, { offset: 1, color: t.colors.scrim, opacity: 1.2 }]} />
        <View pointerEvents="box-none" style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 12 }}>
          <View pointerEvents="box-none" style={{ flex: 1, minWidth: 0, gap: 10 }}>
            {hidden ? <Text variant="caption" weight="bold" testID="recap-hidden" style={{ color: white }}>{tr('recaps.hiddenByModerator')}</Text> : null}
            <Pressable disabled={!profile} onPress={() => profile && router.push(profile)} accessibilityRole={profile ? 'link' : undefined} testID="reel-author" style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Avatar name={recap.author.username ?? recap.author.name} uri={absolute(recap.author.avatarUrl)} size={40} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text weight="bold" numberOfLines={1} style={{ color: white, flexShrink: 1 }}>{who}</Text>
                  {recap.attended ? <Icon name="badge-check" size={16} color={white} accessibilityLabel={tr('recaps.attendedHint')} testID="recap-attended" /> : null}
                  <Text variant="caption" numberOfLines={1} style={{ color: white }}>{ago(recap.createdAt)}</Text>
                </View>
                {recap.author.name && recap.author.name !== who ? <Text variant="caption" numberOfLines={1} testID="reel-name" style={{ color: white }}>{recap.author.name}</Text> : null}
              </View>
            </Pressable>
            {recap.caption ? <Text numberOfLines={full ? 5 : 2} style={{ color: white, lineHeight: 21 }}>{recap.caption}</Text> : null}
            <PressableScale onPress={() => router.push(`/activities/${encodeURIComponent(recap.activity.slug)}`)} accessibilityRole="link" accessibilityLabel={recap.activity.title} testID="recap-activity" containerStyle={{ alignSelf: 'flex-start', maxWidth: '100%' }} style={{ minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, overflow: 'hidden', paddingHorizontal: 14 }}>
              <View style={[StyleSheet.absoluteFill, { backgroundColor: white, opacity: 0.2 }]} />
              <Text weight="semibold" numberOfLines={1} style={{ color: white, flexShrink: 1 }}>{recap.activity.title}</Text>
              <Icon name="chevron-right" size={18} color={white} />
            </PressableScale>
          </View>
          <View style={{ alignItems: 'center', gap: 14, width: 52 }}>
            <Side
              icon="heart"
              filled={!!chosen}
              emoji={chosen && chosen !== HEART ? chosen : undefined}
              text={total ? String(total) : undefined}
              label={tr('recaps.react', { emoji: HEART })}
              selected={!!chosen}
              testID="reel-heart"
              onPress={() => { selection(); setChoosing(false); void react(chosen && chosen !== HEART ? (chosen as typeof HEART) : HEART); }}
              onLongPress={() => { selection(); setChoosing((c) => !c); }}
              more={tr('recaps.reactMore')}
            />
            <Side icon="message-circle" text={String(recap.comments)} label={tr('recaps.commentsCount', { count: recap.comments })} testID="recap-comments" onPress={() => setTalking(true)} />
            <Side icon="send" text={tr('recaps.send')} label={tr('common.share')} testID="reel-share" onPress={share} />
            {hasMenu ? <Side icon="ellipsis" label={canRestore ? tr('recaps.restore') : recap.canReport ? tr('report.menu') : tr('recaps.removeTitle')} testID="recap-menu" onPress={menu} /> : null}
          </View>
        </View>
        {choosing ? (
          <View testID="reel-reactions" style={{ alignSelf: 'flex-end', flexDirection: 'row', borderRadius: 24, padding: 4, backgroundColor: t.colors.surface }}>
            {RECAP_REACTIONS.map((e) => (
              <Pressable key={e} onPress={() => { setChoosing(false); void react(e); }} accessibilityRole="button" accessibilityState={{ selected: state.mine.includes(e) }} accessibilityLabel={tr('recaps.react', { emoji: e })} style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: state.mine.includes(e) ? t.colors.goldSoft : 'transparent' }}>
                <Text style={{ fontSize: 22, lineHeight: 28 }}>{e}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {note ? <Text variant="caption" accessibilityLiveRegion="polite" style={{ color: white }}>{note}</Text> : null}
        {footer}
      </View>
      {sheet}
      <RecapCommentsSheet recapId={recap.id} count={recap.comments} activity={recap.activity.slug} visible={talking} onClose={() => setTalking(false)} />
    </View>
  );
});

function Side({ icon, filled, emoji, text, label, selected, testID, onPress, onLongPress, more }: { icon: IconName; filled?: boolean; emoji?: string; text?: string; label: string; selected?: boolean; testID: string; onPress: () => void; onLongPress?: () => void; more?: string }) {
  const t = useTheme();
  return (
    <PressableScale
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityLabel={text && /^\d/.test(text) && icon === 'heart' ? `${label}, ${text}` : label}
      accessibilityState={{ selected }}
      accessibilityActions={more ? [{ name: 'longpress', label: more }] : undefined}
      onAccessibilityAction={more ? (e) => { if (e.nativeEvent.actionName === 'longpress') onLongPress?.(); } : undefined}
      testID={testID}
      hitSlop={5}
      style={{ minWidth: 48, minHeight: 40, alignItems: 'center', justifyContent: 'center', gap: 3 }}
    >
      {emoji ? <Text style={{ fontSize: 24, lineHeight: 30 }}>{emoji}</Text> : <Icon name={icon} size={28} color={filled && icon === 'heart' ? t.colors.recapLike : t.colors.onImage} filled={filled} />}
      {text ? <Text variant="caption" weight="semibold" maxFontSizeMultiplier={1.2} numberOfLines={1} style={{ color: t.colors.onImage }}>{text}</Text> : null}
    </PressableScale>
  );
}
