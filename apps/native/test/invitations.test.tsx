import type { PublicUser } from '@enhakkore/shared';
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { api, client } from '@/core/api';
import { openLink, resolveIncoming } from '@/core/links';
import { pushTarget } from '@/core/push/route';
import { tokenStore } from '@/core/session/tokenStore';
import { getStore, memoryStore, setStoreForTests } from '@/core/storage/store';
import { dropInvite, keepInvite, takeInvite } from '@/features/invite/pending';

/** Invitations with the real routes and guards: the card first for everyone, an account only to join. */
jest.mock('@/core/api', () => {
  (globalThis as { fetch: unknown }).fetch = () => Promise.reject(new TypeError('Network request failed'));
  return jest.requireActual('@/core/api');
});
jest.mock('@/ui/BrandIntro', () => {
  const { useEffect } = jest.requireActual('react');
  return { BrandIntro: ({ onDone }: { onDone: () => void }) => { useEffect(() => onDone(), [onDone]); return null; } };
});

const user = { id: 'm1', name: 'New Member', email: 'new@example.com', role: 'TRAVELER', status: 'ACTIVE', avatarUrl: null, country: 'Tanzania', city: null, bio: null, createdAt: '2026-12-14T00:00:00.000Z', organizerId: null, phone: null, headline: null, interests: ['Football', 'Hiking', 'Gaming'], activityPrefs: [], profileVisibility: 'MEMBERS', username: 'newmember', coverImage: null, profileFields: {}, nearbyMode: 'OFF', locale: 'en', notificationPrefs: {}, dateOfBirth: '1995-05-10' } as unknown as PublicUser;
const reply = { activity: { id: 'a1', slug: 'morning-run', title: 'Morning run', status: 'PUBLISHED', recurrence: 'Every Saturday', joinMode: 'INSTANT', meetingPoint: 'Clock Tower' }, approvedCount: 3, viewer: null, host: null };
const PATH = '/invite/activity/morning-run';

jest.setTimeout(30_000);
let get: jest.SpyInstance;
beforeEach(() => {
  setStoreForTests(memoryStore());
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(api.auth, 'renew').mockResolvedValue({ token: 'header.payload.signature' } as never);
  get = jest.spyOn(client, 'get').mockImplementation(async (path: string) => { if (path === '/public/activities/morning-run') return reply as never; throw new TypeError('Network request failed'); });
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

const settle = async () => { for (let i = 0; i < 10; i++) await act(async () => { await jest.advanceTimersByTimeAsync(50); }); };
async function open(member: boolean, initialUrl: string, who = user) {
  if (member) {
    await tokenStore.set('header.payload.signature');
    getStore().set('enhakkore.user', JSON.stringify(who));
    jest.spyOn(api.auth, 'session').mockResolvedValue({ user: { ...who, permissions: [], organiserSections: [], adminRoleName: null, adminScope: 'ALL' } } as never);
  } else await tokenStore.set(null);
  const app = await renderRouter('app', { initialUrl });
  await settle();
  return app;
}

describe('the invitation card', () => {
  it('opens without an account, and offers to create one', async () => {
    const app = await open(false, PATH);
    expect(app.getPathname()).toBe(PATH);
    expect(screen.getByTestId('invite-title')).toHaveTextContent('Morning run');
    expect(screen.queryByTestId('invite-join')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Create an account to join' }));
    await settle();
    expect(app.getPathname()).toBe('/sign-up');
    expect(takeInvite()).toBe(PATH);
  });

  it('a new member is brought back to the invitation once', async () => {
    keepInvite({ kind: 'activity', slug: 'morning-run', code: null });
    const app = await open(true, '/');
    expect(app.getPathname()).toBe(PATH);
    expect(takeInvite()).toBeNull();
  });

  it('account, interests, then the invitation again, with home behind it', async () => {
    keepInvite({ kind: 'activity', slug: 'morning-run', code: null });
    const app = await open(true, '/', { ...user, interests: [] });
    expect(app.getPathname()).toBe('/onboarding');
    await fireEvent.press(screen.getByRole('button', { name: 'Skip for now' }));
    await settle();
    await settle();
    expect(app.getPathname()).toBe(PATH);
    await fireEvent.press(screen.getByTestId('invite-not-now'));
    await settle();
    expect(app.getPathname()).toBe('/');
  });

  it('a member joins on the card; "You’re in" waits for the server', async () => {
    let answer: (v: unknown) => void = () => undefined;
    const post = jest.spyOn(client, 'post').mockImplementation(() => new Promise((r) => { answer = r as never; }) as never);
    await open(true, PATH);
    await fireEvent.press(screen.getByTestId('invite-join'));
    await settle();
    expect(post).toHaveBeenCalledWith('/community/activities/morning-run/join', {});
    expect(screen.queryByTestId('invite-in')).toBeNull();
    await act(async () => { answer({ status: 'APPROVED' }); });
    await settle();
    expect(screen.getByTestId('invite-in')).toBeTruthy();
  });

  it('a refusal is said in the server’s words and nothing is marked done', async () => {
    jest.spyOn(client, 'post').mockRejectedValue(new TypeError('Network request failed'));
    await open(true, PATH);
    await fireEvent.press(screen.getByTestId('invite-join'));
    await settle();
    expect(screen.getByTestId('invite-note')).toBeTruthy();
    expect(screen.queryByTestId('invite-in')).toBeNull();
  });

  it('Not now joins nothing and forgets the invitation', async () => {
    const post = jest.spyOn(client, 'post');
    await open(true, PATH);
    await fireEvent.press(screen.getByTestId('invite-not-now'));
    await settle();
    expect(post).not.toHaveBeenCalledWith(expect.stringContaining('/join'), expect.anything());
    expect(takeInvite()).toBeNull();
    expect(get).toHaveBeenCalled();
  });
});

describe('how people get there', () => {
  it('links keep the code of a private invitation, and only that', async () => {
    expect(resolveIncoming('https://theenhakkore.com/invite/community/owls?invite=tok_12345&x=1')).toBe('/invite/community/owls?invite=tok_12345');
    expect(resolveIncoming('https://theenhakkore.com/experiences/communities/owls?invite=tok_12345')).toBe('/invite/community/owls?invite=tok_12345');
    expect(resolveIncoming('https://theenhakkore.com/experiences/communities/owls')).toBe('/communities/owls');
    expect(resolveIncoming('https://evil.example/invite/community/owls')).toBe('/');
    const push = jest.fn();
    expect(await openLink('https://theenhakkore.com/invite/event/launch', { push })).toBe('app');
    expect(push).toHaveBeenCalledWith('/invite/event/launch');
  });

  it('an "invited you" push opens the card; other news opens its page', () => {
    const data = { type: 'INVITATION', link: '/events/launch' };
    expect(pushTarget(data, '@amani invited you')).toMatch(/\/invite\/event\/launch$/);
    expect(pushTarget(data, 'New join request')).toMatch(/\/events\/launch$/);
  });

  it('an invitation is kept for a day', () => {
    keepInvite({ kind: 'event', slug: 'launch', code: null }, 0);
    expect(takeInvite(25 * 60 * 60 * 1000)).toBeNull();
    keepInvite({ kind: 'event', slug: 'launch', code: null });
    dropInvite();
    expect(takeInvite()).toBeNull();
  });
});
