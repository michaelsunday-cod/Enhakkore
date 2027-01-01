import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { ACCOUNTS, prisma, startApi, type Api } from './helpers';
import { nextJobDue, runJobsOnce } from '../src/services/jobs';
import { URGENT_REASON } from '../src/services/reports';

/** Votes made by members: who may do what, one counted choice per group, hidden totals, invitations, reports. */
let api: Api;
let admin = '';
const stamp = Date.now().toString(36);
let n = 0;
type M = { token: string; id: string; username: string };

before(async () => {
  api = await startApi();
  admin = await api.login(ACCOUNTS.admin);
});
after(async () => api.close());

async function member(dateOfBirth = '1995-05-10', name = 'Amina Salum'): Promise<M> {
  n += 1;
  const username = `mv_${stamp}${n}`.slice(0, 20);
  const r = await api.request('POST', '/auth/register', { body: { name, email: `mv-${stamp}-${n}@test.local`, password: 'TestPass-123', acceptedTerms: true, country: 'Tanzania', dateOfBirth, username } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return { token: r.body.token, id: r.body.user.id, username };
}
const hours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
const call = (m: { token: string } | null, method: string, path: string, body?: unknown) => api.request(method, path, { token: m?.token, body });
const ROLES = [{ name: 'Chair', options: [{ name: 'Asha' }, { name: 'Baraka' }] }, { name: 'Treasurer', options: [{ name: 'Chiku' }, { name: 'Daudi' }] }];

async function vote(maker: M, extra: Record<string, unknown> = {}, groups: unknown = ROLES) {
  const made = await call(maker, 'POST', '/voting/mine', { kind: 'LEADERSHIP', title: `Leaders ${stamp} ${++n}`, closesAt: hours(48), ...extra });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const id = made.body.id as string;
  const saved = await call(maker, 'PUT', `/voting/mine/${id}/options`, { groups });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const out = await call(maker, 'POST', `/voting/mine/${id}/publish`);
  assert.equal(out.status, 200, JSON.stringify(out.body));
  const page = await call(maker, 'GET', `/voting/${out.body.slug}`);
  const of = (name: string) => page.body.candidates.find((c: any) => c.name === name)?.id as string;
  return { id, slug: out.body.slug as string, title: out.body.title as string, of };
}
const totals = async (m: M, id: string) => (await call(m, 'GET', `/voting/mine/${id}/results`)).body;

describe('H4 votes made by members', () => {
  test('a member makes, checks and publishes a vote; a guest or an unconfirmed email cannot', async () => {
    const m = await member();
    const body = { kind: 'AWARD', title: `Awards ${stamp}`, closesAt: hours(24) };
    assert.equal((await call(null, 'POST', '/voting/mine', body)).status, 401);
    await prisma.user.update({ where: { id: m.id }, data: { emailVerifiedAt: null } });
    assert.equal((await call(m, 'POST', '/voting/mine', body)).body.error.code, 'email_unconfirmed');
    await prisma.user.update({ where: { id: m.id }, data: { emailVerifiedAt: new Date() } });
    const made = await call(m, 'POST', '/voting/mine', body);
    assert.equal(made.body.status, 'DRAFT');
    assert.equal((await call(null, 'GET', `/voting/${made.body.slug}`)).status, 404, 'a draft is private');
    const early = await call(m, 'POST', `/voting/mine/${made.body.id}/publish`);
    assert.equal(early.status, 422);
    assert.equal(early.body.error.details.step, 2, 'says which step to put right');
    const short = await call(m, 'PUT', `/voting/mine/${made.body.id}/options`, { groups: [{ name: 'Best singer', options: [{ name: 'Asha' }] }] });
    assert.equal(short.status, 422);
    const twice = await call(m, 'PUT', `/voting/mine/${made.body.id}/options`, { groups: [{ name: 'Best singer', options: [{ name: 'Asha' }, { name: ' asha ' }] }] });
    assert.equal(twice.status, 422);
    assert.equal((await call(m, 'PUT', `/voting/mine/${made.body.id}/options`, { groups: [{ name: 'Best singer', options: [{ name: 'Asha' }, { name: 'Baraka' }] }] })).status, 200);
    assert.equal((await call(m, 'POST', `/voting/mine/${made.body.id}/publish`)).body.phase, 'OPEN');
    assert.equal((await call(m, 'POST', `/voting/mine/${made.body.id}/publish`)).status, 200, 'pressing twice is safe');
    const list = await call(null, 'GET', `/voting?q=${encodeURIComponent(body.title)}`);
    assert.equal(list.body.open[0].byMember, true);
    for (const closesAt of [hours(0.5), hours(24 * 100)]) assert.equal((await call(m, 'POST', '/voting/mine', { ...body, closesAt })).status, 422);
  });

  test('every address under /mine answers "not found" to anyone but the creator', async () => {
    const maker = await member(); const other = await member();
    const v = await vote(maker);
    for (const [method, path, body] of [['GET', '', undefined], ['PATCH', '', { title: 'Taken over' }], ['PUT', '/options', { groups: ROLES }], ['POST', '/publish', undefined], ['POST', '/close', undefined], ['POST', '/cancel', undefined], ['GET', '/results', undefined], ['DELETE', '', undefined]] as const) {
      assert.equal((await call(other, method, `/voting/mine/${v.id}${path}`, body)).status, 404, `${method} ${path} as another member`);
      assert.equal((await call(null, method, `/voting/mine/${v.id}${path}`, body)).status, 401, `${method} ${path} as a guest`);
    }
    const staffVote = await api.request('POST', '/cc/voting', { token: admin, body: { title: `Staff ${stamp}`, description: 'A campaign made by the team for this test.', rules: 'One vote each, please.', organiserName: 'Team', opensAt: hours(-1), closesAt: hours(5), voteRule: 'ONE_PER_ACCOUNT', resultsVisibility: 'LIVE' } });
    assert.equal((await api.request('GET', `/voting/mine/${staffVote.body.id}`, { token: admin })).status, 404, 'a staff vote is not a member vote');
  });

  test('one counted choice per role: sent together, sent again and changed, the total never grows', async () => {
    const maker = await member(); const v = await vote(maker); const voter = await member();
    const send = (names: string[]) => call(voter, 'PUT', `/voting/${v.slug}/ballot`, { choices: names.map(v.of) });
    assert.equal((await call(null, 'PUT', `/voting/${v.slug}/ballot`, { choices: [v.of('Asha')] })).status, 401);
    const first = await Promise.all([send(['Asha', 'Chiku']), send(['Baraka', 'Chiku']), send(['Asha', 'Daudi'])]);
    assert.deepEqual(first.map((r) => r.status), [200, 200, 200], JSON.stringify(first.map((r) => r.body)));
    assert.equal(await prisma.vote.count({ where: { campaignId: v.id, userId: voter.id } }), 2);
    assert.equal((await send(['Asha', 'Daudi'])).status, 200);
    assert.equal((await send(['Asha', 'Daudi'])).body.changed, 0, 'the same choices change nothing');
    assert.equal((await send(['Baraka'])).body.changed, 1);
    const t = await totals(maker, v.id);
    assert.deepEqual(t.counts, { [v.of('Baraka')]: 1, [v.of('Daudi')]: 1 }, 'the role left out stays as it was');
    assert.equal(t.voters, 1);
    assert.equal((await send(['Asha', 'Baraka'])).status, 400, 'two in one role');
    assert.equal((await call(voter, 'PUT', `/voting/${v.slug}/ballot`, { choices: [v.of('Asha'), 'nobody'] })).status, 400);
    assert.deepEqual((await totals(maker, v.id)).counts, { [v.of('Baraka')]: 1, [v.of('Daudi')]: 1 }, 'a refused ballot saves none of it');
    // Older apps send one choice to the first address, by the same rules.
    assert.equal((await call(voter, 'POST', `/voting/${v.slug}/vote`, { candidateId: v.of('Asha') })).status, 201);
    assert.deepEqual((await totals(maker, v.id)).counts, { [v.of('Asha')]: 1, [v.of('Daudi')]: 1 });
  });

  test('votes stop exactly at closing, also when sent while the creator closes', async () => {
    const maker = await member(); const v = await vote(maker);
    const voters = await Promise.all([member(), member(), member(), member()]);
    const done = await Promise.all([...voters.slice(0, 2).map((m) => call(m, 'PUT', `/voting/${v.slug}/ballot`, { choices: [v.of('Asha')] })), call(maker, 'POST', `/voting/mine/${v.id}/close`), ...voters.slice(2).map((m) => call(m, 'PUT', `/voting/${v.slug}/ballot`, { choices: [v.of('Asha')] }))]);
    const sent = [done[0], done[1], done[3], done[4]];
    assert.equal(done[2]!.status, 200);
    for (const r of sent) assert.ok(r!.status === 200 || r!.body.error.code === 'closed', JSON.stringify(r!.body));
    const counted = sent.filter((r) => r!.status === 200).length;
    const page = await call(null, 'GET', `/voting/${v.slug}`);
    assert.equal(page.body.results.state, 'FINAL');
    assert.equal(page.body.results.total, counted, 'every accepted vote is in the final total and no other');
    const late = await member();
    assert.equal((await call(late, 'PUT', `/voting/${v.slug}/ballot`, { choices: [v.of('Asha')] })).body.error.code, 'closed');
    assert.equal((await call(maker, 'POST', `/voting/mine/${v.id}/cancel`)).status, 409, 'closed is final');
    const w = await vote(maker);
    await prisma.votingCampaign.update({ where: { id: w.id }, data: { closesAt: new Date(Date.now() - 1) } });
    assert.equal((await call(late, 'PUT', `/voting/${w.slug}/ballot`, { choices: [w.of('Asha')] })).body.error.code, 'closed');
  });

  test('closing and cancelling are saved with their history entry, so a busy moment afterwards never reports them as failed', async () => {
    const maker = await member(); const voter = await member();
    const busy = () => Promise.reject(Object.assign(new Error('Socket timeout (simulated)'), { code: 'P1008' }));
    for (const [step, action, status] of [['close', 'STATUS_CLOSED', 'CLOSED'], ['cancel', 'STATUS_CANCELLED', 'CANCELLED']] as const) {
      const v = await vote(maker);
      await call(voter, 'PUT', `/voting/${v.slug}/ballot`, { choices: [v.of('Asha')] });
      const audit = prisma.votingAudit.create; const note = prisma.notification.create; const many = prisma.notification.createMany;
      (prisma.votingAudit as any).create = busy; (prisma.notification as any).create = busy; (prisma.notification as any).createMany = busy;
      let r;
      try { r = await call(maker, 'POST', `/voting/mine/${v.id}/${step}`); } finally {
        (prisma.votingAudit as any).create = audit; (prisma.notification as any).create = note; (prisma.notification as any).createMany = many;
      }
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal((await prisma.votingCampaign.findUniqueOrThrow({ where: { id: v.id } })).status, status);
      assert.equal(await prisma.votingAudit.count({ where: { campaignId: v.id, action } }), 1, 'one history entry');
      assert.equal((await call(maker, 'POST', `/voting/mine/${v.id}/${step}`)).status, 200, 'asking again changes nothing');
      assert.equal(await prisma.votingAudit.count({ where: { campaignId: v.id, action } }), 1, 'still one');
    }
  });

  test('hidden totals: only the creator sees a number before closing, and only at their private address', async () => {
    const maker = await member(); const named = await member(); const voter = await member(); const otherMaker = await member();
    await vote(otherMaker);
    const v = await vote(maker, {}, [{ name: 'Chair', options: [{ name: 'Asha', username: named.username }, { name: 'Baraka' }] }]);
    for (const m of [voter, named, maker]) assert.equal((await call(m, 'PUT', `/voting/${v.slug}/ballot`, { choices: [v.of('Asha')] })).status, 200);
    for (const [who, m] of Object.entries({ guest: null, voter, named, otherMaker, maker })) {
      const page = await call(m, 'GET', `/voting/${v.slug}`);
      assert.equal(page.body.results.state, 'HIDDEN', who);
      assert.equal(page.body.results.counts, undefined, who);
      assert.match(page.body.campaign.privacyNote, /only the creator and our safety team/);
      const list = await call(m, 'GET', `/voting?q=${encodeURIComponent(v.title)}`);
      assert.doesNotMatch(JSON.stringify(list.body), /"(votes|voters|counts)"/, who);
      assert.equal(JSON.stringify(page.body).includes(voter.id), false, 'no voter is named');
    }
    assert.doesNotMatch(JSON.stringify((await call(maker, 'GET', '/voting/mine')).body), /"(votes|voters|counts)"/);
    const mine = await api.request('GET', `/voting/mine/${v.id}/results`, { token: maker.token });
    assert.deepEqual(mine.body.counts, { [v.of('Asha')]: 3 });
    const raw = await fetch(`${api.base}/voting/mine/${v.id}/results`, { headers: { authorization: `Bearer ${maker.token}` } });
    assert.match(raw.headers.get('cache-control') ?? '', /no-store/);
    const live = await vote(maker, { results: 'LIVE' });
    await call(voter, 'PUT', `/voting/${live.slug}/ballot`, { choices: [live.of('Asha')] });
    assert.equal((await call(null, 'GET', `/voting/${live.slug}`)).body.results.total, 1, 'a creator can choose live results');
  });

  test('hidden totals: staff who may see voting read them in the control centre only; other staff and partners cannot', async () => {
    const maker = await member(); const voter = await member(); const v = await vote(maker);
    await call(voter, 'PUT', `/voting/${v.slug}/ballot`, { choices: [v.of('Asha')] });
    const staff = async (permissions: string[]) => {
      const m = await member();
      const role = await prisma.adminRole.create({ data: { name: `mv-${stamp}-${++n}`, permissions: JSON.stringify(permissions) } });
      await prisma.user.update({ where: { id: m.id }, data: { role: 'STAFF', adminRoleId: role.id } });
      return m;
    };
    const viewer = await staff(['voting.view']); const other = await staff(['events.view']);
    const seen = await call(viewer, 'GET', `/cc/voting/${v.id}`);
    assert.equal(seen.status, 200, JSON.stringify(seen.body));
    assert.equal(seen.body.totals.counted, 1, 'permitted staff see the hidden total');
    for (const m of [other, voter, maker, null]) {
      for (const path of ['/cc/voting', `/cc/voting/${v.id}`, `/cc/voting/${v.id}/suspicious`]) assert.ok([401, 403, 404].includes((await call(m, 'GET', path)).status), path);
    }
    for (const m of [viewer, other]) {
      assert.equal((await call(m, 'GET', `/voting/${v.slug}`)).body.results.counts, undefined, 'the public page hides them from staff too');
      assert.ok([403, 404].includes((await call(m, 'GET', `/voting/mine/${v.id}/results`)).status), 'the private address is the creator\'s');
    }
  });

  test('our team acting at the same moment as its maker\'s "cancel" never brings the vote back', async () => {
    for (const action of ['pause', 'close', 'pause', 'close', 'pause', 'close', 'resume', 'resume', 'resume']) {
      const maker = await member(); const v = await vote(maker);
      if (action === 'resume') assert.equal((await api.request('POST', `/cc/voting/${v.id}/status`, { token: admin, body: { action: 'pause' } })).status, 200);
      const [team, own] = await Promise.all([
        api.request('POST', `/cc/voting/${v.id}/status`, { token: admin, body: { action } }),
        call(maker, 'POST', `/voting/mine/${v.id}/cancel`),
      ]);
      const now = await prisma.votingCampaign.findUniqueOrThrow({ where: { id: v.id } });
      assert.ok([200, 409].includes(team.status) && [200, 409].includes(own.status), `${action}: ${team.status} ${own.status}`);
      if (own.status === 200) assert.equal(now.status, 'CANCELLED', `${action}: the maker was told it is cancelled`);
      else assert.equal(now.status, 'CLOSED', `${action}: only a vote already closed refuses "cancel"`);
      assert.equal(!!now.cancelledAt, now.status === 'CANCELLED', action);
    }
  });

  test('a draft is private from our team too, until it is published', async () => {
    const maker = await member();
    const title = `Quiet draft ${stamp}`;
    const made = await call(maker, 'POST', '/voting/mine', { kind: 'LEADERSHIP', title, closesAt: hours(48) });
    const id = made.body.id as string;
    await call(maker, 'PUT', `/voting/mine/${id}/options`, { groups: ROLES });
    const listed = async () => JSON.stringify((await api.request('GET', '/cc/voting', { token: admin })).body).includes(title);
    assert.equal(await listed(), false, 'not in the list');
    for (const [method, path, body] of [['GET', '', undefined], ['GET', '/suspicious', undefined], ['POST', '/status', { action: 'archive' }]] as const) {
      const r = await api.request(method, `/cc/voting/${id}${path}`, { token: admin, body });
      assert.equal(r.status, 404, `${method} ${path}`);
      assert.equal(JSON.stringify(r.body).includes('Asha'), false);
    }
    assert.equal((await call(maker, 'GET', `/voting/mine/${id}`)).body.title, title, 'its maker still sees it');
    assert.equal((await call(maker, 'POST', `/voting/mine/${id}/publish`)).status, 200);
    assert.equal(await listed(), true, 'listed once published');
    assert.equal((await api.request('GET', `/cc/voting/${id}`, { token: admin })).status, 200);
  });

  test('the picture is one uploaded here, never an address on another website', async () => {
    const maker = await member();
    const body = { kind: 'LEADERSHIP', title: `Pictures ${stamp}`, closesAt: hours(48) };
    const own = `${api.base.replace(/\/api$/, '')}/uploads/vote-${stamp}.jpg`;
    for (const coverImage of ['https://tracker.example/who.jpg', 'https://tracker.example/uploads/who.jpg']) assert.equal((await call(maker, 'POST', '/voting/mine', { ...body, coverImage })).status, 422, coverImage);
    const made = await call(maker, 'POST', '/voting/mine', { ...body, coverImage: own });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const path = `/voting/mine/${made.body.id}`;
    assert.equal((await call(maker, 'PATCH', path, { coverImage: 'https://tracker.example/who.jpg' })).status, 422);
    assert.equal((await call(maker, 'GET', path)).body.coverImage, own, 'kept');
    // A picture saved before this rule does not stop its maker changing the words.
    const old = 'https://old.example/cover.jpg';
    await prisma.votingCampaign.update({ where: { id: made.body.id }, data: { coverImage: old } });
    assert.equal((await call(maker, 'PATCH', path, { about: 'New words', coverImage: old })).status, 200);
    assert.equal((await call(maker, 'PATCH', path, { coverImage: '' })).body.coverImage, null);
  });

  test('after the first vote only the picture and the description change', async () => {
    const maker = await member(); const v = await vote(maker); const voter = await member();
    assert.equal((await call(maker, 'PATCH', `/voting/mine/${v.id}`, { title: 'A better name' })).status, 200);
    await call(voter, 'PUT', `/voting/${v.slug}/ballot`, { choices: [v.of('Asha')] });
    for (const body of [{ title: 'Another name' }, { closesAt: hours(20) }, { results: 'LIVE' }]) assert.equal((await call(maker, 'PATCH', `/voting/mine/${v.id}`, body)).body.error?.code, 'locked_after_votes', JSON.stringify(body));
    assert.equal((await call(maker, 'PUT', `/voting/mine/${v.id}/options`, { groups: ROLES })).body.error.code, 'locked_after_votes');
    assert.equal((await call(maker, 'PATCH', `/voting/mine/${v.id}`, { about: 'Who should lead us?' })).status, 200);
    assert.equal((await call(maker, 'DELETE', `/voting/mine/${v.id}`)).status, 409);
  });

  test('our team: a voided vote never comes back, a withdrawn name stays out, and members\' words stay theirs', async () => {
    const maker = await member(); const v = await vote(maker); const voter = await member();
    await call(voter, 'PUT', `/voting/${v.slug}/ballot`, { choices: [v.of('Asha')] });
    const row = await prisma.vote.findFirstOrThrow({ where: { campaignId: v.id } });
    await api.request('POST', `/cc/voting/${v.id}/votes/void`, { token: admin, body: { voteIds: [row.id], reason: 'Duplicate account confirmed' } });
    assert.equal((await call(voter, 'PUT', `/voting/${v.slug}/ballot`, { choices: [v.of('Baraka')] })).body.error.code, 'vote_cancelled');
    assert.equal((await call(voter, 'POST', `/voting/${v.slug}/vote`, { candidateId: v.of('Baraka') })).status, 409);
    assert.deepEqual((await totals(maker, v.id)).counts, {});

    const w = await vote(maker);
    assert.equal((await api.request('POST', `/cc/voting/${w.id}/candidates/${w.of('Asha')}/withdraw`, { token: admin, body: {} })).status, 200);
    assert.equal((await call(voter, 'PUT', `/voting/${w.slug}/ballot`, { choices: [w.of('Asha')] })).status, 400);
    assert.equal((await call(maker, 'PUT', `/voting/mine/${w.id}/options`, { groups: ROLES })).body.error.code, 'reviewed', 'the list cannot be rewritten around it');
    assert.ok(await prisma.notification.findFirst({ where: { userId: maker.id, title: 'Our team changed your vote' } }));
    assert.equal((await api.request('POST', `/cc/voting/${w.id}/verify`, { token: admin })).status, 409);
    const queue = await api.request('GET', '/cc/moderation/queue', { token: admin });
    assert.equal(JSON.stringify(queue.body.campaigns ?? []).includes(w.id), false);
    await api.request('POST', `/cc/voting/${w.id}/status`, { token: admin, body: { action: 'pause' } });
    assert.equal((await call(voter, 'PUT', `/voting/${w.slug}/ballot`, { choices: [w.of('Baraka')] })).body.error.code, 'paused');
  });

  test('cancelling takes the vote off the lists, says so at its address and tells the people who voted', async () => {
    const maker = await member(); const v = await vote(maker); const voter = await member();
    await call(voter, 'PUT', `/voting/${v.slug}/ballot`, { choices: [v.of('Asha')] });
    assert.equal((await call(maker, 'POST', `/voting/mine/${v.id}/cancel`)).body.status, 'CANCELLED');
    assert.equal((await call(maker, 'POST', `/voting/mine/${v.id}/cancel`)).status, 200);
    assert.equal((await call(null, 'GET', `/voting?q=${encodeURIComponent(v.title)}`)).body.total, 0);
    const page = await call(voter, 'GET', `/voting/${v.slug}`);
    assert.equal(page.body.campaign.cancelled, true);
    assert.deepEqual(page.body.results, { state: 'HIDDEN', reason: 'This vote was cancelled by its creator.' });
    assert.equal((await call(voter, 'PUT', `/voting/${v.slug}/ballot`, { choices: [v.of('Baraka')] })).status, 404);
    assert.equal(await prisma.vote.count({ where: { campaignId: v.id } }), 1, 'the record is kept');
    assert.equal(await prisma.notification.count({ where: { userId: voter.id, title: 'A vote was cancelled' } }), 1);
  });

  test('a named person: told once, and shown by their own privacy settings with one rule for every age', async () => {
    const maker = await member(); const viewer = await member();
    const open = await member('1994-01-01'); const hidden = await member('1994-01-01');
    await prisma.user.updateMany({ where: { id: { in: [open.id, hidden.id] } }, data: { avatarUrl: 'https://example.test/face.jpg', profileVisibility: 'PUBLIC' } });
    const v = await vote(maker, {}, [{ name: 'Chair', options: [{ name: 'Open', username: open.username }, { name: 'Hidden', username: hidden.username }] }]);
    await prisma.user.update({ where: { id: hidden.id }, data: { profileVisibility: 'HIDDEN' } });
    const see = async (m: M | null, name: string) => (await call(m, 'GET', `/voting/${v.slug}`)).body.candidates.find((c: any) => c.name === name);
    assert.deepEqual([(await see(null, 'Open')).photo, (await see(null, 'Open')).username], [null, null], 'a visitor sees the name alone');
    assert.deepEqual([(await see(viewer, 'Open')).photo, (await see(viewer, 'Open')).username], ['https://example.test/face.jpg', open.username]);
    assert.deepEqual([(await see(viewer, 'Hidden')).photo, (await see(viewer, 'Hidden')).username], [null, null]);
    assert.equal('memberId' in (await see(viewer, 'Open')), false);
    assert.equal(await prisma.notification.count({ where: { userId: open.id, title: 'Your name is in a vote' } }), 1);
    await prisma.block.create({ data: { blockerId: open.id, blockedId: viewer.id } });
    assert.equal((await see(viewer, 'Open')).username, null, 'a block hides them');
    await prisma.block.create({ data: { blockerId: open.id, blockedId: maker.id } });
    const draft = await call(maker, 'POST', '/voting/mine', { kind: 'LEADERSHIP', title: 'Blocked name', closesAt: hours(9) });
    const refused = await call(maker, 'PUT', `/voting/mine/${draft.body.id}/options`, { groups: [{ name: 'Chair', options: [{ name: 'Open', username: open.username }, { name: 'B' }] }] });
    const unknown = await call(maker, 'PUT', `/voting/mine/${draft.body.id}/options`, { groups: [{ name: 'Chair', options: [{ name: 'Open', username: 'nobody_here_1' }, { name: 'B' }] }] });
    assert.equal(refused.status, 422);
    assert.equal(refused.body.error.message.replace(open.username, 'X'), unknown.body.error.message.replace('nobody_here_1', 'X'), 'a block looks like a name that does not exist');
  });

  test('anyone can invite; the invited person gets one notice that opens the vote', async () => {
    const maker = await member(); const v = await vote(maker); const friend = await member(); const guest = await member();
    await prisma.user.update({ where: { id: guest.id }, data: { profileVisibility: 'PUBLIC' } });
    const r = await call(friend, 'POST', '/community/invites', { subjectType: 'VOTE', subjectId: v.id, usernames: [guest.username, 'nobody_here_2'] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual([r.body.sent, r.body.notFound], [1, ['nobody_here_2']]);
    const note = await prisma.notification.findFirstOrThrow({ where: { userId: guest.id, type: 'INVITATION' } });
    assert.deepEqual([note.link, note.body], [`/voting/${v.slug}`, `${v.title}. Open it to vote.`]);
    await call(maker, 'POST', `/voting/mine/${v.id}/close`);
    assert.equal((await call(friend, 'POST', '/community/invites', { subjectType: 'VOTE', subjectId: v.id, usernames: [guest.username] })).status, 404);
  });

  test('a report needs a reason, reaches the team once, and changes nothing in the vote', async () => {
    const maker = await member(); const named = await member();
    const v = await vote(maker, {}, [{ name: 'Chair', options: [{ name: 'Asha', username: named.username }, { name: 'Baraka' }] }]);
    const report = (body: Record<string, unknown>) => call(named, 'POST', '/community/reports', { targetType: 'VOTE_CANDIDATE', targetId: v.of('Asha'), ...body });
    assert.equal((await report({})).status, 422);
    assert.equal((await report({ reason: 'Something else' })).status, 422);
    assert.equal((await report({ reason: 'This is about me and I do not agree' })).status, 201);
    assert.equal((await report({ reason: 'This is about me and I do not agree' })).body.alreadyReported, true);
    assert.equal((await call(named, 'POST', '/community/reports', { targetType: 'VOTE', targetId: v.id, reason: 'It could harm a child' })).status, 201);
    assert.ok(URGENT_REASON.test('It could harm a child'));
    const queue = await api.request('GET', '/cc/moderation/queue', { token: admin });
    const mine = queue.body.reports.find((x: any) => x.targetId === v.id) ?? null;
    const pages = queue.body.reportPaging.pages;
    if (pages === 1) assert.deepEqual([mine?.target?.title, mine?.urgent], [v.title, true]);
    assert.equal((await call(null, 'GET', `/voting/${v.slug}`)).body.candidates.length, 2);
    const draft = await call(maker, 'POST', '/voting/mine', { kind: 'QUESTION', title: 'Private draft', closesAt: hours(9) });
    assert.equal((await call(named, 'POST', '/community/reports', { targetType: 'VOTE', targetId: draft.body.id, reason: 'False or harmful' })).status, 404);
  });

  test('"Voting has closed" goes once to the creator and the voters, without a count', async () => {
    const maker = await member(); const v = await vote(maker); const voter = await member();
    await call(voter, 'PUT', `/voting/${v.slug}/ballot`, { choices: [v.of('Asha')] });
    assert.ok((await nextJobDue())!.getTime() <= Date.parse(hours(48)));
    await prisma.votingCampaign.update({ where: { id: v.id }, data: { closesAt: new Date(Date.now() - 1000) } });
    await Promise.all([runJobsOnce(), runJobsOnce()]);
    await runJobsOnce();
    for (const m of [maker, voter]) {
      const notes = await prisma.notification.findMany({ where: { userId: m.id, title: 'Voting has closed', link: `/voting/${v.slug}` } });
      assert.equal(notes.length, 1);
      assert.equal(notes[0]!.body, `${v.title}. See the results.`);
    }
  });

  test('deleting an account takes its name out of votes and keeps the count', async () => {
    const maker = await member('1995-05-10', 'Zuberi Juma'); const voter = await member();
    const v = await vote(maker, {}, [{ name: 'Chair', options: [{ name: 'Voter Name', username: voter.username }, { name: 'Baraka' }] }]);
    await call(voter, 'PUT', `/voting/${v.slug}/ballot`, { choices: [v.of('Baraka')] });
    for (const m of [voter, maker]) assert.equal((await call(m, 'POST', '/me/delete-account', { password: 'TestPass-123', confirm: 'DELETE' })).status, 200);
    const page = (await call(null, 'GET', `/voting/${v.slug}`)).body;
    assert.equal(page.campaign.organiserName, 'Deleted member');
    assert.equal(page.campaign.phase, 'OPEN');
    assert.equal(JSON.stringify(page).includes('Voter Name') || JSON.stringify(page).includes('Zuberi'), false);
    assert.equal(await prisma.vote.count({ where: { campaignId: v.id, status: 'COUNTED' } }), 1);
  });

  test('five votes a day is the limit', async () => {
    const maker = await member();
    for (let i = 0; i < 5; i += 1) await vote(maker);
    const made = await call(maker, 'POST', '/voting/mine', { kind: 'QUESTION', title: 'One more', closesAt: hours(9) });
    await call(maker, 'PUT', `/voting/mine/${made.body.id}/options`, { groups: [{ name: '', options: [{ name: 'Yes' }, { name: 'No' }] }] });
    assert.equal((await call(maker, 'POST', `/voting/mine/${made.body.id}/publish`)).body.error.code, 'daily_limit');
  });
});
