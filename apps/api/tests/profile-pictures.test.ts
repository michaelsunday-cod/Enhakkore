import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import sharp from 'sharp';
import { setImageClassifier } from '../src/services/safety';
import { prisma, startApi, type Api } from './helpers';
import { localUploadHeaders } from './uploadSample';

/** A profile picture or cover comes from Enhakkore's own storage and passes the same photo check as recaps. */
let api: Api;
type Who = { token: string; id: string };

before(async () => {
  api = await startApi();
});
after(async () => {
  setImageClassifier(null);
  await api.close();
});

describe('profile pictures', () => {
  const save = (who: Who, body: object) => api.request('PATCH', '/me', { token: who.token, body });
  const saved = (who: Who) => prisma.user.findUniqueOrThrow({ where: { id: who.id }, select: { avatarUrl: true, coverImage: true, bio: true } });
  /** Uploads one small picture the way the apps do and gives back its address. */
  async function upload(who: Who, red: number) {
    const bytes = await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: red, g: 90, b: 90 } } }).jpeg().toBuffer();
    const ticket = await api.request('POST', '/uploads/ticket', { token: who.token, body: { kind: 'AVATAR', contentType: 'image/jpeg', bytes: bytes.length } });
    assert.equal(ticket.status, 200, JSON.stringify(ticket.body));
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }), 'me.jpg');
    const sent = await fetch(ticket.body.uploadUrl, { method: 'POST', body: form, headers: localUploadHeaders(who.token, ticket.body) });
    const stored = (await sent.json()) as Record<string, unknown>;
    assert.ok(sent.ok, JSON.stringify(stored));
    const done = await api.request('POST', '/uploads/confirm', { token: who.token, body: { kind: 'AVATAR', assetId: stored.public_id, version: stored.version, signature: stored.signature, format: stored.format, bytes: stored.bytes } });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    return done.body.url as string;
  }

  test('a picture from another website is refused and nothing is saved', async () => {
    const who = await api.register('tdpic');
    for (const field of ['avatarUrl', 'coverImage'] as const) {
      for (const url of ['https://tracker.example/who.jpg', 'https://tracker.example/uploads/who.jpg']) {
        const r = await save(who, { [field]: url, bio: 'changed' });
        assert.equal(r.status, 422, JSON.stringify(r.body));
        assert.ok(r.body.error.fields[field]);
      }
    }
    for (const url of ['javascript:alert(1)', '//tracker.example/who.jpg', 'who.jpg']) assert.equal((await save(who, { coverImage: url })).status, 422, url);
    const now = await saved(who);
    assert.deepEqual([now.avatarUrl, now.coverImage, now.bio === 'changed'], [null, null, false]);
  });

  test('uploaded pictures are saved, checked once, and can be removed', async () => {
    const who = await api.register('tdown');
    let looked = 0;
    setImageClassifier(async () => { looked += 1; return false; });
    const [avatarUrl, coverImage] = [await upload(who, 10), await upload(who, 20)];
    assert.equal((await save(who, { avatarUrl, coverImage })).status, 200);
    assert.deepEqual([(await saved(who)).avatarUrl, (await saved(who)).coverImage, looked], [avatarUrl, coverImage, 2]);
    // The profile form sends the same pictures again with every change.
    assert.equal((await save(who, { avatarUrl, coverImage, bio: 'Hello' })).status, 200);
    assert.equal(looked, 2);
    assert.equal((await save(who, { avatarUrl: '', coverImage: '' })).status, 200);
    assert.deepEqual([(await saved(who)).avatarUrl, (await saved(who)).coverImage], [null, null]);
  });

  test('a photo the check refuses is not saved; a check that cannot answer stops nobody', async () => {
    const who = await api.register('tdbad');
    const url = await upload(who, 30);
    setImageClassifier(async () => true);
    for (const field of ['avatarUrl', 'coverImage']) assert.equal((await save(who, { [field]: url })).status, 422);
    assert.equal((await saved(who)).avatarUrl, null);
    setImageClassifier(async () => null);
    assert.equal((await save(who, { avatarUrl: url })).status, 200);
  });

  test('a member with an older picture from elsewhere can still save the rest of their profile', async () => {
    const who = await api.register('tdold');
    const old = 'https://old.example/me.jpg';
    await prisma.user.update({ where: { id: who.id }, data: { avatarUrl: old, coverImage: '/media/old-cover.jpg' } });
    assert.equal((await save(who, { avatarUrl: old, coverImage: '/media/old-cover.jpg', bio: 'Still me' })).status, 200);
    assert.equal((await saved(who)).bio, 'Still me');
    assert.equal((await save(who, { coverImage: old })).status, 422, 'only where it already stands');
  });
});
