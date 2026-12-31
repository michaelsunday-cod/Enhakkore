import { pageStretch } from '@/ui/PullRefresh';
import { ApiError } from '@enhakkore/api-client';
import { formatMoney } from '@enhakkore/shared';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '@/core/api';
import { errorMessage } from '@/core/errors';
import { useSession } from '@/core/session/SessionProvider';
import { Button, Card, Finish, Icon, OfflineBanner, Switch, Text, TextField, useTheme } from '@/ui';
import { BackButton } from '@/ui/AccountButton';
import { BlockTitle } from '../experiences/TabTopBar';
import { Stepper } from '../happenings/kit';
import { applyProblem, existingReference, maxTravellers, openDepartures, tierOptions, totals, unitPrice } from './apply';
import { tripDates, useTrip } from './data';
import { Loader } from '@/ui/Loader';
import { lightTap } from '@/ui/motion';

/**
 * Join Trip: choose a date and price, name the travellers, leave a phone
 * number, accept the terms. The places are held at once; the finish screen says so and
 * leads to the booking page to pay and send the receipt, as on the website.
 * `departure` is the date chosen on the trip page, if it can still be joined.
 */
export function TripApplyScreen({ slug, departure: asked }: { slug: string; departure?: string }) {
  const t = useTheme();
  const { t: tr, i18n } = useTranslation();
  const qc = useQueryClient();
  const { user } = useSession();
  const query = useTrip(slug);
  const trip = query.data;
  const locale = i18n.language === 'sw' ? 'sw-TZ' : 'en-GB';
  const open = trip ? openDepartures(trip.departures) : [];

  const [departureId, setDepartureId] = useState<string | null>(null);
  const [tier, setTier] = useState<string | null>(null);
  const [names, setNames] = useState<string[]>([user?.name ?? '']);
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [notes, setNotes] = useState('');
  const [terms, setTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [existing, setExisting] = useState<string | null>(null);
  const [held, setHeld] = useState<{ reference: string; dates: string; travellers: number; total: string } | null>(null);

  const chosenId = departureId ?? open.find((d) => d.id === asked)?.id ?? open[0]?.id ?? '';
  const departure = open.find((d) => d.id === chosenId);
  const cap = maxTravellers(departure);

  const send = async () => {
    if (!trip || !departure) return;
    const problem = applyProblem({ departureId: chosenId, names, phone, acceptedTerms: terms }, departure.seatsLeft);
    if (problem) return setError(tr(problem));
    setBusy(true);
    setError(null);
    setExisting(null);
    try {
      const { reference } = await api.travel.apply({
        departureId: chosenId,
        priceTier: tier,
        contactPhone: phone.trim(),
        notes: notes.trim(),
        travellers: names.map((name) => ({ fullName: name.trim() })),
      });
      await Promise.all([qc.invalidateQueries({ queryKey: ['bookings'] }), qc.invalidateQueries({ queryKey: ['travel'] })]);
      setHeld({ reference, dates: tripDates(departure.startDate, departure.endDate, locale), travellers: names.length, total: money(sum.total) });
    } catch (caught) {
      const field = caught instanceof ApiError && caught.fields ? Object.values(caught.fields)[0] : null;
      setError(field ?? errorMessage(caught));
      if (caught instanceof ApiError && caught.code === 'already_applied') setExisting(existingReference(caught.message));
      // Seats or dates may have changed while the form was open.
      if (caught instanceof ApiError && ['not_enough_seats', 'departure_closed', 'deadline_passed', 'departure_past'].includes(caught.code)) void query.refetch();
      setBusy(false);
    }
  };

  const choice = (key: string, label: string, on: boolean, onPress: () => void) => (
    <Pressable
      key={key}
      onPress={() => {
        if (!on) lightTap();
        onPress();
      }}
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
      style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingHorizontal: t.space[4], paddingVertical: t.space[3], borderRadius: 14, borderWidth: 1, borderColor: on ? t.picked.line : t.colors.border, backgroundColor: on ? t.picked.fill : t.colors.surface }}
    >
      <Text weight={on ? 'bold' : 'regular'} style={{ flex: 1, color: on ? t.picked.ink : t.colors.text }}>{label}</Text>
      {on ? <Icon name="check" size={20} color={t.picked.ink} /> : null}
    </Pressable>
  );
  const step = (title: string, children: ReactNode) => (
    <View style={{ gap: t.space[3], marginTop: t.space[2] }}>
      <BlockTitle>{title}</BlockTitle>
      {children}
    </View>
  );

  const unit = trip ? unitPrice(trip, departure, tier) : { amount: 0, currency: 'TZS' };
  const sum = totals(unit, names.length, trip ?? { currency: unit.currency });
  const money = (amount: number) => formatMoney({ amount, currency: unit.currency });

  // The places are held, but the team still has to check the payment: it waits, never a tick.
  if (held && trip) {
    const booking = `/account/applications/${encodeURIComponent(held.reference)}`;
    return (
      <Finish
        testID="trip-apply-done"
        outcome="waiting"
        title={tr('travel.apply.held')}
        body={tr('travel.apply.next')}
        facts={[
          { label: tr('tabs.travel'), value: trip.title },
          { label: tr('travel.apply.date'), value: held.dates },
          { label: tr('travel.apply.travellers'), value: String(held.travellers) },
          { label: tr('travel.apply.price'), value: held.total },
          { label: tr('listing.register.reference'), value: held.reference },
        ]}
        primary={{ label: tr('bookings.trips.payOrReceipt'), onPress: () => router.replace(booking as never), testID: 'trip-apply-pay' }}
      />
    );
  }

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: t.colors.background }} testID="trip-apply-screen">
      <OfflineBanner />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[2], paddingHorizontal: t.space[3], paddingVertical: t.space[2] }}>
        <BackButton />
        <View style={{ flex: 1 }}>
          <Text variant="title" accessibilityRole="header">{tr('travel.apply.title')}</Text>
          {trip ? <Text variant="caption" tone="muted" numberOfLines={1}>{trip.title}</Text> : null}
        </View>
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView refreshControl={pageStretch()} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: t.space[4], gap: t.space[4], paddingBottom: t.space[8] }}>
          {!trip ? (
            query.isError ? (
              <Card>
                <Text>{errorMessage(query.error)}</Text>
                <Button label={tr('common.retry')} variant="secondary" onPress={() => void query.refetch()} />
              </Card>
            ) : (
              <Loader style={{ marginTop: t.space[6] }} color={t.colors.primary} accessibilityLabel={tr('common.loading')} />
            )
          ) : !open.length ? (
            <Card>
              <Text>{tr('travel.apply.notOpen')}</Text>
            </Card>
          ) : (
            <>
              {step(
                tr('travel.chooseDate'),
                open.map((d) =>
                  choice(d.id, `${tripDates(d.startDate, d.endDate, locale)} · ${tr('travel.apply.placesLeft', { count: d.seatsLeft })}`, d.id === chosenId, () => {
                    setDepartureId(d.id);
                    setNames((list) => list.slice(0, Math.max(1, maxTravellers(d))));
                  }),
                ),
              )}

              {trip.priceTiers.length ? step(
                tr('travel.apply.price'),
                <>
                  {choice('standard', tr('travel.apply.standard', { amount: formatMoney({ amount: departure?.price ?? 0, currency: trip.currency }) }), tier === null, () => setTier(null))}
                  {tierOptions(trip, departure).map((item) => choice(item.label, `${item.label} · ${formatMoney({ amount: item.amount, currency: item.currency })}`, tier === item.label, () => setTier(item.label)))}
                </>,
              ) : null}

              {step(
                tr('travel.apply.who'),
                <>
                  <View testID="apply-travellers" style={{ borderRadius: 14, padding: t.space[4], backgroundColor: t.colors.surfaceRaised }}>
                    <Stepper label={tr('travel.apply.travellers')} value={names.length} min={1} max={Math.max(1, cap)} onChange={(n) => setNames((list) => (n > list.length ? [...list, ''] : list.slice(0, n)))} />
                  </View>
                  {names.map((name, i) => (
                    <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: t.space[2] }}>
                      <View style={{ flex: 1 }}>
                        <TextField label={tr('travel.apply.travellerName', { n: i + 1 })} value={name} onChangeText={(v) => setNames((list) => list.map((x, j) => (j === i ? v : x)))} autoCapitalize="words" maxLength={120} testID={`apply-name-${i}`} />
                      </View>
                      {names.length > 1 ? (
                        <Pressable onPress={() => setNames((list) => list.filter((_, j) => j !== i))} accessibilityRole="button" accessibilityLabel={tr('travel.apply.removeTraveller', { n: i + 1 })} style={{ width: 44, height: 48, alignItems: 'center', justifyContent: 'center' }}>
                          <Icon name="x" size={20} color={t.colors.textMuted} />
                        </Pressable>
                      ) : null}
                    </View>
                  ))}
                  <TextField label={tr('travel.apply.phone')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={30} testID="apply-phone" />
                  <TextField label={tr('travel.apply.notes')} value={notes} onChangeText={setNotes} multiline maxLength={2000} style={{ minHeight: 88, textAlignVertical: 'top' }} />
                </>,
              )}

              <View style={{ marginTop: t.space[2] }}><BlockTitle>{tr('travel.apply.check')}</BlockTitle></View>
              <Card style={{ gap: 4 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: t.space[2] }}>
                  <Text tone="muted">{`${names.length} × ${money(unit.amount)}`}</Text>
                  <Text weight="bold">{money(sum.total)}</Text>
                </View>
                {sum.deposit !== null ? (
                  <>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: t.space[2] }}>
                      <Text tone="muted" style={{ flex: 1 }}>{tr('travel.apply.deposit', { count: names.length })}</Text>
                      <Text weight="semibold">{money(sum.deposit)}</Text>
                    </View>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: t.space[2] }}>
                      <Text tone="muted" style={{ flex: 1 }}>{tr('travel.apply.balance')}</Text>
                      <Text weight="semibold">{money(sum.balance ?? 0)}</Text>
                    </View>
                    <Text variant="caption" tone="muted">{tr('travel.apply.depositNote')}</Text>
                  </>
                ) : null}
                {sum.fullPayment ? <Text variant="caption" tone="muted">{tr('bookings.pay.fullPaymentNote')}</Text> : null}
              </Card>

              <Pressable onPress={() => setTerms((v) => !v)} accessibilityRole="checkbox" accessibilityState={{ checked: terms }} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
                <Switch value={terms} onValueChange={setTerms} accessibilityLabel={tr('travel.apply.terms')} />
                <Text style={{ flex: 1 }}>{tr('travel.apply.terms')}</Text>
              </Pressable>

              {error ? <Text accessibilityLiveRegion="polite" style={{ color: t.colors.danger }}>{error}</Text> : null}
              {existing ? <Button label={tr('travel.apply.openExisting')} variant="secondary" onPress={() => router.replace(`/account/applications/${encodeURIComponent(existing)}` as never)} /> : null}
              <Button label={tr('travel.apply.send')} loading={busy} onPress={() => void send()} testID="apply-send" />
              <Text variant="caption" tone="muted">{tr('travel.apply.next')}</Text>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
