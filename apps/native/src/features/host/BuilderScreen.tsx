import { pageStretch } from '@/ui/PullRefresh';
import { ApiError } from '@enhakkore/api-client';
import { formatMoney, missingDetails, type Money } from '@enhakkore/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Children, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, Pressable, ScrollView, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { client } from '@/core/api';
import { errorMessage } from '@/core/errors';
import { uploadFile } from '@/core/upload';
import { useSession } from '@/core/session/SessionProvider';
import Animated, { FadeIn, LinearTransition, ReduceMotion } from 'react-native-reanimated';
import { Button, Card, Finish, FootBar, Icon, OfflineBanner, PressableScale, ScreenHeader, Text, useTheme, type IconName } from '@/ui';
import { createDraft, hostKeys, publishedFrom, readLocalCopy, updateDraft, useCities, useHostConfig, useHostCountries, useHostDrafts, writeLocalCopy } from './data';
import {
  EMPTY,
  chooseKind,
  completion,
  decisionFor,
  draftBody,
  fieldSummary,
  firstGap,
  formFromDraft,
  paidRefusal as paidRefusalFor,
  priceMinor,
  publishBody,
  sessionPreview,
  sheetForError,
  siblings,
  startIso,
  type ConfigOption,
  type Form,
  type GapSheet,
  type Published,
} from './form';
import { kindIcon } from './icons';
import { Pill, Row, Sheet, ToggleRow, niceDate, tap } from './parts';
import { FieldSheet, GalleryStrip, HostSheet, JoinSheet, KindGrid, KindSheet, MoreSheet, TripSheet, WhenSheet, WhereSheet } from './sheets';
import { Loader } from '@/ui/Loader';

type SheetId = 'kind' | 'when' | 'where' | 'join' | 'host' | 'more' | 'trip' | 'preview' | `field:${string}`;

/** A picked photo as a small JPEG (2048 px on the long side), then uploaded. */
export async function pickAndUpload(onProgress: (p: number) => void, multiple = false): Promise<string[]> {
  const ImagePicker = await import('expo-image-picker');
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: multiple, selectionLimit: multiple ? 6 : 1, quality: 1 });
  if (result.canceled || !result.assets?.length) return [];
  const { manipulateAsync, SaveFormat } = await import('expo-image-manipulator');
  const out: string[] = [];
  for (const asset of result.assets) {
    const long = Math.max(asset.width ?? 0, asset.height ?? 0);
    const resize = long > 2048 ? ((asset.width ?? 0) >= (asset.height ?? 0) ? { width: 2048 } : { height: 2048 }) : null;
    const small = await manipulateAsync(asset.uri, resize ? [{ resize }] : [], { compress: 0.82, format: SaveFormat.JPEG });
    const done = await uploadFile('TRIP_IMAGE', { uri: small.uri, type: 'image/jpeg', name: 'photo.jpg', size: asset.fileSize ?? 0 }, onProgress);
    out.push(done.url);
  }
  return out;
}

/**
 * The hosting builder: one canvas for activities, events and trips, the same
 * as the website's. Every change is kept on the phone at once and saved to
 * the account a moment later, so nothing is lost when the app closes.
 */
/** How long the green "Published" button stays: it is the first beat of the finish screen, which follows straight on. */
export const PUBLISHED_PAUSE_MS = 350;

