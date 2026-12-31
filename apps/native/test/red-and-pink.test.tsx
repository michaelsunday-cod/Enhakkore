/* Pink for a heart that is on, red for what declines, cancels, leaves, deletes, blocks or reports. */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import fs from 'fs';
import path from 'path';
import { Alert, StyleSheet } from 'react-native';
import { initI18n } from '@/core/i18n';
import { askFirst, Button, buildTheme, ConfirmProvider, FavouriteButton, ThemeProvider, useConfirm } from '@/ui';
import { HeroButton, QuickTiles } from '@/ui/DetailPage';

beforeAll(() => initI18n('en'));
const show = (ui: React.ReactElement, mode: 'light' | 'dark' = 'dark') => render(<ThemeProvider fixed={{ id: 'monochrome', mode }}><ConfirmProvider>{ui}</ConfirmProvider></ThemeProvider>);
const colours = () => JSON.stringify(screen.toJSON());
const ink = (words: string) => StyleSheet.flatten(screen.getByText(words).props.style).color;

describe('hearts', () => {
  it.each(['light', 'dark'] as const)('a saved heart is pink on cards, tiles and photos (%s)', async (mode) => {
    const c = buildTheme('monochrome', mode).colors;
    const tile = (on: boolean) => <QuickTiles items={[{ key: 'save', icon: 'heart', label: 'Save', onPress: jest.fn(), on }]} />;
    await show(<FavouriteButton saved label="Save" onToggle={jest.fn()} />, mode);
    expect(colours()).toContain(c.like);
    await screen.rerender(<ThemeProvider fixed={{ id: 'monochrome', mode }}>{tile(true)}</ThemeProvider>);
    expect(colours()).toContain(c.like);
    await screen.rerender(<ThemeProvider fixed={{ id: 'monochrome', mode }}>{tile(false)}</ThemeProvider>);
    expect(colours()).not.toContain(c.like);
    await screen.rerender(<ThemeProvider fixed={{ id: 'monochrome', mode }}><HeroButton icon="heart" label="Save" on onPress={jest.fn()} /></ThemeProvider>);
    expect(colours()).toContain(c.likeOnImage);
  });
});

describe('questions before something is lost', () => {
  const c = buildTheme('monochrome', 'dark').colors;
  it('are drawn by the app with a red answer, and Cancel stays plain beside it', async () => {
    const native = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const leave = jest.fn();
    await show(<Button label="Going" onPress={() => askFirst('Leave this activity?', undefined, [{ text: 'Cancel', style: 'cancel' }, { text: 'Leave', style: 'destructive', onPress: leave }])} />);
    await fireEvent.press(screen.getByText('Going'));
    expect(await screen.findByText('Leave this activity?')).toBeTruthy();
    expect(native).not.toHaveBeenCalled();
    expect(colours()).toContain(`"backgroundColor":"${c.danger}"`);
    expect(ink('Cancel')).toBe(c.text);
    await fireEvent.press(screen.getByTestId('ask-cancel'));
    expect(leave).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('Going'));
    await fireEvent.press(await screen.findByTestId('ask-0'));
    expect(leave).toHaveBeenCalledTimes(1);
    native.mockRestore();
  });

  it('a question that loses nothing has Cancel in red words', async () => {
    function Ask() {
      const confirm = useConfirm();
      return <Button label="Ask" onPress={() => void confirm({ title: 'Send it?', confirmLabel: 'Send' })} />;
    }
    await show(<Ask />);
    await fireEvent.press(screen.getByText('Ask'));
    await screen.findByText('Send it?');
    expect(ink('Cancel')).toBe(c.danger);
    await act(async () => undefined);
  });
});

/** Every button in the app whose words end or refuse something. */
it('no button that declines, cancels, leaves, removes, blocks or reports is drawn as an ordinary one', () => {
  const root = path.resolve(__dirname, '..', 'src', 'features');
  const files = fs.readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx'));
  const plain: string[] = [];
  for (const f of files) {
    for (const line of fs.readFileSync(path.join(root, f), 'utf8').split('\n')) {
      if (!/<(Button|Pill)\b[^>]*label=\{t?r?\('[\w.]*\.(decline|cancel|leave|withdraw|block|report|removePassword|cancelDate)'\)\}/.test(line)) continue;
      // Reporting a match score is an ordinary step in a game, not a complaint.
      if (line.includes("'gaming.match.report'")) continue;
      if (!/variant="danger|<Pill danger/.test(line)) plain.push(`${f}: ${line.trim().slice(0, 110)}`);
    }
  }
  expect(plain).toEqual([]);
});

describe('green is only for saying yes', () => {
  const src = path.join(__dirname, '..', 'src', 'features');
  const read = (file: string) => fs.readFileSync(path.join(src, file), 'utf8');
  /** The whole tag a label sits in, so its colour can be read. */
  const tagsWith = (code: string, key: string) => (code.match(/<(?:Button|IconButton|Pill)\b(?:[^<>]|=>)*?\/>/g) ?? []).filter((tag) => tag.includes(key));

  it.each([
    ['chats/ThreadScreen.tsx', "'chats.accept'"],
    ['chats/InboxScreen.tsx', "'chats.accept'"],
    ['communities/ManageCommunityScreen.tsx', "'manage.accept'"],
    ['studyGroups/ManageStudyGroupScreen.tsx', "'manage.accept'"],
    ['members/FriendsScreen.tsx', "'friends.accept'"],
    ['members/MemberScreen.tsx', "'member.acceptFriend'"],
    ['gaming/InviteScreen.tsx', "'gamingInvite.accept'"],
    ['gaming/MatchScreens.tsx', "'gaming.group.accept'"],
    ['gaming/MatchScreens.tsx', "'gaming.match.confirm'"],
    ['gaming/GuildScreens.tsx', "'gaming.group.accept'"],
    ['gaming/GuildScreens.tsx', "'gaming.group.acceptInvite'"],
    ['happenings/Sessions.tsx', "'listing.sessions.going'"],
    ['happenings/ActivityScreen.tsx', "'happening.going'"],
    ['communities/CommunityScreen.tsx', "'community.joined'"],
  ])('%s: %s is green', (file, key) => {
    const tags = tagsWith(read(file), key);
    expect(tags.length).toBeGreaterThan(0);
    for (const tag of tags) expect(tag).toMatch(/variant="success"|'success' : 'primary'|<Pill yes /);
  });

  it.each([
    ['happenings/ActivityScreen.tsx', "'happening.join'"],
    ['account/EmailConfirmSheet.tsx', "'verifyEmail.confirm'"],
    ['voting/CampaignScreen.tsx', "'voting.confirm'"],
    ['chats/PhotoSheet.tsx', 'chat-photo-send'],
  ])('%s: %s stays neutral', (file, key) => {
    for (const tag of tagsWith(read(file), key)) expect(tag).not.toContain('success"');
  });

  it.each(['light', 'dark'] as const)('and it really is green on the screen (%s)', async (mode) => {
    const c = buildTheme('monochrome', mode).colors;
    await show(<><Button label="Accept" variant="success" onPress={jest.fn()} /><Button label="Join" onPress={jest.fn()} /></>, mode);
    expect(colours()).toContain(`"backgroundColor":"${c.success}"`);
    expect(ink('Accept')).toBe(c.onStatus);
    expect(ink('Join')).toBe(c.onGold);
  });
});
