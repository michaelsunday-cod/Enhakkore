import { RECAP_REACTIONS, type Recap } from '@enhakkore/api-client';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, View } from 'react-native';
import { Avatar } from '@/features/chats/Avatar';
import { Icon, Text, useTheme } from '@/ui';
import { absolute } from '../impact/data';
import { memberPath } from '../members/data';
import { useAgo, useRecapActions } from './actions';
import { videoPoster } from './data';
import { RecapCommentsSheet } from './RecapComments';

export { useAgo, useReportReasons } from './actions';

/**
 * One recap, as on the website: author (with Attended only when verified),
 * photos and videos to swipe through, the activity it belongs to, caption,
 * reactions, comments and share. Tapping comments opens the recap with its comments.
 */
export function RecapCard({ recap, showActivity = true, onOpen, onRemoved }: { recap: Recap; showActivity?: boolean; onOpen?: () => void; onRemoved?: () => void }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const ago = useAgo();
  const [index, setIndex] = useState(0);
  const [width, setWidth] = useState(0);
  const { state, react, share, menu, hasMenu, canRestore, hidden, note, who, sheet } = useRecapActions(recap, onRemoved);
  const [talking, setTalking] = useState(false);
  const profile = memberPath(recap.author.username);

  return (
    <View style={{ borderRadius: 16, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface, overflow: 'hidden' }} testID="recap-card">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], padding: t.space[3] }}>
        <Pressable disabled={!profile} onPress={() => profile && router.push(profile)} accessibilityRole={profile ? 'link' : undefined} style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: t.space[2] }}>
          <Avatar name={recap.author.username ?? recap.author.name} uri={absolute(recap.author.avatarUrl)} size={36} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text weight="bold" numberOfLines={1} style={{ flexShrink: 1 }}>{who}</Text>
              {recap.attended ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 999, paddingHorizontal: 6, paddingVertical: 1, backgroundColor: t.colors.successSurface }} accessibilityLabel={tr('recaps.attendedHint')}>
                  <Icon name="check" size={12} strokeWidth={3} color={t.colors.success} />
                  <Text variant="caption" weight="bold" style={{ color: t.colors.success }} testID="recap-attended">{tr('recaps.attended')}</Text>
                </View>
              ) : null}
            </View>
            <Text variant="caption" tone="muted" numberOfLines={1}>{[ago(recap.createdAt), recap.community?.name].filter(Boolean).join(' · ')}</Text>
          </View>
        </Pressable>
        {hasMenu ? (
          <Pressable onPress={menu} accessibilityRole="button" accessibilityLabel={canRestore ? tr('recaps.restore') : recap.canReport ? tr('report.menu') : tr('recaps.removeTitle')} hitSlop={8} testID="recap-menu" style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="ellipsis" size={20} color={t.colors.textMuted} />
          </Pressable>
        ) : null}
      </View>

      {hidden ? (
        <View style={{ marginHorizontal: t.space[3], marginBottom: t.space[2], borderRadius: 12, paddingHorizontal: t.space[3], paddingVertical: t.space[2], backgroundColor: t.colors.background }} testID="recap-hidden">
          <Text variant="caption" weight="bold" tone="muted">{tr('recaps.hiddenByModerator')}</Text>
        </View>
      ) : null}

      {recap.media.length ? (
        <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ backgroundColor: t.colors.header }}>
          {width ? (
            <FlatList
              data={recap.media}
              keyExtractor={(m) => m.url}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / Math.max(1, width)))}
              renderItem={({ item }) => {
                const uri = absolute(item.url)!;
                if (item.kind === 'VIDEO') {
                  const poster = videoPoster(uri);
                  return (
                    <Pressable onPress={() => void WebBrowser.openBrowserAsync(uri)} accessibilityRole="button" accessibilityLabel={tr('recaps.playVideo')} style={{ width, height: width * 1.25, alignItems: 'center', justifyContent: 'center' }}>
                      {poster ? <Image source={{ uri: poster }} style={{ position: 'absolute', width, height: width * 1.25 }} contentFit="cover" /> : null}
                      <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: t.colors.scrim, alignItems: 'center', justifyContent: 'center' }}>
                        <Icon name="play" size={32} color={t.colors.onImage} filled />
                      </View>
                    </Pressable>
                  );
                }
                return <Image source={{ uri }} style={{ width, height: width * 1.25 }} contentFit="cover" accessibilityIgnoresInvertColors />;
              }}
            />
          ) : (
            <View style={{ aspectRatio: 0.8 }} />
          )}
          {recap.media.length > 1 ? (
            <View style={{ position: 'absolute', right: 8, top: 8, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: t.colors.scrim }}>
              <Text variant="caption" weight="semibold" style={{ color: t.colors.onImage }}>{`${index + 1}/${recap.media.length}`}</Text>
            </View>
          ) : null}
        </View>
      ) : null}

      <View style={{ padding: t.space[3], gap: t.space[2] }}>
        {showActivity ? (
          <Pressable onPress={() => router.push(`/activities/${encodeURIComponent(recap.activity.slug)}`)} accessibilityRole="link" testID="recap-activity" style={{ alignSelf: 'flex-start', maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, backgroundColor: t.colors.background }}>
            <Icon name="map-pin" size={14} color={t.colors.textMuted} />
            <Text variant="caption" weight="bold" numberOfLines={1} style={{ flexShrink: 1 }}>{recap.activity.title}</Text>
          </Pressable>
        ) : null}
        {recap.caption ? <Text style={{ lineHeight: 21 }}>{recap.caption}</Text> : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
          {RECAP_REACTIONS.map((e) => {
            const on = state.mine.includes(e);
            return (
              <Pressable key={e} onPress={() => void react(e)} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={tr('recaps.react', { emoji: e })} style={{ minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: 999, paddingHorizontal: 10, borderWidth: 1, borderColor: on ? t.colors.primary : t.colors.border, backgroundColor: on ? t.colors.background : 'transparent' }}>
                <Text>{e}</Text>
                {state.reactions[e] ? <Text variant="caption" weight={on ? 'bold' : 'regular'}>{state.reactions[e]}</Text> : null}
              </Pressable>
            );
          })}
          <View style={{ flex: 1 }} />
          <Pressable onPress={onOpen ?? (() => setTalking(true))} accessibilityRole="button" accessibilityLabel={tr('recaps.commentsCount', { count: recap.comments })} hitSlop={6} style={{ minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 6 }} testID="recap-comments">
            <Icon name="message-circle" size={20} />
            <Text weight="semibold">{recap.comments}</Text>
          </Pressable>
          <Pressable onPress={share} accessibilityRole="button" accessibilityLabel={tr('common.share')} hitSlop={6} style={{ minHeight: 36, justifyContent: 'center', paddingHorizontal: 6 }}>
            <Icon name="send" size={20} />
          </Pressable>
        </View>
        {note ? <Text variant="caption" tone="muted" accessibilityLiveRegion="polite">{note}</Text> : null}
      </View>
      {sheet}
      <RecapCommentsSheet recapId={recap.id} count={recap.comments} activity={recap.activity.slug} visible={talking} onClose={() => setTalking(false)} />
    </View>
  );
}