export function BuilderScreen({ kind, draftId: startDraft, resumeLocal }: { kind?: string; draftId?: string; resumeLocal?: boolean }) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const qc = useQueryClient();
  const { user } = useSession();
  const config = useHostConfig();
  const drafts = useHostDrafts();
  const countries = useHostCountries();

  const [f, setF] = useState<Form>(EMPTY);
  const [draftId, setDraftId] = useState<string | null>(startDraft ?? null);
  const [ready, setReady] = useState(false);
  const [saved, setSaved] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [sheet, setSheet] = useState<SheetId | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  // The server confirmed a live listing: the Publish button shows the green tick before the done screen.
  const [confirmed, setConfirmed] = useState(false);
  const [published, setPublished] = useState<Published | null>(null);
  // Everything that is not needed to publish waits behind one button.
  const [more, setMore] = useState(false);
  const [upload, setUpload] = useState<{ target: 'cover' | 'gallery'; progress: number } | null>(null);

  const dirty = useRef(false);
  const fRef = useRef(f);
  fRef.current = f;
  const draftRef = useRef(draftId);
  draftRef.current = draftId;
  const saving = useRef<Promise<unknown> | null>(null);
  const descRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const titleRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const options = config.data?.options ?? [];
  const option: ConfigOption | null = useMemo(() => options.find((o) => o.key === f.optionKey) ?? null, [options, f.optionKey]);
  const isTrip = option?.destination === 'TRAVEL';
  const isEvent = option?.destination === 'EVENT';
  const country = countries.data?.find((c) => c.id === f.countryId);
  const cities = useCities(country?.slug);
  const city = cities.data?.find((c) => c.id === f.cityId);
  const zone = city?.timezone || country?.timezone || 'UTC';

  const say = useCallback((text: string, bad = false) => {
    setToast({ text, bad });
    setTimeout(() => setToast((cur) => (cur?.text === text ? null : cur)), 3200);
  }, []);
  const set = useCallback(<K extends keyof Form>(key: K, value: Form[K]) => {
    dirty.current = true;
    setF((cur) => ({ ...cur, [key]: value }));
  }, []);
  const patch = useCallback((next: Partial<Form>) => {
    dirty.current = true;
    setF((cur) => ({ ...cur, ...next }));
  }, []);

  /* ------------------------------ Starting point ------------------------------ */
  useEffect(() => {
    if (ready || !config.data) return;
    if (startDraft) {
      const fromList = drafts.data?.find((d) => d.id === startDraft);
      const apply = (d: { id: string; updatedAt: string } & Parameters<typeof formFromDraft>[0]) => {
        const local = readLocalCopy();
        const newer = local && local.draftId === d.id && local.savedAt > new Date(d.updatedAt).getTime();
        setF(newer ? { ...EMPTY, ...local.f, acceptedRules: false } : formFromDraft(d));
        dirty.current = !!newer;
        setSaved(newer ? 'idle' : 'saved');
        setReady(true);
      };
      if (fromList) apply(fromList);
      else if (!drafts.isLoading) {
        client
          .get<Parameters<typeof formFromDraft>[0]>(`/host/builder/drafts/${encodeURIComponent(startDraft)}`)
          .then(apply)
          .catch(() => {
            say(tr('host.draftMissing'), true);
            setDraftId(null);
            setReady(true);
          });
      }
      return;
    }
    const local = resumeLocal ? readLocalCopy() : null;
    if (local?.f.optionKey) {
      setF({ ...EMPTY, ...local.f, acceptedRules: false });
      dirty.current = true;
      setReady(true);
      return;
    }
    const opt = kind ? config.data.options.find((o) => o.key === kind) : undefined;
    if (opt) {
      // Nothing is saved until the member types or changes something.
      setF(chooseKind(EMPTY, opt, config.data.options));
      dirty.current = false;
    }
    setReady(true);
  }, [ready, config.data, drafts.data, drafts.isLoading, startDraft, kind, resumeLocal, say, tr]);

  // Default country: the member's own when known.
  useEffect(() => {
    if (!ready || f.countryId || !countries.data?.length) return;
    const mine = user?.country ? countries.data.find((c) => c.name === user.country || c.code === user.country) : null;
    if (mine) setF((cur) => ({ ...cur, countryId: mine.id, currency: mine.currency || cur.currency }));
  }, [ready, countries.data, user?.country, f.countryId]);

  // The team's visibility setting for this kind keeps the join choice within it.
  useEffect(() => {
    if (!option || option.destination === 'TRAVEL') return;
    if (option.visibility === 'PRIVATE' && f.joinMode !== 'INVITE') set('joinMode', 'INVITE');
    else if (option.visibility === 'PUBLIC' && f.joinMode === 'INVITE') set('joinMode', 'OPEN');
    // Repair 5 (J-7): events register instantly; a draft saved earlier with approval moves to Anyone.
    else if (option.destination === 'EVENT' && f.joinMode === 'APPROVAL') set('joinMode', 'OPEN');
  }, [option, f.joinMode, set]);

  /* --------------------------------- Saving --------------------------------- */
  const persist = useCallback(async () => {
    if (saving.current) await saving.current;
    const cur = fRef.current;
    if (!cur.optionKey || !dirty.current) return;
    const opt = config.data?.options.find((o) => o.key === cur.optionKey);
    dirty.current = false;
    setSaved('saving');
    const body = draftBody(cur, opt?.destination ?? 'ACTIVITY');
    const job = (async () => {
      try {
        if (draftRef.current) await updateDraft(draftRef.current, body);
        else {
          const made = await createDraft(body);
          draftRef.current = made.id;
          setDraftId(made.id);
        }
        setSaved('saved');
        writeLocalCopy({ f: fRef.current, draftId: draftRef.current, savedAt: Date.now(), unsaved: dirty.current });
        void qc.invalidateQueries({ queryKey: hostKeys.drafts });
      } catch (error) {
        dirty.current = true;
        setSaved('error');
        return error;
      }
    })();
    saving.current = job;
    const failed = await job;
    saving.current = null;
    return failed;
  }, [config.data, qc]);

  useEffect(() => {
    if (!ready || !f.optionKey || published) return;
    if (dirty.current) writeLocalCopy({ f, draftId, savedAt: Date.now(), unsaved: true });
    if (!dirty.current) return;
    const timer = setTimeout(() => void persist(), 1200);
    return () => clearTimeout(timer);
  }, [f, draftId, published, persist, ready]);

  // Save when the app goes to the background.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') void persist();
    });
    return () => sub.remove();
  }, [persist]);

  /* ------------------------------- Live checks ------------------------------- */
  const decision = useMemo(() => decisionFor(option, config.data?.context, f), [option, config.data?.context, f]);
  const refusal = useMemo(() => paidRefusalFor(option, config.data?.context), [option, config.data?.context]);
  const parts = completion(f, option);
  const partList = (isTrip ? (['basics', 'cover', 'trip', 'where', 'join', 'details'] as const) : (['basics', 'when', 'where', 'join', 'details'] as const)).filter((p) => p !== 'details' || (option?.fields.some((x) => x.required) ?? false));
  const nextGap = firstGap(f, option);
  const doneCount = partList.filter((p) => parts[p] && (p !== 'trip' || f.departures.length > 0)).length;
  const sessions = useMemo(() => sessionPreview(f), [f]);
  const missing = option ? missingDetails(option.fields, f.details) : [];

  const openGap = (sheetId: GapSheet | 'host', text: string) => {
    say(text, true);
    if (sheetId === 'basics') (f.title.trim().length < 4 ? titleRef : descRef).current?.focus();
    else if (sheetId === 'media') void pickCover();
    else setSheet(sheetId as SheetId);
  };

  const startPublish = () => {
    if (decision && !decision.allowed) return say(decision.reason, true);
    const gap = firstGap(f, option);
    if (gap) return openGap(gap.sheet, tr(`host.gaps.${gap.key}`, { field: gap.field ?? '' }));
    setErrors({});
    setSheet('preview');
  };

  const publish = async () => {
    if (busy || !option) return;
    if (!f.acceptedRules) return setErrors({ acceptedRules: tr('host.preview.tickRules') });
    setBusy(true);
    setErrors({});
    try {
      const unsaved = await persist();
      // Without a draft the server cannot tell a second try from a second listing, so with no signal it stops here.
      if (!draftRef.current && unsaved instanceof ApiError && unsaved.isNetwork) return say(tr('host.publishOffline'), true);
      const result = await client.post<Published>('/host/builder/publish', publishBody(f, option, zone, draftRef.current)).catch(async (error) => {
        // The first try arrived and only its answer was lost: the listing is there.
        const there = error instanceof ApiError && error.code === 'already_published' && draftRef.current ? await publishedFrom(draftRef.current).catch(() => null) : null;
        if (!there) throw error;
        return there;
      });
      dirty.current = false;
      writeLocalCopy(null);
      if (!result.review) {
        // Only now, with the server's answer in hand, does the button say "Published".
        setBusy(false);
        setConfirmed(true);
        await new Promise((done) => setTimeout(done, PUBLISHED_PAUSE_MS));
      }
      setSheet(null);
      setPublished(result);
      void qc.invalidateQueries({ queryKey: hostKeys.drafts });
      void qc.invalidateQueries({ queryKey: hostKeys.mine });
      void qc.invalidateQueries({ queryKey: ['explore'] });
    } catch (caught) {
      if (caught instanceof ApiError) {
        const fields = caught.fields ?? {};
        setErrors(fields);
        const [key, message] = Object.entries(fields)[0] ?? ['', caught.message];
        const target = sheetForError(key, isTrip);
        setSheet(null);
        if (target) setTimeout(() => openGap(target, message), 350);
        else say(message || tr('host.publishFailed'), true);
      } else say(tr('host.publishOffline'), true);
    } finally {
      setBusy(false);
    }
  };

  /* --------------------------------- Photos --------------------------------- */
  async function pickCover() {
    try {
      setUpload({ target: 'cover', progress: 0 });
      const [url] = await pickAndUpload((p) => setUpload({ target: 'cover', progress: p }));
      if (url) set('coverImage', url);
    } catch (e) {
      say(errorMessage(e), true);
    } finally {
      setUpload(null);
    }
  }
  async function pickGallery() {
    try {
      setUpload({ target: 'gallery', progress: 0 });
      const urls = await pickAndUpload((p) => setUpload({ target: 'gallery', progress: p }), true);
      if (urls.length) set('gallery', [...fRef.current.gallery, ...urls].slice(0, 12));
    } catch (e) {
      say(errorMessage(e), true);
    } finally {
      setUpload(null);
    }
  }

  const leave = async () => {
    await persist();
    if (router.canGoBack()) router.back();
    else router.replace('/host' as never);
  };

  /* -------------------------------- Screens -------------------------------- */
  if (config.isError && !config.data) {
    return (
      <Shell onBack={() => router.back()} title={tr('host.title')}>
        <Card style={{ margin: t.space[4] }}>
          <Text>{tr('host.loadError')}</Text>
          <Button label={tr('common.retry')} variant="secondary" onPress={() => void config.refetch()} />
        </Card>
      </Shell>
    );
  }
  if (!config.data || !ready) {
    return (
      <Shell onBack={() => router.back()} title={tr('host.title')}>
        <Loader style={{ marginTop: t.space[8] }} color={t.colors.primary} accessibilityLabel={tr('common.loading')} />
      </Shell>
    );
  }
  if (!option) {
    return (
      <Shell onBack={() => router.back()} title={tr('host.title')}>
        <ScrollView refreshControl={pageStretch()} contentContainerStyle={{ padding: t.space[4], gap: t.space[4] }}>
          <Text tone="muted">{tr('host.pickKind')}</Text>
          <KindGrid options={options} onPick={(o) => { setF(chooseKind(fRef.current, o, options)); dirty.current = true; }} />
        </ScrollView>
      </Shell>
    );
  }

  const where = f.mode === 'ONLINE' && !isTrip ? tr('host.where.online') : [f.venue || f.meetingPoint, f.cityName || city?.name, country?.name].filter(Boolean).join(', ');
  if (published) return <DoneView result={published} title={f.title} kind={option.label} when={happensAt(f, option, startIso(f, zone), zone)} where={where} />;
  // A single day says it all in the two boxes; anything longer or repeating gets a line under them.
  const whenMore = !f.startDate
    ? ''
    : f.scheduleType === 'MULTI_DAY' && f.endDate
      ? tr('host.untilDay', { day: niceDate(f.endDate) })
      : f.scheduleType === 'RECURRING' && sessions.length
        ? tr('host.when.sessions', { count: sessions.length })
        : f.scheduleType === 'ONGOING'
          ? tr('host.when.ongoing')
          : '';
  const money = priceMinor(f);
  const joinText = [money ? formatMoney({ amount: money, currency: f.currency } as Money) : tr('host.join.free'), f.capacity ? tr('host.join.placesCount', { count: Number(f.capacity) }) : tr('host.join.noLimit'), tr(`host.join.short.${f.joinMode}`)].join(', ');
  const hostText = f.hostType === 'INDIVIDUAL' ? user?.name ?? tr('host.hostBy.me') : f.displayName || tr(`host.hostBy.short.${f.hostType}`);
  const savedText = saved === 'saving' ? tr('host.saving') : saved === 'saved' ? tr('host.saved') : saved === 'error' ? tr('host.savedPhone') : '';
  const photoWords = isTrip ? tr('host.addCoverRequired') : tr('host.photoOptional');
  const pickKind = (o: ConfigOption) => {
    if (o.key === f.optionKey) return;
    setF(chooseKind(fRef.current, o, options));
    dirty.current = true;
  };
  const needed = option.fields.filter((x) => x.required);
  const fieldRow = (fd: ConfigOption['fields'][number]) => {
    const value = fieldSummary(fd, f.details[fd.key]);
    const icon: IconName = fd.type === 'list' ? 'list-filter' : fd.type === 'number' ? 'sliders-horizontal' : fd.type === 'toggle' ? 'circle-check' : fd.type === 'chips' || fd.type === 'select' ? 'layout-grid' : 'square-pen';
    return <Row key={fd.key} icon={icon} label={fd.label} value={value} done={!!value} required={fd.required} onPress={() => setSheet(`field:${fd.key}`)} testID={`host-row-field-${fd.key}`} />;
  };
  const input = { borderRadius: 14, borderWidth: 1, borderColor: t.colors.borderStrong, backgroundColor: t.colors.surface, paddingHorizontal: 14, paddingVertical: 14, fontFamily: t.fonts.body, fontSize: 16, lineHeight: 22, color: t.colors.text } as const;
  const fieldSheet = sheet?.startsWith('field:') ? option.fields.find((x) => `field:${x.key}` === sheet) ?? null : null;

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: t.colors.background }} testID="host-builder">
      <OfflineBanner />
      <ScreenHeader variant="compact" title={tr('host.newKind', { kind: option.label.toLowerCase() })} back={() => void leave()} actions={<Text variant="caption" tone={saved === 'error' ? 'danger' : 'muted'} testID="host-saved">{savedText}</Text>} />

      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView refreshControl={pageStretch()} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: t.space[4], paddingTop: t.space[1], paddingBottom: 190, gap: t.space[4] }}>
          {/* Photo */}
          <Pressable onPress={() => void pickCover()} accessibilityRole="button" accessibilityLabel={f.coverImage ? tr('host.changeCover') : photoWords} testID="host-cover" style={[{ borderRadius: 16, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }, f.coverImage ? { aspectRatio: 16 / 9, backgroundColor: t.colors.header } : { minHeight: 112, borderWidth: 1.5, borderStyle: 'dashed', borderColor: t.colors.borderStrong }]}>
            {f.coverImage ? <Image source={{ uri: f.coverImage }} style={{ position: 'absolute', inset: 0 }} contentFit="cover" transition={200} accessibilityIgnoresInvertColors /> : null}
            {upload?.target === 'cover' ? (
              <View style={{ alignItems: 'center', gap: 6, padding: 12, borderRadius: 14, backgroundColor: t.colors.scrim }}>
                <Loader color={t.colors.onImage} />
                <Text weight="bold" tabular style={{ color: t.colors.onImage }}>{`${Math.round(upload.progress * 100)}%`}</Text>
              </View>
            ) : f.coverImage ? (
              <View style={{ position: 'absolute', right: 10, bottom: 10, flexDirection: 'row', gap: 6, alignItems: 'center', paddingHorizontal: 12, minHeight: 36, borderRadius: 999, backgroundColor: t.colors.scrim }}>
                <Icon name="camera" size={16} color={t.colors.onImage} />
                <Text variant="caption" weight="semibold" style={{ color: t.colors.onImage }}>{tr('host.changeCover')}</Text>
              </View>
            ) : (
              <View style={{ alignItems: 'center', gap: 8, padding: t.space[3] }}>
                <Icon name="image" size={26} color={t.colors.textMuted} />
                <Text weight="semibold" tone="muted" center>{photoWords}</Text>
              </View>
            )}
          </Pressable>

          {/* Name */}
          <View style={{ gap: 6 }}>
            <Text weight="semibold">{tr('host.name')}</Text>
            <TextInput
              ref={titleRef}
              value={f.title}
              onChangeText={(v) => set('title', v)}
              placeholder={tr('host.titlePlaceholder', { kind: option.label.toLowerCase() })}
              placeholderTextColor={t.colors.textMuted}
              maxLength={160}
              multiline
              accessibilityLabel={tr('host.name')}
              testID="host-title"
              style={[input, { fontWeight: '600', minHeight: 52 }]}
            />
            {errors.title ? <Text tone="danger" variant="caption" weight="semibold">{errors.title}</Text> : null}
          </View>

          {/* Type */}
          <View style={{ gap: 6 }}>
            <Text weight="semibold">{tr('host.type')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {siblings(options, option).map((o) => <Pill key={o.key} label={o.label} on={o.key === option.key} onPress={() => pickKind(o)} testID={`host-type-${o.key}`} />)}
              <Pressable onPress={() => { tap(); setSheet('kind'); }} accessibilityRole="button" accessibilityLabel={tr('host.changeKind')} testID="host-kind-chip" style={({ pressed }) => ({ minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: t.colors.border, opacity: pressed ? 0.8 : 1 })}>
                <Text variant="label" weight="semibold">{tr('host.otherTypes')}</Text>
                <Icon name="chevron-down" size={16} />
              </Pressable>
            </View>
          </View>

          {/* When */}
          {isTrip ? (
            <Box label={tr('host.rows.trip')} icon="calendar" value={f.departures.map((d) => niceDate(d.startDate)).join(', ')} empty={tr('host.chooseDates')} onPress={() => setSheet('trip')} testID="host-row-trip" />
          ) : (
            <View style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', gap: t.space[3] }}>
                <Box label={tr('host.date')} icon="calendar" value={f.startDate ? niceDate(f.startDate) : ''} empty={tr('host.chooseDay')} error={errors['schedule.startsAt']} onPress={() => setSheet('when')} testID="host-row-when" />
                <Box label={tr('host.time')} icon="clock" value={f.startDate ? f.startTime : ''} empty={tr('host.chooseTime')} onPress={() => setSheet('when')} testID="host-row-time" />
              </View>
              {whenMore ? <Text variant="caption" tone="muted" testID="host-when-more">{whenMore}</Text> : null}
            </View>
          )}

          {/* Place */}
          <Box label={tr('host.place')} icon="map-pin" value={parts.where ? where : ''} empty={where || tr('host.choosePlace')} error={errors['location.countryId']} onPress={() => setSheet('where')} testID="host-row-where" />

          {/* A trip always has a price, so it is not left behind "More options". */}
          {isTrip ? <Box label={tr('host.rows.join')} icon="wallet" value={parts.join ? joinText : ''} empty={tr('host.addPrice')} onPress={() => setSheet('join')} testID="host-row-join" /> : null}

          {/* Description */}
          <View style={{ gap: 6 }}>
            <Text weight="semibold">{tr('host.descriptionLabel')}</Text>
            <TextInput
              ref={descRef}
              value={f.description}
              onChangeText={(v) => set('description', v)}
              placeholder={tr('host.descriptionPlaceholder')}
              placeholderTextColor={t.colors.textMuted}
              maxLength={8000}
              multiline
              accessibilityLabel={tr('host.descriptionLabel')}
              testID="host-description"
              style={[input, { minHeight: 96, textAlignVertical: 'top' }]}
            />
            {errors.description ? <Text tone="danger" variant="caption" weight="semibold">{errors.description}</Text> : null}
          </View>

          {/* What this kind cannot be published without */}
          {needed.length ? (
            <View style={{ gap: 6 }}>
              <Text weight="semibold">{tr('host.forThis', { kind: option.label.toLowerCase() })}</Text>
              <RowCard>{needed.map(fieldRow)}</RowCard>
            </View>
          ) : null}

          {/* Everything else, one tap away */}
          <View style={{ gap: t.space[4] }}>
            <Pressable
              onPress={() => { tap(); setMore((v) => !v); }}
              accessibilityRole="button"
              accessibilityState={{ expanded: more }}
              accessibilityLabel={tr('host.rows.more')}
              testID="host-more-toggle"
              style={({ pressed }) => ({ minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingHorizontal: t.space[4], paddingVertical: 8, borderRadius: 14, borderWidth: 1.5, borderStyle: 'dashed', borderColor: t.colors.borderStrong, opacity: pressed ? 0.8 : 1 })}
            >
              <Icon name="sliders-horizontal" size={20} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text weight="semibold">{tr('host.rows.more')}</Text>
                {more ? null : <Text variant="caption" tone="muted" numberOfLines={1}>{isTrip ? hostText : joinText}</Text>}
              </View>
              <Icon name={more ? 'chevron-up' : 'chevron-down'} size={20} color={t.colors.textMuted} />
            </Pressable>
            {more ? (
              <Animated.View entering={FadeIn.duration(180).reduceMotion(ReduceMotion.System)} testID="host-more" style={{ gap: t.space[4] }}>
                <RowCard>
                  {isTrip ? null : <Row key="join" icon="users" label={tr('host.rows.join')} value={joinText} done={parts.join && (f.paid || f.capacity !== '' || f.joinMode !== 'OPEN')} onPress={() => setSheet('join')} testID="host-row-join" />}
                  <Row key="host" icon="user" label={tr('host.rows.host')} value={[hostText, f.coHosts.length ? tr('host.hostBy.coHostCount', { count: f.coHosts.length }) : ''].filter(Boolean).join(', ')} onPress={() => setSheet('host')} testID="host-row-host" />
                  {option.fields.filter((x) => !x.required).map(fieldRow)}
                  <Row key="more" icon="settings" label={tr('host.moreRow')} value={[f.requirements ? tr('host.more.requirements') : '', f.tags.length ? f.tags.map((x) => `#${x}`).join(' ') : '', f.chatEnabled ? tr('host.more.chatOn') : ''].filter(Boolean).join(', ')} onPress={() => setSheet('more')} testID="host-row-more" />
                </RowCard>
                <View style={{ gap: t.space[2] }}>
                  <Text weight="semibold">{tr('host.photos')}</Text>
                  <GalleryStrip urls={f.gallery} busy={upload?.target === 'gallery'} onAdd={() => void pickGallery()} onRemove={(u) => set('gallery', f.gallery.filter((x) => x !== u))} />
                </View>
              </Animated.View>
            ) : null}
          </View>

          {/* What will happen when they publish */}
          {decision ? (
            <Animated.View layout={LinearTransition.duration(180).reduceMotion(ReduceMotion.System)} testID="host-decision" style={{ flexDirection: 'row', gap: 10, padding: t.space[3], borderRadius: 14, backgroundColor: !decision.allowed ? t.colors.dangerSurface : t.colors.surfaceRaised }}>
              <Icon name={!decision.allowed ? 'lock' : decision.review ? 'clock' : 'globe'} size={18} color={!decision.allowed ? t.colors.danger : t.colors.text} />
              <Text variant="caption" style={{ flex: 1 }} tone={!decision.allowed ? 'danger' : 'default'}>
                {!decision.allowed ? decision.reason : decision.review ? decision.why ?? tr('host.reviewed') : tr('host.liveNow', { where: tr(`host.where.dest.${option.destination}`) })}
              </Text>
            </Animated.View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Progress, what comes next (so the end is always in sight) and the way on */}
      <FootBar>
        <View style={{ flex: 1, gap: 10 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Text variant="caption" weight="bold" testID="host-progress">{tr('host.progress', { done: doneCount, total: partList.length })}</Text>
            <Text variant="caption" tone="muted" numberOfLines={1} testID="host-next" style={{ flex: 1 }}>
              {nextGap ? tr('host.nextStep', { step: tr(`host.gaps.${nextGap.key}`, { field: nextGap.field ?? '' }) }) : tr('host.allReady')}
            </Text>
          </View>
          <View aria-hidden style={{ height: 4, borderRadius: 2, backgroundColor: t.colors.surfaceRaised, overflow: 'hidden' }}>
            <Animated.View layout={LinearTransition.duration(240).reduceMotion(ReduceMotion.System)} style={{ width: `${Math.round((doneCount / Math.max(1, partList.length)) * 100)}%`, height: '100%', borderRadius: 2, backgroundColor: t.colors.text }} />
          </View>
          <Button label={tr('host.preview.button')} onPress={startPublish} testID="host-preview" />
        </View>
      </FootBar>

      {toast ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: t.space[4], right: t.space[4], bottom: 150, padding: t.space[3], borderRadius: 12, backgroundColor: toast.bad ? t.colors.danger : t.colors.surfaceInverse }} testID="host-toast">
          <Text weight="semibold" style={{ color: toast.bad ? t.colors.onStatus : t.colors.background }} accessibilityLiveRegion="polite">{toast.text}</Text>
        </View>
      ) : null}

      <KindSheet visible={sheet === 'kind'} options={options} current={f.optionKey} onClose={() => setSheet(null)} onPick={(o) => { pickKind(o); setSheet(null); }} />
      <WhenSheet visible={sheet === 'when'} f={f} set={set} patch={patch} errors={errors} onClose={() => setSheet(null)} isEvent={isEvent} zone={zone} sessions={sessions} />
      <WhereSheet visible={sheet === 'where'} f={f} set={set} patch={patch} errors={errors} onClose={() => setSheet(null)} isTrip={isTrip} kind={option?.destination ?? 'ACTIVITY'} countries={countries.data ?? []} cities={cities.data ?? []} country={country} />
      <JoinSheet visible={sheet === 'join'} f={f} set={set} patch={patch} errors={errors} onClose={() => setSheet(null)} isTrip={isTrip} option={option} paidRefusal={refusal} reviewed={!!decision?.allowed && decision.review} />
      <HostSheet visible={sheet === 'host'} f={f} set={set} patch={patch} errors={errors} onClose={() => setSheet(null)} isTrip={isTrip} />
      <MoreSheet visible={sheet === 'more'} f={f} set={set} patch={patch} errors={errors} onClose={() => setSheet(null)} isTrip={isTrip} />
      {isTrip ? <TripSheet visible={sheet === 'trip'} f={f} set={set} patch={patch} errors={errors} onClose={() => setSheet(null)} config={config.data} /> : null}
      <FieldSheet visible={!!fieldSheet} field={fieldSheet} value={fieldSheet ? f.details[fieldSheet.key] : undefined} missing={!!fieldSheet && missing.some((m) => m.key === fieldSheet.key)} onChange={(v) => fieldSheet && set('details', { ...fRef.current.details, [fieldSheet.key]: v })} onClose={() => setSheet(null)} />
      <PreviewSheet visible={sheet === 'preview'} f={f} option={option} where={where} whenIso={startIso(f, zone)} zone={zone} sessions={sessions.length} host={hostText} joinText={joinText} decision={decision} busy={busy} done={confirmed} error={errors.acceptedRules} onRules={(v) => set('acceptedRules', v)} onPublish={() => void publish()} onClose={() => setSheet(null)} />
    </SafeAreaView>
  );
}

