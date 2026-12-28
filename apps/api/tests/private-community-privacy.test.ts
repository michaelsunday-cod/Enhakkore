import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { ACCOUNTS, prisma, startApi, type Api } from './helpers';

/**
 * What is inside a PRIVATE community (announcements, team, groups, activities) reaches only its
 * ACTIVE members and the team that looks after communities: never signed-out visitors, other
 * members, or people who asked to join, were removed or left. Public communities are unchanged.
 */

const stamp = Date.now().toString(36);
let n = 0;
let api: Api;
type Who = { token: string; id: string };
let owner: Who, member: Who, outsider: Who, pending: Who, removed: Who;
let staff: string, partner: string;
const signedOut = null;

const community = (accessType: string, extra: Record<string, unknown> = {}) => {
  n += 1;
  return prisma.community.create({ data: { slug: `pcp-${stamp}-${n}`, name: `PCP ${accessType} ${stamp} ${n}`, kind: 'COMMUNITY', status: 'PUBLISHED', accessType, chatEnabled: true, ...extra } });
};
const join = (communityId: string, userId: string, status = 'ACTIVE', role = 'MEMBER') => prisma.communityMember.create({ data: { communityId, userId, status, role } });
/** As POST /xp/groups/:slug/activities makes them: always visibility PUBLIC. */
const activity = async (communityId: string, title: string, extra: Record<string, unknown> = {}) => {
  n += 1;
  const category = await prisma.category.findFirstOrThrow({ where: { experienceSection: 'SPORTS', kind: 'ACTIVITY', status: 'PUBLISHED' } });
  return prisma.activity.create({ data: { slug: `pcp-act-${stamp}-${n}`, title, summary: title, description: `${title} at the meeting place`, meetingPoint: `Secret place ${stamp}`, startsAt: new Date(Date.now() + 86_400_000), status: 'PUBLISHED', publishedAt: new Date(), communityId, organiserUserId: owner.id, organiserName: 'PCP', source: 'COMMUNITY', categoryId: category.id, ...extra } });
};
const get = (path: string, token: string | null) => api.request('GET', path, { token });
/** A community with an owner, a member, a request, someone removed, a group, an announcement and an activity. */
async function full(accessType: string, extra: Record<string, unknown> = {}) {
  const c = await community(accessType, extra);
  await join(c.id, owner.id, 'ACTIVE', 'OWNER');
  await join(c.id, member.id);
  await join(c.id, pending.id, 'PENDING');
  await join(c.id, removed.id, 'REMOVED');
  const group = await community('FREE', { kind: 'GROUP', parentId: c.id });
  await prisma.communityAnnouncement.create({ data: { communityId: c.id, authorId: owner.id, title: `News ${c.slug}`, body: `Body ${c.slug}` } });
  const act = await activity(c.id, `Meet ${c.slug}`);
  return { c, group, act };
}
const xp = (slug: string, token: string | null) => get(`/public/xp/communities/${slug}`, token);
const old = (slug: string, token: string | null) => get(`/public/communities/${slug}`, token);

before(async () => {
  api = await startApi();
  [owner, member, outsider, pending, removed] = [await api.register('pcpowner'), await api.register('pcpmember'), await api.register('pcpout'), await api.register('pcppend'), await api.register('pcprem')];
  staff = await api.login(ACCOUNTS.admin);
  // A partner role limited to its own listings is not the community team.
  const role = await prisma.adminRole.create({ data: { name: `pcp-own-${stamp}`, scope: 'OWN', permissions: JSON.stringify(['communities.*', 'activities.*']) } });
  const p = await api.register('pcppartner');
  await prisma.user.update({ where: { id: p.id }, data: { role: 'STAFF', adminRoleId: role.id } });
  partner = p.token;
});
after(async () => { await api.close(); await prisma.$disconnect(); });

/** Everyone who must learn nothing. */
const outside = (): [string, string | null][] => [['a signed-out visitor', signedOut], ['an authenticated non-member', outsider.token], ['someone waiting for approval', pending.token], ['a removed member', removed.token], ['a partner limited to their own listings', partner]];
const inside = (): [string, string][] => [['an active member', member.token], ['the owner', owner.token], ['authorised staff', staff]];

