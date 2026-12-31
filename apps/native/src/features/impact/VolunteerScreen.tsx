import { ApiError } from '@enhakkore/api-client';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { api } from '@/core/api';
import { openLink } from '@/core/links';
import { useSession } from '@/core/session/SessionProvider';
import { BackButton, Button, Chip, Finish, Screen, Text, TextField, useTheme } from '@/ui';
import { BlockTitle } from '../experiences/TabTopBar';
import { tripWhatsApp, useSite } from '../travel/data';

/** Quick picks that write their word into the skills field, which stays free to type in. */
const SKILL_IDEAS = ['teaching', 'firstAid', 'photography', 'cooking', 'driving'] as const;

const wordsOf = (text: string) => text.split(',').map((x) => x.trim()).filter(Boolean);
/** The skills text with one skill added, or taken out when it is already there. */
export function withSkill(text: string, skill: string): string {
  const list = wordsOf(text);
  const same = (x: string) => x.toLowerCase() === skill.toLowerCase();
  return (list.some(same) ? list.filter((x) => !same(x)) : [...list, skill]).join(', ');
}

/**
 * Volunteer with WSC: the same form as the website's Impact page. It sends a
 * VOLUNTEER enquiry to POST /community/enquiries, so the team sees it in the
 * control centre exactly as one sent from the website.
 */
export function VolunteerScreen() {
  const t = useTheme();
  const { t: tr } = useTranslation();
  const { user } = useSession();
  const site = useSite();
  const wa = tripWhatsApp(site.data, null, 'general');
  const [name, setName] = useState(user?.name ?? '');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState(user?.email ?? '');
  const [skills, setSkills] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [sent, setSent] = useState<{ reference: string; message?: string } | null>(null);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/impact'));

  const send = async () => {
    const local: Record<string, string> = {};
    if (name.trim().length < 2) local.name = tr('volunteer.needName');
    if (!phone.trim() && !email.trim()) local.phone = tr('volunteer.needContact');
    if (message.trim().length < 5) local.message = tr('volunteer.needMessage');
    setFields(local);
    setError(null);
    if (Object.keys(local).length) return;
    setSending(true);
    try {
      const result = await api.enquiry({
        type: 'VOLUNTEER',
        subjectType: 'IMPACT',
        subjectTitle: 'Volunteering with WSC',
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        message: message.trim(),
        details: skills.trim() ? { 'Skills (optional)': skills.trim() } : {},
      });
      setSent(result);
    } catch (caught) {
      if (caught instanceof ApiError && !caught.isNetwork) {
        setError(caught.message);
        setFields(caught.fields ?? {});
      } else setError(tr('volunteer.offline'));
    } finally {
      setSending(false);
    }
  };

  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
      <BackButton onPress={back} />
      <Text variant="title" accessibilityRole="header" style={{ flex: 1 }}>{tr('volunteer.title')}</Text>
    </View>
  );

  // Received, not finished: the impact team still has to reply.
  if (sent) {
    return (
      <Finish
        testID="volunteer-done"
        outcome="waiting"
        title={tr('volunteer.sentTitle')}
        body={sent.message ?? tr('volunteer.sentBody')}
        facts={[{ label: tr('listing.register.reference'), value: sent.reference }]}
        primary={{ label: tr('volunteer.done'), onPress: back }}
        others={wa ? [{ label: tr('volunteer.continueWhatsApp'), onPress: () => void openLink(wa, router) }] : []}
      />
    );
  }

  return (
    <Screen keyboard>
      {header}
      <Text tone="muted">{tr('volunteer.intro')}</Text>
      <View style={{ gap: t.space[3], marginTop: t.space[2] }}>
        <BlockTitle>{tr('volunteer.howHelp')}</BlockTitle>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space[2] }}>
          {SKILL_IDEAS.map((key) => {
            const word = tr(`volunteer.skillIdeas.${key}`);
            return <Chip key={key} label={word} selected={wordsOf(skills).some((x) => x.toLowerCase() === word.toLowerCase())} onPress={() => setSkills((text) => withSkill(text, word))} accessibilityRole="checkbox" haptic="light" testID={`volunteer-skill-${key}`} />;
          })}
        </View>
        <TextField label={tr('volunteer.skills')} value={skills} onChangeText={setSkills} placeholder={tr('volunteer.skillsPlaceholder')} />
        <TextField label={tr('volunteer.message')} value={message} onChangeText={setMessage} error={fields.message} placeholder={tr('volunteer.messagePlaceholder')} multiline style={{ minHeight: 110, textAlignVertical: 'top' }} />
      </View>
      <View style={{ gap: t.space[3], marginTop: t.space[2] }}>
        <BlockTitle>{tr('listing.privateTrip.reach')}</BlockTitle>
        <TextField label={tr('volunteer.name')} value={name} onChangeText={setName} error={fields.name} autoComplete="name" textContentType="name" />
        <TextField label={tr('volunteer.phone')} value={phone} onChangeText={setPhone} error={fields.phone} keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" />
        <TextField label={tr('volunteer.email')} value={email} onChangeText={setEmail} error={fields.email} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" />
      </View>
      {error ? <Text style={{ color: t.colors.danger }}>{error}</Text> : null}
      <Button label={tr('volunteer.send')} loading={sending} onPress={() => void send()} testID="volunteer-send" />
      {wa ? <Button label={tr('volunteer.orWhatsApp')} variant="ghost" onPress={() => void openLink(wa, router)} /> : null}
    </Screen>
  );
}