/** Rows in one rounded card, a hairline between them. */
function RowCard({ children }: { children: React.ReactNode }) {
  const t = useTheme();
  const rows = Children.toArray(children);
  return (
    <View style={{ borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: t.colors.border }}>
      {rows.map((row, i) => <View key={i} style={i ? { borderTopWidth: 1, borderTopColor: t.colors.border } : undefined}>{row}</View>)}
    </View>
  );
}

function Shell({ children, onBack, title }: { children: React.ReactNode; onBack: () => void; title: string }) {
  const t = useTheme();
  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.colors.background }}>
      <OfflineBanner />
      <ScreenHeader variant="compact" title={title} back={onBack} />
      {children}
    </SafeAreaView>
  );
}

/** One essential on the page: its name above, what is chosen inside a box that opens its sheet. */
function Box({ label, value, empty, icon, onPress, error, testID }: { label: string; value: string; /** Shown while nothing is chosen. */ empty: string; icon: IconName; onPress: () => void; error?: string; testID: string }) {
  const t = useTheme();
  return (
    <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
      <Text weight="semibold">{label}</Text>
      <PressableScale onPress={() => { tap(); onPress(); }} accessibilityRole="button" accessibilityLabel={`${label}: ${value || empty}`} testID={testID} style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 14, borderWidth: 1, borderColor: error ? t.colors.danger : t.colors.borderStrong, backgroundColor: t.colors.surface }}>
        <Icon name={icon} size={20} color={value ? t.colors.text : t.colors.textMuted} />
        <Text tone={value ? 'default' : 'muted'} numberOfLines={2} style={{ flex: 1 }}>{value || empty}</Text>
      </PressableScale>
      {error ? <Text tone="danger" variant="caption" weight="semibold">{error}</Text> : null}
    </View>
  );
}