describe('the community page', () => {
  for (const kind of ['COMMUNITY', 'STUDY_GROUP']) {
    test(`PRIVATE ${kind}: nothing inside reaches anyone outside`, async () => {
      const { c, group, act } = await full('PRIVATE', { kind, meetingPoint: `Secret place ${stamp}`, schedule: `Secret time ${stamp}` });
      for (const [who, token] of outside()) {
        for (const r of [await xp(c.slug, token), await old(c.slug, token)]) {
          assert.equal(r.status, 200, `${who}: the page still opens, so people can join`);
          assert.equal(r.body.community.name, c.name);
          assert.equal(r.body.locked, true, who);
          assert.deepEqual([r.body.announcements, r.body.activities], [[], []], who);
          assert.deepEqual(r.body.team ?? r.body.organisers, [], who);
          assert.deepEqual(r.body.groups ?? [], [], who);
          const raw = JSON.stringify(r.body);
          for (const secret of [`News ${c.slug}`, `Body ${c.slug}`, act.slug, group.slug, owner.id, 'Secret place', 'Secret time']) assert.ok(!raw.includes(secret), `${who} sees ${secret}`);
        }
      }
    });
    test(`PRIVATE ${kind}: active members and authorised staff see everything`, async () => {
      const { c, group, act } = await full('PRIVATE', { kind });
      for (const [who, token] of inside()) {
        const r = await xp(c.slug, token);
        assert.notEqual(r.body.locked, true, who);
        assert.equal(r.body.announcements[0]?.title, `News ${c.slug}`, who);
        assert.deepEqual(r.body.groups.map((g: { slug: string }) => g.slug), kind === 'COMMUNITY' ? [group.slug] : [], who);
        assert.deepEqual(r.body.activities.map((a: { slug: string }) => a.slug), [act.slug], who);
        if (who !== 'an active member') assert.ok(r.body.team.some((m: { id: string }) => m.id === owner.id), who);
        const o = await old(c.slug, token);
        assert.notEqual(o.body.locked, true, who);
        assert.equal(o.body.announcements.length, 1, who);
      }
    });
  }

  for (const accessType of ['FREE', 'APPROVAL', 'PAID']) {
    test(`${accessType} community: visitors and non-members see what they saw before`, async () => {
      const { c, group, act } = await full(accessType, { meetingPoint: 'Town square', schedule: 'Saturdays' });
      for (const token of [signedOut, outsider.token, member.token, staff]) {
        const r = await xp(c.slug, token);
        assert.notEqual(r.body.locked, true);
        assert.equal(r.body.announcements.length, 1);
        assert.deepEqual(r.body.groups.map((g: { slug: string }) => g.slug), [group.slug]);
        assert.deepEqual(r.body.activities.map((a: { slug: string }) => a.slug), [act.slug]);
        const o = await old(c.slug, token);
        assert.equal(o.body.community.meetingPoint, 'Town square');
        assert.equal(o.body.community.schedule, 'Saturdays');
      }
      // The team of a public community is still shown (its age rule is unchanged).
      assert.ok((await xp(c.slug, outsider.token)).body.team.some((m: { id: string }) => m.id === owner.id));
      assert.equal((await get(`/public/activities/${act.slug}`, signedOut)).status, 200);
      const list = await get(`/public/xp/activities?section=SPORTS&q=${c.slug}`, signedOut);
      assert.equal(list.body.items.length, 1);
    });
  }
});

describe('groups', () => {
  test('a group inside a PRIVATE community is as closed as the community', async () => {
    const { group } = await full('PRIVATE');
    await prisma.communityAnnouncement.create({ data: { communityId: group.id, authorId: owner.id, title: `Group news ${stamp}`, body: 'x' } });
    for (const [who, token] of outside()) {
      for (const r of [await xp(group.slug, token), await old(group.slug, token)]) assert.deepEqual([r.body.locked, r.body.announcements], [true, []], who);
      if (token) for (const list of ['people', 'media']) assert.equal((await get(`/community/xp/communities/${group.slug}/${list}`, token)).status, 403, who);
      const found = await get(`/public/search?type=community&q=${encodeURIComponent(group.name)}`, token);
      assert.ok(!JSON.stringify(found.body.results).includes(group.slug), `${who} finds the group`);
    }
    for (const [who, token] of inside()) {
      assert.equal((await xp(group.slug, token)).body.announcements.length, 1, who);
      assert.ok(JSON.stringify((await get(`/public/search?type=community&q=${encodeURIComponent(group.name)}`, token)).body.results).includes(group.slug), who);
    }
  });

  test('a PRIVATE group inside a public community: only its own members, and its activities do not show on the community', async () => {
    const parent = await community('FREE');
    await join(parent.id, outsider.id);
    const group = await community('PRIVATE', { kind: 'GROUP', parentId: parent.id });
    await join(group.id, member.id);
    const act = await activity(group.id, `Closed ${group.slug}`);
    for (const [who, token] of outside()) {
      assert.equal((await xp(group.slug, token)).body.locked, true, who);
      const r = await xp(parent.slug, token);
      assert.notEqual(r.body.locked, true, who);
      assert.deepEqual(r.body.groups.map((g: { slug: string }) => g.slug), [group.slug], `${who} can still find the group to join it`);
      assert.deepEqual(r.body.activities, [], who);
    }
    assert.deepEqual((await xp(parent.slug, member.token)).body.activities.map((a: { slug: string }) => a.slug), [act.slug]);
  });
});