/* --------------------------------- Preview --------------------------------- */

/** When it happens, in words, for the preview and the finish screen. */
function happensAt(f: Form, option: ConfigOption | null | undefined, whenIso: string, zone: string): string {
  try {
    if (option?.destination === 'TRAVEL') return f.departures.map((d) => `${niceDate(d.startDate)} → ${niceDate(d.endDate)}`).join(' · ');
    return whenIso ? new Date(whenIso).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: zone }) : '';
  } catch {
    return f.startDate;
  }
}

function PreviewSheet({ visible, f, option, where, whenIso, zone, sessions, host, joinText, decision, busy, done = false, error, onRules, onPublish, onClose }: {
  visible: boolean; f: Form; option: ConfigOption; where: string; whenIso: string; zone: string; sessions: number; host: string; joinText: string;
  decision: ReturnType<typeof decisionFor>; busy: boolean; done?: boolean; error?: string; onRules: (v: boolean) => void; onPublish: () => void; onClose: () => void;
}) {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const isTrip = option.destination === 'TRAVEL';
  const when = happensAt(f, option, whenIso, zone);
  const review = !!decision?.allowed && decision.review;
  const privateListing = f.joinMode === 'INVITE';
  return (
    <Sheet
      visible={visible}
      title={tr('host.preview.title')}
      onClose={onClose}
      testID="host-preview-sheet"
      footer={<Button label={done ? tr('host.preview.published') : busy ? tr('host.preview.publishing') : review ? tr('host.preview.submit') : tr('host.preview.publish')} loading={busy && !done} success={done} onPress={onPublish} testID="host-publish" />}
    >
      <View style={{ borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface }}>
        <View style={{ aspectRatio: 16 / 9, backgroundColor: t.colors.header, alignItems: 'center', justifyContent: 'center' }}>
          {f.coverImage ? <Image source={{ uri: f.coverImage }} style={{ position: 'absolute', inset: 0 }} contentFit="cover" accessibilityIgnoresInvertColors /> : <Icon name={kindIcon(option)} size={44} color={t.colors.onHeader} />}
        </View>
        <View style={{ padding: t.space[4], gap: t.space[2] }}>
          <Text variant="caption" weight="bold" style={{ color: t.colors.highlightText ?? t.colors.textMuted, }}>{option.label}{option.adultsOnly ? ', 18+' : ''}</Text>
          <Text variant="title">{f.title || tr('host.untitled')}</Text>
          <View style={{ gap: 6, marginTop: 4 }}>
            {when ? <Line icon="calendar" text={`${when}${sessions > 1 ? ` · ${tr('host.when.sessions', { count: sessions })}` : ''}`} /> : null}
            {where ? <Line icon="map-pin" text={where} /> : null}
            <Line icon="users" text={joinText} />
            <Line icon="user" text={tr('host.preview.hostedBy', { name: host })} />
          </View>
          <Text tone="muted" numberOfLines={6} style={{ marginTop: 6 }}>{f.description}</Text>
        </View>
      </View>

      <View style={{ gap: 6, padding: t.space[4], borderRadius: 16, backgroundColor: t.colors.surfaceRaised }}>
        <Text weight="semibold">{tr('host.preview.whereTitle')}</Text>
        <Text variant="caption" tone="muted" testID="host-preview-where">
          {privateListing ? tr('host.preview.private') : review ? tr('host.preview.review', { where: tr(`host.where.dest.${option.destination}`) }) : tr('host.preview.live', { where: tr(`host.where.dest.${option.destination}`) })}
        </Text>
        {review && decision?.allowed && decision.why ? <Text variant="caption" tone="muted">{decision.why}</Text> : null}
      </View>

      <ToggleRow label={tr('host.preview.rules')} hint={tr('host.preview.rulesHint')} value={f.acceptedRules} onChange={onRules} testID="host-rules" />
      {error ? <Text tone="danger" weight="semibold" variant="caption">{error}</Text> : null}
    </Sheet>
  );
}

function Line({ icon, text }: { icon: IconName; text: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
      <Icon name={icon} size={16} color={t.colors.textMuted} style={{ marginTop: 2 }} />
      <Text style={{ flex: 1 }}>{text}</Text>
    </View>
  );
}

/* ---------------------------------- Done ---------------------------------- */

/** The server has answered: live now (a tick), or with the team for review (a clock, not a success yet). */
function DoneView({ result, title, kind, when, where }: { result: Published; title: string; kind: string; when: string; where: string }) {
  const { t: tr } = useTranslation();
  const live = !result.review;
  const path = result.type === 'TRAVEL' ? `/travel/${result.slug}` : result.type === 'EVENT' ? `/events/${result.slug}` : `/activities/${result.slug}`;
  // "What you host" lists activities and events; a trip is not there, so it is not promised.
  const listed = result.type !== 'TRAVEL';
  const mine = { label: tr('host.finish.mine'), onPress: () => router.replace('/host' as never), testID: 'host-done-mine' };
  const explore = { label: tr('host.finish.explore'), onPress: () => router.replace('/' as never), testID: 'host-done-explore' };
  return (
    <Finish
      testID="host-done"
      outcome={live ? 'done' : 'waiting'}
      title={live ? (result.visibility === 'PRIVATE' ? tr('host.finish.private') : tr('host.finish.live')) : tr('host.finish.review')}
      body={[result.message, result.why].filter(Boolean).join(' ')}
      facts={[
        { label: kind, value: title },
        { label: tr('host.rows.when'), value: when },
        { label: tr('host.rows.where'), value: where },
      ].filter((x) => x.value)}
      primary={live ? { label: tr('host.finish.open'), onPress: () => router.replace(path as never), testID: 'host-done-open' } : listed ? mine : explore}
      others={live && listed ? [mine, explore] : live || listed ? [explore] : []}
    />
  );
}