describe('activities of a private community', () => {
  test('are in no list, search or suggestion for anyone outside; members and staff still find them', async () => {
    const c = await community('PRIVATE');
    await join(c.id, member.id);
    const word = `zq${stamp}hike`;
    const act = await activity(c.id, `${word} walk`, { featured: true });
    const paths = [
      `/public/activities?q=${word}`, `/public/search?q=${word}`, `/public/suggest?q=${word}`, `/public/xp/activities?section=SPORTS&q=${word}`,
      `/public/xp/home?q=${word}`, `/public/discover?q=${word}`, `/public/xp/explore?q=${word}`, '/public/xp/showcase', '/public/globe', '/public/trending', '/public/experiences-hub', '/public/home',
    ];
    const works: string[] = [];
    for (const path of paths) {
      for (const [who, token] of outside()) {
        const r = await get(path, token);
        if (r.status === 200) works.push(path);
        assert.ok(!JSON.stringify(r.body).includes(act.slug), `${who}: ${path}`);
      }
    }
    // The checks above mean something only for addresses that answer.
    assert.deepEqual(paths.filter((p) => !works.includes(p)), []);
    for (const path of [paths[0], paths[1], paths[3]]) {
      for (const token of [member.token, staff]) assert.ok(JSON.stringify((await get(path, token)).body).includes(act.slug), path);
    }
  });

  test('page, dates, joining, session places, participant count, invitations: refused outside, open inside', async () => {
    const { c, act } = await full('PRIVATE');
    const session = await prisma.activitySession.create({ data: { activityId: act.id, startsAt: new Date(Date.now() + 86_400_000), meetingPoint: `Secret place ${stamp}` } });
    for (const [who, token] of outside()) {
      assert.equal((await get(`/public/activities/${act.slug}`, token)).status, 404, who);
      assert.equal((await get(`/public/activities/${act.slug}/sessions`, token)).status, 404, who);
      if (!token) continue;
      assert.equal((await api.request('POST', `/community/activities/${act.slug}/join`, { token, body: {} })).status, 404, who);
      assert.equal((await api.request('POST', `/community/sessions/${session.id}/register`, { token, body: {} })).status, 404, who);
      assert.equal((await api.request('POST', '/community/invites', { token, body: { subjectType: 'ACTIVITY', subjectId: act.id, usernames: ['nobody'] } })).status, 404, who);
      if (token !== partner) assert.equal((await get(`/experience-chats/subject/people?type=ACTIVITY&id=${act.id}`, token)).status, 404, who);
    }
    assert.equal(await prisma.activityParticipant.count({ where: { activityId: act.id } }), 0);
    for (const [who, token] of inside()) {
      const r = await get(`/public/activities/${act.slug}`, token);
      assert.equal(r.status, 200, who);
      assert.equal(r.body.host.group.name, c.name);
      assert.equal((await get(`/public/activities/${act.slug}/sessions`, token)).body.upcoming.length, 1, who);
    }
    const j = await api.request('POST', `/community/activities/${act.slug}/join`, { token: member.token, body: {} });
    assert.equal(j.status, 201, JSON.stringify(j.body));
    assert.equal((await api.request('POST', `/community/sessions/${session.id}/register`, { token: member.token, body: {} })).status, 201);
  });

  test('recaps: only for people who may see the activity', async () => {
    const { act } = await full('PRIVATE');
    const recap = await prisma.activityRecap.create({ data: { activityId: act.id, userId: owner.id, caption: `Recap ${stamp}`, media: '[]', shareToCommunity: true } });
    await prisma.user.update({ where: { id: owner.id }, data: { profileVisibility: 'PUBLIC' } });
    for (const [who, token] of outside().filter(([, t]) => t !== partner)) {
      assert.ok(!JSON.stringify((await get('/recaps?limit=30', token)).body).includes(recap.id), who);
      assert.equal((await get(`/recaps/${recap.id}`, token)).status, 404, who);
      assert.equal((await get(`/recaps/${recap.id}/comments`, token)).status, 404, who);
      assert.equal((await get(`/recaps?activity=${act.slug}`, token)).status, 404, who);
    }
    for (const [who, token] of inside()) assert.equal((await get(`/recaps/${recap.id}`, token)).status, 200, who);
  });

  test('a profile names private communities and their activities only to people who are in them', async () => {
    const host = await api.register('pcphost');
    await prisma.user.update({ where: { id: host.id }, data: { profileVisibility: 'PUBLIC' } });
    const [c, open] = [await community('PRIVATE'), await community('FREE')];
    for (const id of [host.id, member.id]) await join(c.id, id);
    await join(open.id, host.id);
    const act = await activity(c.id, `Profile ${c.slug}`, { organiserUserId: host.id });
    for (const token of [outsider.token, member.token]) {
      const r = await get(`/community/members/${host.id}`, token);
      const isIn = token === member.token;
      assert.deepEqual(r.body.communities.map((x: { slug: string }) => x.slug).sort(), (isIn ? [c.slug, open.slug] : [open.slug]).sort());
      assert.deepEqual(r.body.published.map((x: { slug: string }) => x.slug), isIn ? [act.slug] : []);
    }
  });
});

test('leaving a private community closes it again at once', async () => {
  const { c, act } = await full('PRIVATE');
  assert.equal((await xp(c.slug, member.token)).body.locked, false);
  assert.equal((await api.request('POST', `/community/xp/communities/${c.slug}/leave`, { token: member.token, body: {} })).status, 200);
  assert.equal((await xp(c.slug, member.token)).body.locked, true);
  assert.equal((await get(`/public/activities/${act.slug}`, member.token)).status, 404);
});
